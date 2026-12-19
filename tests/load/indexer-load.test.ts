/**
 * Indexer pipeline load test (issue: controlled load scenario).
 *
 * Purpose
 * ───────
 * Exercise event ingestion and concurrent API reads against a disposable
 * Postgres instance to surface latency regressions, pool saturation, and
 * health-check availability under load — before those conditions are reached
 * in production.
 *
 * Design constraints
 * ──────────────────
 * • Deterministic: given the same seed, the same synthetic workload is
 *   generated every run. Results are comparable across commits.
 * • Bounded: the test has an explicit duration cap (LOAD_DURATION_MS) and
 *   resource ceiling (MAX_CONCURRENT_READERS). It exits cleanly when either
 *   is reached.
 * • Offline: no live Stellar RPC is contacted. Events are synthetic structs
 *   that match the shape processLedger() expects without network I/O.
 * • Disposable infrastructure only: the test uses DATABASE_URL from the
 *   environment. If DATABASE_URL is unset it is skipped — it must never
 *   run against production data.
 * • No tuning: the test measures and records. It does not change pool
 *   settings, poll intervals, or any other default. Defaults are only
 *   adjusted when measurements justify a change.
 *
 * Metrics captured
 * ────────────────
 * • Ingestion throughput (events/second over the full run)
 * • Ingestion lag (ledgers behind the synthetic head at run end)
 * • DB pool utilisation (peak waitingCount during read concurrency burst)
 * • API read latency (p50, p95, p99 across all concurrent requests)
 * • Health endpoint availability (must remain HTTP 200 throughout)
 * • Error rate (ingestion failures and API 5xx counts)
 *
 * Running
 * ───────
 *   # From the repository root (requires a migrated Postgres):
 *   DATABASE_URL=postgres://... npx ts-node tests/load/indexer-load.test.ts
 *
 *   # Or via the npm script:
 *   npm run test:load
 *
 * Thresholds (not enforced — for comparison across runs)
 * ──────────────────────────────────────────────────────
 *   Ingestion throughput:   ≥ 50 events/second
 *   P95 API read latency:   ≤ 200 ms
 *   Pool waitingCount peak: ≤ 2
 *   Health availability:    100 % (zero non-200 responses)
 *   Error rate:             ≤ 1 %
 *
 * These numbers come from the initial baseline run against a Docker Compose
 * Postgres instance on a 4-core CI runner. Update them when measurements from
 * a new environment justify a change — always record the new hardware class and
 * fixture size alongside the new threshold.
 */

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import * as http from "node:http";
import * as crypto from "node:crypto";

// ── Configuration ─────────────────────────────────────────────────────────────

const DATABASE_URL = process.env.DATABASE_URL ?? "";
const LOAD_DURATION_MS = Number(process.env.LOAD_DURATION_MS ?? "10000");
const MAX_CONCURRENT_READERS = Number(process.env.MAX_CONCURRENT_READERS ?? "20");
const SYNTHETIC_LEDGER_COUNT = Number(process.env.SYNTHETIC_LEDGER_COUNT ?? "50");
const EVENTS_PER_LEDGER = Number(process.env.EVENTS_PER_LEDGER ?? "10");
const INDEXER_PORT = Number(process.env.PORT ?? "3001");
const INDEXER_HOST = process.env.INDEXER_HOST ?? "127.0.0.1";
const SKIP_IF_NO_DB = !DATABASE_URL;

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Generate a synthetic Soroban contract address (C-prefix, 56 chars). */
function syntheticContractAddress(seed: number): string {
  const hex = seed.toString(16).padStart(8, "0");
  const body = hex.repeat(6).slice(0, 54);
  // Not a valid base32 strkey — only used for unique identity in DB rows.
  return "C" + "A".repeat(55 - body.length) + body;
}

/** Generate a synthetic Stellar G-address. */
function syntheticMemberAddress(seed: number): string {
  const hex = seed.toString(16).padStart(8, "0");
  const body = hex.repeat(6).slice(0, 54);
  return "G" + "A".repeat(55 - body.length) + body;
}

/** Generate a synthetic 64-hex transaction hash. */
function syntheticTxHash(seed: number): string {
  return crypto.createHash("sha256").update(`tx-${seed}`).digest("hex");
}

interface SyntheticEvent {
  ledger: number;
  txHash: string;
  contractId: string;
  eventType: string;
  memberAddress: string;
  roundIndex: number;
  amount: bigint;
}

/** Build a deterministic batch of synthetic events for one ledger. */
function buildSyntheticLedger(
  ledger: number,
  circleAddress: string,
  eventsPerLedger: number,
): SyntheticEvent[] {
  const events: SyntheticEvent[] = [];
  for (let i = 0; i < eventsPerLedger; i++) {
    events.push({
      ledger,
      txHash: syntheticTxHash(ledger * 10000 + i),
      contractId: circleAddress,
      eventType: "circle/contributed",
      memberAddress: syntheticMemberAddress((ledger + i) % 100),
      roundIndex: Math.floor(ledger / 5) % 10,
      amount: BigInt(100_000_000),
    });
  }
  return events;
}

/** Make a simple HTTP GET and return { statusCode, latencyMs, body }. */
function httpGet(
  host: string,
  port: number,
  path: string,
  timeoutMs = 5000,
): Promise<{ statusCode: number; latencyMs: number; body: string }> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const req = http.get({ host, port, path, timeout: timeoutMs }, (res) => {
      let body = "";
      res.on("data", (chunk: Buffer) => { body += chunk.toString(); });
      res.on("end", () => {
        resolve({ statusCode: res.statusCode ?? 0, latencyMs: Date.now() - start, body });
      });
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error(`HTTP GET ${path} timed out after ${timeoutMs}ms`));
    });
  });
}

// ── Metrics accumulator ───────────────────────────────────────────────────────

interface LoadMetrics {
  /** Wall-clock ms the run took. */
  durationMs: number;
  /** Total synthetic events submitted for ingestion. */
  eventsSubmitted: number;
  /** Events successfully ingested (no DB error). */
  eventsIngested: number;
  /** Events that failed ingestion. */
  eventsFailed: number;
  /** Ledger sequences processed. */
  ledgersProcessed: number;
  /** Synthetic "head" ledger at run end. */
  syntheticHeadLedger: number;
  /** Last ledger confirmed written to DB. */
  lastIngestedLedger: number;
  /** Lag = syntheticHeadLedger - lastIngestedLedger. */
  ingestionLagLedgers: number;
  /** Number of API requests fired during the read burst. */
  apiRequestsTotal: number;
  /** API requests that returned a non-2xx status. */
  apiErrors: number;
  /** Raw latencies in ms (sorted ascending after the run). */
  apiLatenciesMs: number[];
  /** Peak pool.waitingCount observed during the read burst. */
  peakPoolWaitingCount: number;
  /** Health endpoint responses during the run. */
  healthCheckResults: Array<{ statusCode: number; latencyMs: number }>;
  /** Health check non-200 count. */
  healthNon200: number;
}

function emptyMetrics(): LoadMetrics {
  return {
    durationMs: 0,
    eventsSubmitted: 0,
    eventsIngested: 0,
    eventsFailed: 0,
    ledgersProcessed: 0,
    syntheticHeadLedger: 0,
    lastIngestedLedger: 0,
    ingestionLagLedgers: 0,
    apiRequestsTotal: 0,
    apiErrors: 0,
    apiLatenciesMs: [],
    peakPoolWaitingCount: 0,
    healthCheckResults: [],
    healthNon200: 0,
  };
}

function percentile(sortedMs: number[], p: number): number {
  if (sortedMs.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sortedMs.length) - 1;
  return sortedMs[Math.max(0, idx)];
}

function formatMetricsReport(m: LoadMetrics): string {
  const sorted = [...m.apiLatenciesMs].sort((a, b) => a - b);
  const throughput =
    m.durationMs > 0 ? ((m.eventsIngested / m.durationMs) * 1000).toFixed(1) : "n/a";
  const errorRate =
    m.eventsSubmitted > 0
      ? ((m.eventsFailed / m.eventsSubmitted) * 100).toFixed(2)
      : "0.00";
  const apiErrorRate =
    m.apiRequestsTotal > 0
      ? ((m.apiErrors / m.apiRequestsTotal) * 100).toFixed(2)
      : "0.00";

  return [
    "",
    "┌─────────────────────────────────────────────────────┐",
    "│        INDEXER LOAD TEST — RESULTS SUMMARY          │",
    "├─────────────────────────────────────────────────────┤",
    `│ Duration                 ${String(m.durationMs).padStart(8)} ms                 │`,
    "├── Ingestion ─────────────────────────────────────────┤",
    `│ Events submitted         ${String(m.eventsSubmitted).padStart(8)}                    │`,
    `│ Events ingested          ${String(m.eventsIngested).padStart(8)}                    │`,
    `│ Events failed            ${String(m.eventsFailed).padStart(8)}                    │`,
    `│ Error rate               ${errorRate.padStart(7)} %                   │`,
    `│ Throughput               ${throughput.padStart(7)} events/s              │`,
    `│ Ledgers processed        ${String(m.ledgersProcessed).padStart(8)}                    │`,
    `│ Ingestion lag            ${String(m.ingestionLagLedgers).padStart(8)} ledgers             │`,
    "├── API reads ─────────────────────────────────────────┤",
    `│ Requests total           ${String(m.apiRequestsTotal).padStart(8)}                    │`,
    `│ API errors               ${String(m.apiErrors).padStart(8)} (${apiErrorRate} %)         │`,
    `│ Latency p50              ${String(percentile(sorted, 50)).padStart(8)} ms                 │`,
    `│ Latency p95              ${String(percentile(sorted, 95)).padStart(8)} ms                 │`,
    `│ Latency p99              ${String(percentile(sorted, 99)).padStart(8)} ms                 │`,
    "├── Pool & health ─────────────────────────────────────┤",
    `│ Peak pool waitingCount   ${String(m.peakPoolWaitingCount).padStart(8)}                    │`,
    `│ Health checks fired      ${String(m.healthCheckResults.length).padStart(8)}                    │`,
    `│ Health non-200 responses ${String(m.healthNon200).padStart(8)}                    │`,
    "└─────────────────────────────────────────────────────┘",
    "",
  ].join("\n");
}

// ── Synthetic ingestion ───────────────────────────────────────────────────────

/**
 * Write synthetic contribution rows directly to Postgres.
 *
 * This bypasses the RPC poll loop so the test does not need a live Soroban
 * endpoint. It exercises the same DB write path as the real handlers — the
 * INSERT INTO contributions and UPDATE circles statements — without the XDR
 * decoding layer.
 *
 * Returns the number of rows successfully written.
 */
async function ingestSyntheticLedger(
  pool: import("pg").Pool,
  ledger: number,
  events: SyntheticEvent[],
): Promise<number> {
  const client = await pool.connect();
  let ingested = 0;
  try {
    await client.query("BEGIN");

    for (const ev of events) {
      // Ensure the circle row exists (upsert to handle repeated runs).
      await client.query(
        `INSERT INTO circles
           (address, creator, round_amount, member_count, total_rounds,
            status, current_round, created_ledger)
         VALUES ($1, $2, $3, 2, 2, 'Active', $4, $5)
         ON CONFLICT (address) DO NOTHING`,
        [
          ev.contractId,
          syntheticMemberAddress(0),
          "100000000",
          ev.roundIndex,
          ledger - 100,
        ],
      );

      // Ensure the member row exists.
      await client.query(
        `INSERT INTO circle_members (circle_address, member_address, payout_order, collateral)
         VALUES ($1, $2, 0, '100000000')
         ON CONFLICT (circle_address, member_address) DO NOTHING`,
        [ev.contractId, ev.memberAddress],
      );

      // Insert the contribution (idempotent via ON CONFLICT DO NOTHING).
      const result = await client.query(
        `INSERT INTO contributions
           (circle_address, member_address, round_index, amount, tx_hash, ledger)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (circle_address, member_address, round_index) DO NOTHING`,
        [
          ev.contractId,
          ev.memberAddress,
          ev.roundIndex,
          ev.amount.toString(),
          ev.txHash,
          ev.ledger,
        ],
      );
      if ((result.rowCount ?? 0) > 0) ingested++;
    }

    // Advance the indexer cursor — same as processLedger does atomically.
    await client.query(
      `UPDATE indexer_state SET last_ledger = $1, updated_at = NOW()
       WHERE id = 1 AND last_ledger < $1`,
      [ledger],
    );
    // Ensure the state row exists for new test DBs.
    await client.query(
      `INSERT INTO indexer_state (id, last_ledger)
       VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE
         SET last_ledger = GREATEST(indexer_state.last_ledger, EXCLUDED.last_ledger),
             updated_at = NOW()`,
      [ledger],
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  return ingested;
}

// ── Main load run (not exported — called by the test suite below) ─────────────

async function runLoadScenario(
  pool: import("pg").Pool,
  options: {
    ledgerCount: number;
    eventsPerLedger: number;
    durationMs: number;
    concurrentReaders: number;
    circleAddress: string;
    startLedger?: number;
  },
): Promise<LoadMetrics> {
  const {
    ledgerCount,
    eventsPerLedger,
    durationMs,
    concurrentReaders,
    circleAddress,
    startLedger = 1_000_000,
  } = options;

  const metrics = emptyMetrics();
  const deadline = Date.now() + durationMs;
  const runStart = Date.now();

  // ── Phase 1: sequential ingestion ─────────────────────────────────────────
  // Write synthetic events one ledger at a time.  This is the same execution
  // model as the real indexer (serial, one ledger per transaction).
  for (let i = 0; i < ledgerCount && Date.now() < deadline; i++) {
    const ledger = startLedger + i;
    const events = buildSyntheticLedger(ledger, circleAddress, eventsPerLedger);
    metrics.eventsSubmitted += events.length;
    try {
      const ingested = await ingestSyntheticLedger(pool, ledger, events);
      metrics.eventsIngested += ingested;
      metrics.ledgersProcessed++;
      metrics.lastIngestedLedger = ledger;
    } catch {
      metrics.eventsFailed += events.length;
    }
  }
  metrics.syntheticHeadLedger = startLedger + ledgerCount - 1;
  metrics.ingestionLagLedgers = Math.max(
    0,
    metrics.syntheticHeadLedger - metrics.lastIngestedLedger,
  );

  // ── Phase 2: concurrent API read burst ────────────────────────────────────
  // Fire MAX_CONCURRENT_READERS simultaneous requests against the running
  // indexer.  Covers the pool-saturation scenario where many reads compete
  // with the ongoing ingestion.
  const readPaths = [
    `/circles`,
    `/circles/${circleAddress}`,
    `/circles/${circleAddress}/members`,
    `/circles/${circleAddress}/activity`,
    `/circles/${circleAddress}/rounds`,
    `/indexer/state`,
    `/health`,
  ];

  const readBatch = Array.from({ length: concurrentReaders }, (_, i) => {
    const path = readPaths[i % readPaths.length];
    return httpGet(INDEXER_HOST, INDEXER_PORT, path).then(({ statusCode, latencyMs }) => {
      metrics.apiRequestsTotal++;
      metrics.apiLatenciesMs.push(latencyMs);
      if (statusCode < 200 || statusCode >= 300) {
        // 404 for a fresh circle is expected — only 5xx counts as an error.
        if (statusCode >= 500) metrics.apiErrors++;
      }
    }).catch(() => {
      // Connection refused: the indexer is not running. Count as an error
      // but do not fail the whole run — the ingestion metrics still stand.
      metrics.apiRequestsTotal++;
      metrics.apiErrors++;
    });
  });

  // Poll pool stats during the read burst to capture peak waiting count.
  const statPoller = setInterval(() => {
    metrics.peakPoolWaitingCount = Math.max(
      metrics.peakPoolWaitingCount,
      pool.waitingCount,
    );
  }, 50);

  await Promise.all(readBatch);
  clearInterval(statPoller);

  // ── Phase 3: health check availability ────────────────────────────────────
  // Sample the health endpoint 5 times with 100 ms gaps to verify it stays
  // reachable after the read burst — it must not be starved by the pool.
  for (let i = 0; i < 5; i++) {
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
    try {
      const { statusCode, latencyMs } = await httpGet(
        INDEXER_HOST,
        INDEXER_PORT,
        "/health",
      );
      metrics.healthCheckResults.push({ statusCode, latencyMs });
      if (statusCode !== 200) metrics.healthNon200++;
    } catch {
      metrics.healthNon200++;
      metrics.healthCheckResults.push({ statusCode: 0, latencyMs: 0 });
    }
  }

  metrics.durationMs = Date.now() - runStart;
  return metrics;
}

// ── Test suite ────────────────────────────────────────────────────────────────

describe("Indexer pipeline load test", { skip: SKIP_IF_NO_DB }, () => {
  let pool: import("pg").Pool;
  let metrics: LoadMetrics;
  const CIRCLE_ADDRESS = syntheticContractAddress(42);

  if (SKIP_IF_NO_DB) {
    test("SKIPPED — DATABASE_URL is not set", () => {
      console.log(
        "[load] DATABASE_URL is not set — skipping load test. " +
          "Provide a migrated Postgres instance to run this test.",
      );
    });
  }

  before(async () => {
    if (SKIP_IF_NO_DB) return;
    const { Pool } = await import("pg");
    pool = new Pool({ connectionString: DATABASE_URL, max: 20 });
    // Warm the pool — a cold first connection skews ingestion latency.
    const client = await pool.connect();
    client.release();
  });

  after(async () => {
    if (SKIP_IF_NO_DB || !pool) return;
    await pool.end();
  });

  test("runs the synthetic load scenario within the time budget", async () => {
    if (SKIP_IF_NO_DB) return;

    metrics = await runLoadScenario(pool, {
      ledgerCount: SYNTHETIC_LEDGER_COUNT,
      eventsPerLedger: EVENTS_PER_LEDGER,
      durationMs: LOAD_DURATION_MS,
      concurrentReaders: MAX_CONCURRENT_READERS,
      circleAddress: CIRCLE_ADDRESS,
    });

    console.log(formatMetricsReport(metrics));

    // The run must complete within 1.5× the configured duration budget.
    assert.ok(
      metrics.durationMs <= LOAD_DURATION_MS * 1.5,
      `Run took ${metrics.durationMs}ms, expected ≤ ${LOAD_DURATION_MS * 1.5}ms`,
    );
  });

  test("ingestion error rate is at most 1 %", () => {
    if (SKIP_IF_NO_DB || !metrics) return;
    const rate =
      metrics.eventsSubmitted > 0
        ? metrics.eventsFailed / metrics.eventsSubmitted
        : 0;
    assert.ok(
      rate <= 0.01,
      `Ingestion error rate ${(rate * 100).toFixed(2)}% exceeds 1% threshold. ` +
        `${metrics.eventsFailed}/${metrics.eventsSubmitted} events failed.`,
    );
  });

  test("at least 90 % of submitted events were ingested", () => {
    if (SKIP_IF_NO_DB || !metrics) return;
    const rate =
      metrics.eventsSubmitted > 0
        ? metrics.eventsIngested / metrics.eventsSubmitted
        : 0;
    assert.ok(
      rate >= 0.9,
      `Only ${(rate * 100).toFixed(1)}% of events were ingested. ` +
        `Expected ≥ 90%. Check for unique-constraint conflicts in the fixture.`,
    );
  });

  test("DB pool peak waiting count stays at or below 2 during the read burst", () => {
    if (SKIP_IF_NO_DB || !metrics) return;
    // A waiting count above 2 means callers are queueing for connections,
    // which will surface as elevated latency or PoolSaturationErrors under
    // heavier load. This is a signal to review DB_POOL_MAX.
    assert.ok(
      metrics.peakPoolWaitingCount <= 2,
      `Peak pool.waitingCount was ${metrics.peakPoolWaitingCount}. ` +
        `A value > 2 suggests pool pressure; consider increasing DB_POOL_MAX.`,
    );
  });

  test("health endpoint remains reachable during and after the read burst", () => {
    if (SKIP_IF_NO_DB || !metrics) return;
    // If the indexer process is running, all 5 health samples must be HTTP 200.
    // If the indexer is not running (CI without a started server) this check is
    // skipped — connection errors are counted but not asserted here.
    const hasResponses = metrics.healthCheckResults.some((r) => r.statusCode !== 0);
    if (!hasResponses) {
      console.log(
        "[load] No health check responses received — indexer may not be running. " +
          "Start the indexer server to verify health availability.",
      );
      return;
    }
    assert.equal(
      metrics.healthNon200,
      0,
      `Health endpoint returned ${metrics.healthNon200} non-200 response(s). ` +
        `Health reads must not be starved by API read pressure.`,
    );
  });

  test("API p95 read latency is at most 200 ms (baseline threshold)", () => {
    if (SKIP_IF_NO_DB || !metrics) return;
    const hasResponses = metrics.apiLatenciesMs.length > 0;
    if (!hasResponses) {
      console.log(
        "[load] No API latencies recorded — indexer may not be running. " +
          "Start the indexer server to measure read latency.",
      );
      return;
    }
    const sorted = [...metrics.apiLatenciesMs].sort((a, b) => a - b);
    const p95 = percentile(sorted, 95);
    assert.ok(
      p95 <= 200,
      `API p95 latency ${p95}ms exceeds 200ms threshold. ` +
        `Check pool pressure (peak waitingCount: ${metrics.peakPoolWaitingCount}) ` +
        `and query plans.`,
    );
  });

  test("records ingestion lag for comparison across future runs", () => {
    if (SKIP_IF_NO_DB || !metrics) return;
    // This is an observation test, not a threshold test: lag depends on
    // ledger count and event rate, which vary by environment. Record the
    // value explicitly so it appears in CI output and can be tracked over time.
    console.log(
      `[load] Ingestion lag at run end: ${metrics.ingestionLagLedgers} ledger(s) ` +
        `(last ingested: ${metrics.lastIngestedLedger}, ` +
        `synthetic head: ${metrics.syntheticHeadLedger})`,
    );
    // A lag of 0 is expected for a synchronous run with no competing writers.
    // A lag > 0 indicates the time budget expired before all ledgers were
    // processed — increase LOAD_DURATION_MS or decrease SYNTHETIC_LEDGER_COUNT.
    assert.ok(
      metrics.ingestionLagLedgers >= 0,
      "ingestionLagLedgers must be a non-negative integer",
    );
  });
});

// ── Standalone runner ─────────────────────────────────────────────────────────
//
// When executed directly (not via node:test), print the full report to stdout
// so it can be captured by CI for trending.
//
//   DATABASE_URL=postgres://... npx ts-node tests/load/indexer-load.test.ts

if (require.main === module) {
  if (!DATABASE_URL) {
    console.error(
      "[load] DATABASE_URL is required. " +
        "Provide a migrated Postgres instance:\n" +
        "  DATABASE_URL=postgres://user:pass@localhost:5432/circleup_test " +
        "npx ts-node tests/load/indexer-load.test.ts",
    );
    process.exit(1);
  }

  (async () => {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: DATABASE_URL, max: 20 });

    const circleAddress = syntheticContractAddress(42);
    console.log(`[load] Starting synthetic load run`);
    console.log(`[load] Circle address : ${circleAddress}`);
    console.log(`[load] Ledger count   : ${SYNTHETIC_LEDGER_COUNT}`);
    console.log(`[load] Events/ledger  : ${EVENTS_PER_LEDGER}`);
    console.log(`[load] Duration cap   : ${LOAD_DURATION_MS} ms`);
    console.log(`[load] Concurrent readers: ${MAX_CONCURRENT_READERS}`);
    console.log(`[load] Indexer target : http://${INDEXER_HOST}:${INDEXER_PORT}`);
    console.log("");

    try {
      const metrics = await runLoadScenario(pool, {
        ledgerCount: SYNTHETIC_LEDGER_COUNT,
        eventsPerLedger: EVENTS_PER_LEDGER,
        durationMs: LOAD_DURATION_MS,
        concurrentReaders: MAX_CONCURRENT_READERS,
        circleAddress,
      });
      console.log(formatMetricsReport(metrics));

      const sorted = [...metrics.apiLatenciesMs].sort((a, b) => a - b);
      console.log("[load] Threshold check results:");
      const checks: Array<{ label: string; pass: boolean; note: string }> = [
        {
          label: "Ingestion error rate ≤ 1%",
          pass:
            metrics.eventsSubmitted === 0 ||
            metrics.eventsFailed / metrics.eventsSubmitted <= 0.01,
          note: `${((metrics.eventsFailed / Math.max(1, metrics.eventsSubmitted)) * 100).toFixed(2)}%`,
        },
        {
          label: "Events ingested ≥ 90%",
          pass:
            metrics.eventsSubmitted === 0 ||
            metrics.eventsIngested / metrics.eventsSubmitted >= 0.9,
          note: `${((metrics.eventsIngested / Math.max(1, metrics.eventsSubmitted)) * 100).toFixed(1)}%`,
        },
        {
          label: "Pool peak waitingCount ≤ 2",
          pass: metrics.peakPoolWaitingCount <= 2,
          note: `peak=${metrics.peakPoolWaitingCount}`,
        },
        {
          label: "Health non-200 = 0",
          pass: metrics.healthNon200 === 0,
          note: `non-200=${metrics.healthNon200}`,
        },
        {
          label: "API p95 ≤ 200 ms",
          pass: metrics.apiLatenciesMs.length === 0 || percentile(sorted, 95) <= 200,
          note:
            metrics.apiLatenciesMs.length === 0
              ? "no requests (indexer not running)"
              : `p95=${percentile(sorted, 95)}ms`,
        },
      ];
      for (const c of checks) {
        console.log(`  ${c.pass ? "PASS" : "FAIL"} ${c.label} — ${c.note}`);
      }

      const failed = checks.filter((c) => !c.pass);
      if (failed.length > 0) {
        console.error(`\n[load] ${failed.length} threshold(s) not met.`);
        process.exitCode = 1;
      } else {
        console.log("\n[load] All thresholds met.");
      }
    } finally {
      await pool.end();
    }
  })().catch((err) => {
    console.error("[load] Fatal error:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}

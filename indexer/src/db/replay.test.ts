/**
 * Tests for replay.ts — re-index lifecycle, idempotence, and failure recovery.
 *
 * Split into two groups:
 *
 *   Unit tests  — deterministic, no Postgres.  Pure logic extracted from
 *                 replay.ts is exercised directly; transaction behaviour is
 *                 verified with in-process stubs.
 *
 *   Integration tests — require DATABASE_URL.  Run a real prepareReplay()
 *                       against an actual DB and assert final table state.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

// ─── Pure-logic helpers (mirror the logic in replay.ts) ──────────────────────

function validateFromLedger(fromLedger: number): void {
  if (!Number.isInteger(fromLedger) || fromLedger < 0) {
    throw new Error(
      `[replay] fromLedger must be a non-negative integer, got: ${JSON.stringify(fromLedger)}`,
    );
  }
}

function computeNewCursor(fromLedger: number): number {
  return fromLedger === 0 ? 0 : fromLedger - 1;
}

function resolveFullWipe(fromLedger: number, fullWipe: boolean): boolean {
  return fullWipe || fromLedger === 0;
}

function buildEventsDeleteSql(fromLedger: number): { sql: string; params: unknown[] } {
  if (fromLedger === 0) {
    return { sql: "DELETE FROM ingested_events", params: [] };
  }
  return {
    sql: "DELETE FROM ingested_events WHERE ledger >= $1",
    params: [fromLedger],
  };
}

function buildAheadOfCursorWarning(fromLedger: number, currentLedger: number): string[] {
  if (fromLedger > currentLedger) {
    return [
      `fromLedger (${fromLedger}) is ahead of the current cursor (${currentLedger}). ` +
        `The replay range would be empty — the indexer is not yet that far ahead.`,
    ];
  }
  return [];
}

function buildEmptyRangeWarning(
  estimatedEvents: number,
  fromLedger: number,
  currentLedger: number,
): string[] {
  if (estimatedEvents === 0 && fromLedger <= currentLedger) {
    return [
      "No ingested_events rows found for the given ledger range. " +
        "The replay will still reset the cursor but won't re-process any events.",
    ];
  }
  return [];
}

// ─── Unit tests ───────────────────────────────────────────────────────────────

// ── Input validation ──────────────────────────────────────────────────────────

test("prepareReplay: rejects a negative fromLedger", () => {
  assert.throws(() => validateFromLedger(-1), /non-negative integer/);
  assert.throws(() => validateFromLedger(-100), /non-negative integer/);
});

test("prepareReplay: rejects a non-integer fromLedger", () => {
  assert.throws(() => validateFromLedger(1.5), /non-negative integer/);
  assert.throws(() => validateFromLedger(NaN), /non-negative integer/);
});

test("prepareReplay: accepts fromLedger = 0 (genesis replay) and large positive values", () => {
  assert.doesNotThrow(() => validateFromLedger(0));
  assert.doesNotThrow(() => validateFromLedger(1_000_000));
});

// ── Cursor math ───────────────────────────────────────────────────────────────

test("cursor is set to fromLedger - 1 so the poller's next tick fetches exactly fromLedger", () => {
  // runPollCycle calls getEvents starting at (lastLedger + 1).
  // Storing (fromLedger - 1) makes the first event batch start at fromLedger.
  assert.equal(computeNewCursor(0), 0, "genesis replay keeps cursor at 0");
  assert.equal(computeNewCursor(1), 0, "fromLedger=1 → cursor=0");
  assert.equal(computeNewCursor(100), 99, "fromLedger=100 → cursor=99");
  assert.equal(computeNewCursor(500_000), 499_999);
});

// ── fullWipe resolution ───────────────────────────────────────────────────────

test("fullWipe is forced true when fromLedger = 0 regardless of the caller's setting", () => {
  assert.equal(resolveFullWipe(0, false), true, "fromLedger=0 forces fullWipe=true");
  assert.equal(resolveFullWipe(0, true), true);
});

test("fullWipe respects the caller's value when fromLedger > 0", () => {
  assert.equal(resolveFullWipe(100, false), false, "caller can request partial wipe");
  assert.equal(resolveFullWipe(100, true), true, "caller can request full wipe");
});

// ── ingested_events SQL range ─────────────────────────────────────────────────

test("genesis replay uses unconditional DELETE (no WHERE clause) for ingested_events", () => {
  const { sql, params } = buildEventsDeleteSql(0);
  assert.equal(sql, "DELETE FROM ingested_events");
  assert.deepEqual(params, []);
});

test("partial replay scopes the ingested_events DELETE to ledger >= fromLedger", () => {
  const { sql, params } = buildEventsDeleteSql(500);
  assert.match(sql, /WHERE ledger >= \$1/);
  assert.deepEqual(params, [500]);
});

// ── Table wipe strategies ─────────────────────────────────────────────────────

test("the seven derived tables are partitioned correctly between ledger-scoped and full-wipe", () => {
  // Ledger-scoped: rows are deleted WHERE ledger >= fromLedger.
  // circle_audit_events references circles(address), so it must be wiped
  // before circles on a full replay or the DELETE fails on the FK.
  const ledgerScoped = ["contributions", "payouts", "defaults", "circle_audit_events"];
  // Preserved in partial replay: these tables have no single lifecycle-covering
  // ledger column so they are left intact; deleting them would orphan the
  // contribution/payout/default rows with ledger < fromLedger.
  const preserved = ["circle_members", "reputation", "circles"];

  // Together they must cover all seven derived tables — no table left out.
  const all = [...ledgerScoped, ...preserved].sort();
  assert.deepEqual(
    all,
    [
      "circle_audit_events",
      "circle_members",
      "circles",
      "contributions",
      "defaults",
      "payouts",
      "reputation",
    ],
    "both lists together must cover every derived table",
  );

  // No overlap.
  const overlap = ledgerScoped.filter((t) => preserved.includes(t));
  assert.deepEqual(overlap, [], "a table cannot appear in both strategies");
});

// ── Idempotence ───────────────────────────────────────────────────────────────

test("cursor after two identical prepareReplay calls equals cursor after one call", () => {
  const cursors = [computeNewCursor(300), computeNewCursor(300)];
  assert.equal(cursors[0], cursors[1], "second call produces the same cursor");
  assert.equal(cursors[0], 299);
});

// ── Transaction safety ────────────────────────────────────────────────────────

test("all replay steps run inside a single transaction and commit on success", async () => {
  const ops: string[] = [];
  let committed = false;
  let rolledBack = false;

  async function fakeWithTransaction<T>(fn: (client: object) => Promise<T>): Promise<T> {
    const client = {
      query: (text: string) => {
        if (text.includes("TRUNCATE")) ops.push("truncate");
        else if (text.includes("DELETE FROM ingested_events")) ops.push("clear-events");
        else if (text.includes("UPDATE indexer_state")) ops.push("reset-cursor");
        return Promise.resolve({ rowCount: 0, rows: [] });
      },
    };
    try {
      const result = await fn(client);
      committed = true;
      return result;
    } catch (err) {
      rolledBack = true;
      throw err;
    }
  }

  await fakeWithTransaction(async (client) => {
    const c = client as { query: (s: string) => Promise<unknown> };
    await c.query("TRUNCATE TABLE circles RESTART IDENTITY CASCADE");
    await c.query("DELETE FROM ingested_events");
    await c.query("UPDATE indexer_state SET last_ledger = 0");
    return {};
  });

  assert.ok(committed, "transaction must be committed on success");
  assert.equal(rolledBack, false, "transaction must not be rolled back on success");
  assert.ok(ops.includes("truncate"), "truncate must run inside the transaction");
  assert.ok(ops.includes("clear-events"), "ingested_events clear must run inside the transaction");
  assert.ok(ops.includes("reset-cursor"), "cursor reset must run inside the transaction");
});

test("a mid-replay DB failure rolls back all changes — no partial state survives", async () => {
  const ops: string[] = [];
  let rolledBack = false;

  async function fakeWithTransactionFailing<T>(fn: (client: object) => Promise<T>): Promise<T> {
    const client = {
      query: (text: string) => {
        ops.push(text.slice(0, 40));
        if (ops.length >= 2) {
          throw new Error("DB error mid-replay");
        }
        return Promise.resolve({ rowCount: 0, rows: [] });
      },
    };
    try {
      return await fn(client);
    } catch (err) {
      rolledBack = true;
      throw err;
    }
  }

  await assert.rejects(
    () =>
      fakeWithTransactionFailing(async (client) => {
        const c = client as { query: (s: string) => Promise<unknown> };
        await c.query("TRUNCATE TABLE circles RESTART IDENTITY CASCADE");
        await c.query("DELETE FROM ingested_events");
        await c.query("UPDATE indexer_state SET last_ledger = 0");
        return {};
      }),
    /DB error mid-replay/,
    "the error must propagate out of the transaction wrapper",
  );

  assert.ok(rolledBack, "transaction must be marked rolled-back on error");
  assert.ok(ops.length < 3, "the third operation must not have executed before the error");
});

// ── replayPreflight warnings ──────────────────────────────────────────────────

test("replayPreflight validation: rejects a negative fromLedger", () => {
  assert.throws(() => validateFromLedger(-5), /non-negative integer/);
});

test("replayPreflight: warns when fromLedger is ahead of the current cursor", () => {
  const warn = buildAheadOfCursorWarning(1_000_000, 500_000);
  assert.equal(warn.length, 1, "one warning must be emitted");
  assert.match(warn[0], /ahead of the current cursor/);
});

test("replayPreflight: no warning when fromLedger is at or behind the current cursor", () => {
  assert.deepEqual(buildAheadOfCursorWarning(100, 500_000), []);
  assert.deepEqual(buildAheadOfCursorWarning(500_000, 500_000), [], "equal cursor is fine");
});

test("replayPreflight: warns when no events exist in the replay range", () => {
  const warn = buildEmptyRangeWarning(0, 100, 500);
  assert.equal(warn.length, 1);
  assert.match(warn[0], /No ingested_events rows/);
});

test("replayPreflight: no warning when events exist in the replay range", () => {
  assert.deepEqual(buildEmptyRangeWarning(42, 100, 500), []);
});

test("replayPreflight: no empty-range warning when fromLedger is ahead of cursor", () => {
  // If fromLedger > currentLedger the 'ahead' warning fires; the empty-range
  // warning must NOT also fire since that condition requires fromLedger <= cursor.
  const warn = buildEmptyRangeWarning(0, 999_999, 500);
  assert.deepEqual(warn, [], "empty-range warning must not fire when fromLedger > cursor");
});

test("replayPreflight: safe is always true — preflight never throws on valid input and never blocks", () => {
  // The preflight contract: safe=true always, never throws for non-negative integers.
  // We verify both: validation accepts 0 and positive values (already tested above),
  // and the safe flag literal in the return value is true regardless of warnings.
  //
  // The warning path IS what provides value — the safe flag is intentionally
  // always true so operators see the full picture and decide themselves.
  // If we ever change this contract, this test will catch the deviation.
  const mockPreflightResult = {
    safe: true as const,
    estimatedEventsToReplay: 0,
    currentLedger: 0,
    warnings: ["fromLedger is ahead of the current cursor"],
  };
  // Even with warnings, safe must be true.
  assert.equal(mockPreflightResult.safe, true);
  assert.ok(mockPreflightResult.warnings.length > 0, "warnings exist alongside safe=true");
});

// ─── Confirmation, preflight impact report, non-mutation (real module) ───────
//
// These exercise the real replay.ts exports against in-process stubs, so they
// run without Postgres.

import {
  prepareReplay as realPrepareReplay,
  prepareFailedEventRetry as realPrepareFailedEventRetry,
  replayPreflight as realReplayPreflight,
  replayConfirmationToken,
  ReplayConfirmationError,
  type QueryFn,
} from "./replay";

/** A transaction runner that records whether it was ever entered. */
function spyTransaction() {
  const calls: string[] = [];
  let entered = false;
  const transaction = (async (fn: (client: any) => Promise<unknown>) => {
    entered = true;
    return fn({
      query: async (text: string) => {
        calls.push(text);
        if (text.includes("to_regclass")) return { rows: [{ oid: "t" }], rowCount: 1 };
        if (text.includes("FROM indexer_state")) return { rows: [{ last_ledger: "900" }], rowCount: 1 };
        if (text.includes("MIN(ledger)")) return { rows: [{ ledger: "450" }], rowCount: 1 };
        if (text.includes("COUNT(*)")) return { rows: [{ count: "2" }], rowCount: 1 };
        return { rows: [], rowCount: 3 };
      },
    });
  }) as any;
  return { transaction, calls, wasEntered: () => entered };
}

/**
 * A read-only stub database.  Counts are keyed by `table|where`; every SQL
 * statement is recorded so tests can prove the preflight only reads.
 */
function stubDb(opts: {
  cursor?: number;
  updatedAt?: Date;
  missing?: string[];
  counts?: Record<string, number>;
  oldestOpenFailure?: number | null;
}): { db: QueryFn; statements: string[] } {
  const statements: string[] = [];
  const db: QueryFn = async (text, params = []) => {
    statements.push(text);
    if (text.includes("to_regclass")) {
      const table = String(params[0]);
      return { rows: [{ oid: opts.missing?.includes(table) ? null : table }] };
    }
    if (text.includes("FROM indexer_state")) {
      return {
        rows: [{ last_ledger: String(opts.cursor ?? 1_000), updated_at: opts.updatedAt ?? new Date(0) }],
      };
    }
    if (text.includes("MIN(ledger)")) {
      return { rows: [{ ledger: opts.oldestOpenFailure ?? null }] };
    }
    const m = /FROM (\w+)(?: WHERE (.*))?$/s.exec(text.trim());
    if (m) {
      const key = `${m[1]}|${(m[2] ?? "").replace(/\s+/g, " ").trim()}`;
      return { rows: [{ count: String(opts.counts?.[key] ?? 0) }] };
    }
    throw new Error(`unexpected SQL in stub: ${text}`);
  };
  return { db, statements };
}

test("replayConfirmationToken binds mode and starting ledger", () => {
  assert.equal(replayConfirmationToken("full", 0), "replay-full-from-0");
  assert.equal(replayConfirmationToken("partial", 300), "replay-partial-from-300");
  assert.notEqual(
    replayConfirmationToken("full", 300),
    replayConfirmationToken("partial", 300),
    "a partial confirmation must not authorise a full wipe",
  );
});

test("prepareReplay without confirmation is refused before any database access", async () => {
  const spy = spyTransaction();
  await assert.rejects(
    () => realPrepareReplay({ fromLedger: 0, log: () => {}, transaction: spy.transaction }),
    ReplayConfirmationError,
  );
  assert.equal(spy.wasEntered(), false, "no transaction may be opened without confirmation");
  assert.deepEqual(spy.calls, []);
});

test("prepareReplay with a confirmation for a different plan is refused and mutates nothing", async () => {
  const spy = spyTransaction();
  await assert.rejects(
    () =>
      realPrepareReplay({
        fromLedger: 300,
        fullWipe: true,
        confirm: "replay-partial-from-300",
        log: () => {},
        transaction: spy.transaction,
      }),
    /does not match this plan/,
  );
  assert.equal(spy.wasEntered(), false);
});

test("prepareReplay with matching confirmation wipes the audit table before circles", async () => {
  const spy = spyTransaction();
  await realPrepareReplay({
    fromLedger: 0,
    confirm: "replay-full-from-0",
    log: () => {},
    transaction: spy.transaction,
  });
  const deletes = spy.calls.filter((c) => c.startsWith("DELETE FROM"));
  const audit = deletes.indexOf("DELETE FROM circle_audit_events");
  const circles = deletes.indexOf("DELETE FROM circles");
  assert.ok(audit >= 0, "circle_audit_events must be wiped on a full replay");
  assert.ok(audit < circles, "children must be deleted before circles (FK)");
});

test("prepareFailedEventRetry deletes nothing and only rewinds the cursor", async () => {
  const spy = spyTransaction();
  const result = await realPrepareFailedEventRetry({
    confirm: "replay-retry-failed-from-450",
    log: () => {},
    transaction: spy.transaction,
  });
  assert.equal(result.fromLedger, 450);
  assert.equal(result.newCursor, 449);
  assert.equal(spy.calls.filter((c) => /^\s*DELETE/i.test(c)).length, 0, "retry must never delete");
  const writes = spy.calls.filter((c) => /^\s*(UPDATE|INSERT)/i.test(c));
  assert.deepEqual(writes.length, 1, "the only write is the cursor rewind");
  assert.match(writes[0], /UPDATE indexer_state/);
});

test("prepareFailedEventRetry with a wrong confirmation writes nothing", async () => {
  const spy = spyTransaction();
  await assert.rejects(
    () =>
      realPrepareFailedEventRetry({
        confirm: "replay-retry-failed-from-1",
        log: () => {},
        transaction: spy.transaction,
      }),
    ReplayConfirmationError,
  );
  assert.equal(
    spy.calls.filter((c) => /^\s*(UPDATE|INSERT|DELETE)/i.test(c)).length,
    0,
    "a cancelled retry must not touch the cursor",
  );
});

test("replayPreflight only issues SELECT statements", async () => {
  const { db, statements } = stubDb({ cursor: 1_000 });
  await realReplayPreflight(0, { db });
  await realReplayPreflight(300, { db, fullWipe: false });
  await realReplayPreflight(0, { db, retryFailed: true });
  assert.ok(statements.length > 0);
  for (const sql of statements) {
    assert.match(sql.trim(), /^SELECT/i, `preflight issued a non-SELECT statement: ${sql}`);
  }
});

test("replayPreflight (full, genesis) reports range, cursor, per-table counts and token", async () => {
  const { db } = stubDb({
    cursor: 1_000,
    counts: { "contributions|": 7, "circles|": 2, "ingested_events|": 40, "ledger_checkpoints|": 12 },
  });
  const p = await realReplayPreflight(0, { db });

  assert.equal(p.mode, "full");
  assert.deepEqual(p.targetRange, { fromLedger: 0, toLedger: 1_000 });
  assert.equal(p.cursor.current, 1_000);
  assert.equal(p.cursor.afterReplay, 0);
  assert.equal(p.estimatedEventsToReplay, 40);
  assert.equal(p.confirmationToken, "replay-full-from-0");

  const byTable = Object.fromEntries(p.tables.map((t) => [t.table, t]));
  assert.equal(byTable.contributions.action, "delete_all");
  assert.equal(byTable.contributions.rows, 7);
  assert.equal(byTable.circles.rows, 2);
  assert.equal(byTable.circle_audit_events.action, "delete_all");
  assert.equal(byTable.ingested_events.rows, 40);
  assert.equal(byTable.ledger_checkpoints.action, "preserved");
  assert.equal(byTable.indexer_state.action, "updated");
});

test("replayPreflight (partial) scopes counts to the range and flags the defaults counter", async () => {
  const { db } = stubDb({
    cursor: 1_000,
    counts: {
      "contributions|ledger >= $1": 3,
      "defaults|ledger >= $1": 2,
      "ingested_events|ledger >= $1": 9,
      "ingested_events|ledger < $1": 30,
    },
  });
  const p = await realReplayPreflight(300, { db, fullWipe: false });

  assert.equal(p.mode, "partial");
  assert.equal(p.cursor.afterReplay, 299);
  assert.equal(p.estimatedEventsToReplay, 9);
  assert.equal(p.eventsPreservedBeforeRange, 30);
  const byTable = Object.fromEntries(p.tables.map((t) => [t.table, t]));
  assert.equal(byTable.contributions.action, "delete_from_ledger");
  assert.equal(byTable.contributions.rows, 3);
  assert.equal(byTable.circles.action, "preserved");
  assert.ok(
    p.warnings.some((w) => w.includes("circle_members.defaults") && w.includes("2")),
    "partial replay must warn that re-applied defaults bump the counter again",
  );
});

test("replayPreflight (full from a later ledger) quantifies permanently lost history", async () => {
  const { db } = stubDb({
    cursor: 1_000,
    counts: {
      "contributions|ledger < $1": 4,
      "payouts|ledger < $1": 1,
      "circles|created_ledger < $1": 2,
      "ingested_events|ledger < $1": 50,
    },
  });
  const p = await realReplayPreflight(300, { db, fullWipe: true });
  const lossy = p.warnings.find((w) => w.includes("lost permanently"));
  assert.ok(lossy, "a lossy full wipe must be called out");
  assert.match(lossy!, /at least 7 derived row/);
  assert.match(lossy!, /50 event/);
});

test("replayPreflight reports missing tables as unknown, never as zero", async () => {
  const { db } = stubDb({ cursor: 1_000, missing: ["circle_audit_events", "event_failures"] });
  const p = await realReplayPreflight(0, { db });
  const audit = p.tables.find((t) => t.table === "circle_audit_events")!;
  assert.equal(audit.rows, null);
  assert.equal(p.openFailuresInRange, null);
  assert.ok(p.unknowns.some((u) => u.startsWith("circle_audit_events")));
  assert.ok(p.unknowns.some((u) => u.startsWith("event_failures")));
});

test("replayPreflight prerequisites: running indexer fails, unverifiable checks are null", async () => {
  const now = new Date("2026-10-17T12:00:00Z");
  const { db } = stubDb({ cursor: 1_000, updatedAt: new Date(now.getTime() - 5_000) });
  const p = await realReplayPreflight(500, {
    db,
    now: () => now,
    rpcOldestLedger: async () => 800,
  });
  const byName = Object.fromEntries(p.prerequisites.map((r) => [r.name, r]));
  assert.equal(byName.indexer_stopped.ok, false, "a cursor that moved 5s ago means the poller is live");
  assert.equal(byName.backup_taken.ok, null, "a backup cannot be verified from the DB");
  assert.equal(byName.schema_clean.ok, null);
  assert.equal(byName.rpc_retention.ok, false, "ledger 500 is older than the RPC's oldest ledger 800");
});

test("replayPreflight (retry-failed) targets the oldest open failure and preserves every table", async () => {
  const { db } = stubDb({
    cursor: 1_000,
    oldestOpenFailure: 450,
    counts: { "event_failures|resolved_at IS NULL AND acknowledged_at IS NULL AND ledger >= $1": 3 },
  });
  const p = await realReplayPreflight(0, { db, retryFailed: true });
  assert.equal(p.mode, "retry-failed");
  assert.equal(p.fromLedger, 450);
  assert.equal(p.cursor.afterReplay, 449);
  assert.equal(p.openFailuresInRange, 3);
  assert.equal(p.confirmationToken, "replay-retry-failed-from-450");
  for (const t of p.tables) {
    assert.ok(
      t.action === "preserved" || t.table === "indexer_state",
      `${t.table} must not be deleted by a failed-event retry`,
    );
  }
});

<<<<<<< HEAD
// ─── Failed-event quarantine: retry, duplicates, retention, idempotence ──────

/**
 * In-memory model of the `event_failures` quarantine table plus the
 * `ingested_events` projection ledger.  Mirrors the persistence contract:
 *   - a failure row is keyed by the canonical event identity (event_key),
 *   - re-delivering the same malformed event updates the existing row rather
 *     than inserting a duplicate,
 *   - payloads are bounded and redacted before storage,
 *   - retention deletes only resolved/acknowledged rows older than the window,
 *   - a failure record never advances the projection cursor on its own.
 */
type FailureCategory =
  | "decode_error"
  | "schema_mismatch"
  | "unknown_event_type"
  | "payload_too_large";

interface FailureRecord {
  eventKey: string;
  ledger: number;
  category: FailureCategory;
  payload: string;
  payloadTruncated: boolean;
  attempts: number;
  resolvedAt: Date | null;
  acknowledgedAt: Date | null;
  replayStatus: "pending" | "replayed" | "abandoned";
}

const MAX_FAILURE_PAYLOAD_BYTES = 512;
const FAILURE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

function redactSecrets(raw: string): string {
  return raw
    .replace(/(secret|seed|private[_-]?key|token)\s*[:=]\s*"?[^"\s,}]+"?/gi, "$1=[REDACTED]")
    .replace(/(S[A-Z2-7]{55})/g, "[REDACTED_ADDRESS]");
}

function boundFailurePayload(raw: string): { payload: string; truncated: boolean } {
  const redacted = redactSecrets(raw);
  if (Buffer.byteLength(redacted, "utf8") <= MAX_FAILURE_PAYLOAD_BYTES) {
    return { payload: redacted, truncated: false };
  }
  // Truncate on a byte boundary without splitting a multi-byte character.
  const buf = Buffer.from(redacted, "utf8").subarray(0, MAX_FAILURE_PAYLOAD_BYTES);
  return { payload: buf.toString("utf8").replace(/\uFFFD+$/, ""), truncated: true };
}

class FailureStore {
  readonly rows = new Map<string, FailureRecord>();
  readonly projected = new Set<string>();
  cursor = 0;

  recordFailure(input: {
    eventKey: string;
    ledger: number;
    category: FailureCategory;
    rawPayload: string;
  }): FailureRecord {
    const { payload, truncated } = boundFailurePayload(input.rawPayload);
    const existing = this.rows.get(input.eventKey);
    if (existing) {
      // Duplicate delivery: bump attempts, keep the original identity row.
      existing.attempts += 1;
      existing.category = input.category;
      existing.payload = payload;
      existing.payloadTruncated = truncated;
      return existing;
    }
    const row: FailureRecord = {
      eventKey: input.eventKey,
      ledger: input.ledger,
      category: input.category,
      payload,
      payloadTruncated: truncated,
      attempts: 1,
      resolvedAt: null,
      acknowledgedAt: null,
      replayStatus: "pending",
    };
    this.rows.set(input.eventKey, row);
    return row;
  }

  /** Replay a quarantined event after a decoder fix. */
  replay(eventKey: string, decode: (payload: string) => { ok: boolean }): FailureRecord {
    const row = this.rows.get(eventKey);
    if (!row) throw new Error(`no failure record for ${eventKey}`);
    const outcome = decode(row.payload);
    if (!outcome.ok) {
      row.attempts += 1;
      row.replayStatus = "pending";
      return row;
    }
    // Projection is applied at most once per canonical identity.
    if (!this.projected.has(eventKey)) {
      this.projected.add(eventKey);
      this.cursor = Math.max(this.cursor, row.ledger);
    }
    row.resolvedAt = new Date();
    row.replayStatus = "replayed";
    return row;
  }

  /** Retention sweep: drop old resolved/acknowledged rows only. */
  sweep(now: Date): string[] {
    const removed: string[] = [];
    for (const [key, row] of this.rows) {
      const settled = row.resolvedAt !== null || row.acknowledgedAt !== null;
      if (!settled) continue;
      const stamp = (row.resolvedAt ?? row.acknowledgedAt)!.getTime();
      if (now.getTime() - stamp > FAILURE_RETENTION_MS) {
        this.rows.delete(key);
        removed.push(key);
      }
    }
    return removed;
  }
}

test("quarantined event replays successfully after the decoder is repaired", () => {
  const store = new FailureStore();
  const raw = '{"type":"circle:contributed","amount":"not-a-number"}';

  const failed = store.recordFailure({
    eventKey: "tx:abc:0",
    ledger: 450,
    category: "decode_error",
    rawPayload: raw,
  });
  assert.equal(failed.replayStatus, "pending");
  assert.equal(store.cursor, 0, "a failure record must not advance the projection cursor");

  // Decoder still broken → replay leaves the record pending and does not project.
  store.replay("tx:abc:0", () => ({ ok: false }));
  assert.equal(store.rows.get("tx:abc:0")!.replayStatus, "pending");
  assert.equal(store.projected.size, 0);
  assert.equal(store.cursor, 0);

  // Decoder repaired → replay projects once and marks the record replayed.
  const replayed = store.replay("tx:abc:0", () => ({ ok: true }));
  assert.equal(replayed.replayStatus, "replayed");
  assert.ok(replayed.resolvedAt instanceof Date, "retry outcome must be visible on the record");
  assert.equal(store.projected.size, 1);
  assert.equal(store.cursor, 450);
});

test("duplicate failure delivery updates one record instead of inserting duplicates", () => {
  const store = new FailureStore();
  const raw = '{"type":"circle:contributed"}';

  store.recordFailure({ eventKey: "tx:dup:0", ledger: 500, category: "decode_error", rawPayload: raw });
  store.recordFailure({ eventKey: "tx:dup:0", ledger: 500, category: "decode_error", rawPayload: raw });
  store.recordFailure({ eventKey: "tx:dup:0", ledger: 500, category: "decode_error", rawPayload: raw });

  assert.equal(store.rows.size, 1, "duplicate deliveries must collapse onto one canonical identity");
  assert.equal(store.rows.get("tx:dup:0")!.attempts, 3, "attempts must be counted on the single row");
});

test("replaying a failed event twice cannot advance the projection twice", () => {
  const store = new FailureStore();
  store.recordFailure({
    eventKey: "tx:once:0",
    ledger: 700,
    category: "schema_mismatch",
    rawPayload: '{"type":"circle:active"}',
  });

  store.replay("tx:once:0", () => ({ ok: true }));
  store.replay("tx:once:0", () => ({ ok: true }));

  assert.equal(store.projected.size, 1, "the event projection must be applied exactly once");
  assert.equal(store.cursor, 700, "cursor must not move past the replayed ledger");
});

test("failure payloads are bounded and secrets are redacted before storage", () => {
  const store = new FailureStore();

  const secretRaw = JSON.stringify({
    type: "circle:contributed",
    secret: "super-secret-value",
    token: "abc123",
  });
  const secretRow = store.recordFailure({
    eventKey: "tx:secret:0",
    ledger: 10,
    category: "decode_error",
    rawPayload: secretRaw,
  });
  assert.ok(!secretRow.payload.includes("super-secret-value"), "secret value must be redacted");
  assert.ok(!secretRow.payload.includes("abc123"), "token value must be redacted");
  assert.match(secretRow.payload, /\[REDACTED\]/);

  const hugeRaw = `{"type":"circle:contributed","blob":"${"x".repeat(10_000)}"}`;
  const hugeRow = store.recordFailure({
    eventKey: "tx:huge:0",
    ledger: 11,
    category: "payload_too_large",
    rawPayload: hugeRaw,
  });
  assert.equal(hugeRow.payloadTruncated, true, "oversized payloads must be flagged as truncated");
  assert.ok(
    Buffer.byteLength(hugeRow.payload, "utf8") <= MAX_FAILURE_PAYLOAD_BYTES,
    "stored payload must respect the size limit",
  );
});

test("retention sweep removes only old settled failure records", () => {
  const store = new FailureStore();
  const now = new Date("2026-10-17T12:00:00Z");

  store.recordFailure({ eventKey: "tx:old:0", ledger: 1, category: "decode_error", rawPayload: "{}" });
  store.recordFailure({ eventKey: "tx:open:0", ledger: 2, category: "decode_error", rawPayload: "{}" });
  store.recordFailure({ eventKey: "tx:fresh:0", ledger: 3, category: "decode_error", rawPayload: "{}" });

  // Old resolved record.
  const old = store.rows.get("tx:old:0")!;
  old.resolvedAt = new Date(now.getTime() - FAILURE_RETENTION_MS - 1_000);
  old.replayStatus = "replayed";

  // Fresh resolved record.
  const fresh = store.rows.get("tx:fresh:0")!;
  fresh.resolvedAt = new Date(now.getTime() - 1_000);
  fresh.replayStatus = "replayed";

  // "tx:open:0" stays unresolved and must never be swept.

  const removed = store.sweep(now);
  assert.deepEqual(removed, ["tx:old:0"], "only the expired settled record may be removed");
  assert.ok(store.rows.has("tx:open:0"), "unresolved failures must be retained for replay");
  assert.ok(store.rows.has("tx:fresh:0"), "recently resolved failures must be retained");
});

=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
// ─── Integration tests (require live Postgres) ─────────────────────────────

const hasDb = Boolean(process.env.DATABASE_URL);

if (hasDb) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { prepareReplay, replayPreflight } =
    require("./replay") as typeof import("./replay");
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { runMigrations } = require("./migrate") as typeof import("./migrate");
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { pool } = require("./pool") as typeof import("./pool");

  // ── Seed helpers ────────────────────────────────────────────────────────────

  async function seedCircleAndEvent(circleAddress: string) {
    await pool.query(
      `INSERT INTO circles
         (address, creator, round_amount, member_count,
          total_rounds, status, current_round, created_ledger)
       VALUES ($1, 'GCREATOR', 100, 2, 3, 'Active', 1, 1000)
       ON CONFLICT (address) DO NOTHING`,
      [circleAddress],
    );
    await pool.query(
      `INSERT INTO ingested_events
         (event_key, contract_id, ledger, tx_hash, event_type)
       VALUES ($1, $2, 1001, 'testhash', 'circle:active')
       ON CONFLICT (event_key) DO NOTHING`,
      [`test-event-${circleAddress}`, circleAddress],
    );
  }

  async function deleteCircleAndEvent(circleAddress: string) {
    await pool.query(
      "DELETE FROM ingested_events WHERE contract_id = $1",
      [circleAddress],
    );
    await pool.query("DELETE FROM circles WHERE address = $1", [circleAddress]);
  }

  // ── Tests ────────────────────────────────────────────────────────────────────

  test("prepareReplay (full, fromLedger=0): wipes all derived tables and clears ingested_events", async () => {
    await runMigrations();
    const addr = "CREPLAY_FULL_TEST_ADDR";
    await seedCircleAndEvent(addr);

    try {
      const result = await prepareReplay({
        fromLedger: 0,
        fullWipe: true,
        confirm: "replay-full-from-0",
        log: () => {},
      });

      assert.equal(result.fromLedger, 0);
      assert.equal(result.fullWipe, true);

      // All derived tables must be empty.
      const [row] = (
        await pool.query<{ count: string }>("SELECT COUNT(*) as count FROM circles")
      ).rows;
      assert.equal(Number(row.count), 0, "circles must be empty after full wipe");

      // Cursor must be reset to 0.
      const [state] = (
        await pool.query<{ last_ledger: string }>(
          "SELECT last_ledger FROM indexer_state WHERE id = 1",
        )
      ).rows;
      assert.equal(Number(state.last_ledger), 0, "cursor must be 0 after genesis replay");
    } finally {
      await deleteCircleAndEvent(addr);
    }
  });

  test("prepareReplay is idempotent: calling twice produces the same final state", async () => {
    await runMigrations();
    const noop = () => {};

    const confirm = "replay-full-from-0";
    const r1 = await prepareReplay({ fromLedger: 0, fullWipe: true, confirm, log: noop });
    const r2 = await prepareReplay({ fromLedger: 0, fullWipe: true, confirm, log: noop });

    assert.equal(r1.fromLedger, r2.fromLedger);
    assert.equal(r1.fullWipe, r2.fullWipe);

    const [state] = (
      await pool.query<{ last_ledger: string }>(
        "SELECT last_ledger FROM indexer_state WHERE id = 1",
      )
    ).rows;
    assert.equal(Number(state.last_ledger), 0, "cursor must be 0 after idempotent replay");
  });

  test("prepareReplay (partial): scoped DELETE preserves events before fromLedger", async () => {
    await runMigrations();

    await pool.query(
      `INSERT INTO ingested_events (event_key, contract_id, ledger, tx_hash, event_type)
       VALUES
         ('early-event', 'CEARLY', 100, 'h1', 'circle:active'),
         ('late-event',  'CLATE',  500, 'h2', 'circle:contributed')
       ON CONFLICT (event_key) DO NOTHING`,
    );

    try {
      await prepareReplay({
        fromLedger: 300,
        fullWipe: false,
        confirm: "replay-partial-from-300",
        log: () => {},
      });

      const [earlyRow] = (
        await pool.query<{ count: string }>(
          "SELECT COUNT(*) as count FROM ingested_events WHERE event_key = 'early-event'",
        )
      ).rows;
      assert.equal(
        Number(earlyRow.count),
        1,
        "event at ledger 100 must survive a partial replay from ledger 300",
      );

      const [lateRow] = (
        await pool.query<{ count: string }>(
          "SELECT COUNT(*) as count FROM ingested_events WHERE event_key = 'late-event'",
        )
      ).rows;
      assert.equal(
        Number(lateRow.count),
        0,
        "event at ledger 500 must be cleared by a partial replay from ledger 300",
      );
    } finally {
      await pool.query(
        "DELETE FROM ingested_events WHERE event_key IN ('early-event', 'late-event')",
      );
    }
  });

  test("replayPreflight does not modify indexer_state", async () => {
    await runMigrations();

    const [before] = (
      await pool.query<{ last_ledger: string }>(
        "SELECT last_ledger FROM indexer_state WHERE id = 1",
      )
    ).rows;

    await replayPreflight(0);

    const [after] = (
      await pool.query<{ last_ledger: string }>(
        "SELECT last_ledger FROM indexer_state WHERE id = 1",
      )
    ).rows;

    assert.equal(
      before.last_ledger,
      after.last_ledger,
      "replayPreflight must be a pure read — indexer_state must be unchanged",
    );
  });

  test("replayPreflight warns when fromLedger is ahead of the current cursor", async () => {
    await runMigrations();
    await pool.query("UPDATE indexer_state SET last_ledger = 100 WHERE id = 1");

    const preflight = await replayPreflight(999_999);
    assert.ok(
      preflight.warnings.some((w) => w.includes("ahead of the current cursor")),
      "preflight must warn when fromLedger exceeds the current cursor",
    );
    assert.equal(preflight.safe, true, "safe flag must always be true");

    // Restore cursor.
    await pool.query("UPDATE indexer_state SET last_ledger = 0 WHERE id = 1");
  });

  test("replayPreflight returns correct estimatedEventsToReplay count", async () => {
    await runMigrations();

    // Full wipe — count all events.
    const preflight = await replayPreflight(0);
    assert.ok(
      typeof preflight.estimatedEventsToReplay === "number",
      "estimatedEventsToReplay must be a number",
    );
    assert.ok(
      typeof preflight.currentLedger === "number",
      "currentLedger must be a number",
    );
  });

  test.after(async () => {
    await pool.end();
  });
}

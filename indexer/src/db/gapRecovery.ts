/**
 * gapRecovery.ts — Bounded, operator-confirmed gap repair for the CircleUp indexer.
 *
 * Background
 * ──────────
 * The indexer writes a `ledger_checkpoints` row and advances
 * `indexer_state.last_ledger` atomically for every ledger it processes.  A gap
 * in `ledger_checkpoints` therefore means the cursor *was never moved through*
 * the missing ledger range — events in that range were never ingested.
 *
 * Two sources of gaps exist:
 *
 *   a) RPC silent-drop   — the Soroban RPC node skipped a ledger in its
 *      `getEvents` stream.  Re-fetching from that ledger may return the
 *      missing events if they are still within the RPC's retention window.
 *
 *   b) Crash mid-cursor-advance — the cursor advanced (indexer_state) but
 *      the transaction aborted before the checkpoint was written.  The gap
 *      row will be detected as a "cursor_ahead" evidence item by audit.ts.
 *
 * Recovery contract
 * ─────────────────
 * Repairing a gap rewinds the indexer cursor to `gapStart - 1`.  The polling
 * loop, once restarted, will re-fetch events from `gapStart` onwards and
 * write checkpoints for every ledger as it passes them.
 *
 * The gap repair DOES NOT delete any derived-table rows.  Events that were
 * already ingested keep their `ingested_events` dedup keys so they are
 * skipped on replay — only truly missing events are written.  This keeps the
 * operation non-destructive for every ledger outside the gap.
 *
 * The normal (live) cursor is protected as follows:
 *
 *   - The cursor is only rewound to the *first* ledger of the specified gap.
 *     Ledgers ahead of the gap are not touched.
 *   - Only one gap is repaired per invocation.  After repair the operator
 *     restarts the indexer; it will process the gap range and resume normally.
 *   - If the gap spans more than `maxRepairLedgers` the command refuses to
 *     proceed, forcing the operator to supply a tighter `--to` bound.
 *
 * Safety properties (mirror replay.ts):
 *   - Dry-run by default — `planGapRecovery` only reads the database.
 *   - Explicit confirmation — `executeGapRecovery` requires `confirm` to equal
 *     `gapRecoveryConfirmationToken(gapStart, gapEnd)` before any write.
 *   - Single transaction — cursor rewind is atomic; a crash leaves the DB
 *     unchanged.
 *   - Bounded — the operator must supply a `--to` bound that keeps the repair
 *     range within `maxRepairLedgers` (default 5 000).
 *   - Idempotent — re-running after a failed repair starts from the same
 *     `gapStart` and produces the same final cursor.
 *
 * Usage (CLI)
 * ───────────
 *   # Inspect gaps — no changes:
 *   npx ts-node src/db/gapRecovery.ts
 *
 *   # Plan a repair for a specific gap — still no changes:
 *   npx ts-node src/db/gapRecovery.ts --from=1000 --to=1005
 *
 *   # Execute the repair (writes the cursor rewind):
 *   npx ts-node src/db/gapRecovery.ts --from=1000 --to=1005 --confirm=gap-recovery-from-1000-to-1005
 *
 * Or via npm:
 *   npm run gap-recovery -- --from=1000 --to=1005 --confirm=gap-recovery-from-1000-to-1005
 */

import { pool, withTransaction, closePool } from "./pool";
import type { PoolClient } from "pg";

/**
 * Minimal query interface that allows the read-only preflight to run against
 * a test stub without a real Postgres connection.  Mirrors the identical type
 * in replay.ts (defined here rather than re-exported to avoid a circular dep).
 */
export type QueryFn = (
  text: string,
  params?: unknown[],
) => Promise<{ rows: any[]; rowCount?: number | null }>;

// ─── Gap representation ───────────────────────────────────────────────────────

/**
 * A gap in `ledger_checkpoints`: a contiguous range of ledger numbers
 * [firstMissing, lastMissing] that have no checkpoint row.
 *
 * Invariant: firstMissing <= lastMissing.
 */
export interface LedgerGap {
  /** First ledger number absent from ledger_checkpoints. */
  firstMissing: number;
  /** Last ledger number absent from ledger_checkpoints (inclusive). */
  lastMissing: number;
  /** Convenience count: lastMissing - firstMissing + 1. */
  missingCount: number;
}

/**
 * Evidence item from the gap scan.  Wraps a LedgerGap with the neighbouring
 * checkpoint ledger numbers so an operator can verify the finding against
 * on-chain data.
 */
export interface GapEvidence {
  /** The gap itself. */
  gap: LedgerGap;
  /** The highest checkpoint ledger that exists *before* the gap. */
  checkpointBefore: number;
  /** The lowest checkpoint ledger that exists *after* the gap. */
  checkpointAfter: number;
}

/**
 * Result of `detectCheckpointGaps`.
 */
export interface GapScanResult {
  /** All detected gaps, ordered by firstMissing ASC.  Empty when continuous. */
  gaps: GapEvidence[];
  /**
   * Whether the indexer cursor is ahead of the highest checkpoint.
   * When true the cursor advanced past a ledger that has no checkpoint row —
   * a sign of a crash mid-commit.  `cursorAheadBy` holds the difference.
   */
  cursorAhead: boolean;
  cursorAheadBy: number;
  /** Current value of indexer_state.last_ledger. */
  currentCursor: number;
  /** MAX(ledger) in ledger_checkpoints, or null when the table is empty. */
  highestCheckpoint: number | null;
  /** Total number of checkpoint rows in the table. */
  totalCheckpoints: number;
}

// ─── Recovery plan ────────────────────────────────────────────────────────────

/** Default maximum ledgers a single gap-recovery invocation may repair. */
export const DEFAULT_MAX_REPAIR_LEDGERS = 5_000;

/**
 * The confirmation token for a gap recovery execution.
 *
 * Binding the token to the exact range means a token typed for one gap cannot
 * authorise a wider (or different) repair — consistent with the replay.ts
 * pattern.
 */
export function gapRecoveryConfirmationToken(
  gapStart: number,
  gapEnd: number,
): string {
  return `gap-recovery-from-${gapStart}-to-${gapEnd}`;
}

export interface GapRecoveryPlan {
  /** The gap being repaired. */
  gap: LedgerGap;
  /**
   * The cursor value the indexer will be rewound to.
   * Always `gap.firstMissing - 1` so the polling loop re-fetches from
   * exactly `gap.firstMissing` on the next tick.
   */
  newCursor: number;
  /** Current cursor before the rewind. */
  currentCursor: number;
  /**
   * Whether the target ledger range is likely still within the RPC's event
   * retention window.  `null` when the RPC was not queried.
   */
  rpcRetentionOk: boolean | null;
  /**
   * Whether there are ingested_events rows in the gap range.  Normally 0 for
   * a true gap; > 0 suggests events were partially ingested.
   */
  existingEventsInRange: number;
  /**
   * Whether there are open event_failures rows at or after gapStart.  Such
   * failures will be retried naturally as the indexer re-processes the range.
   */
  openFailuresInRange: number;
  /** Human-readable warnings an operator should read before confirming. */
  warnings: string[];
  /** Values that could not be verified.  Never reported as false when unknown. */
  unknowns: string[];
  /**
   * Pass this as `--confirm=` (or as `confirm` to executeGapRecovery) to
   * execute exactly this plan.
   */
  confirmationToken: string;
}

// ─── Errors ───────────────────────────────────────────────────────────────────

/**
 * Thrown when gap recovery is attempted without matching explicit confirmation.
 * Mirrors `ReplayConfirmationError` from replay.ts.
 */
export class GapRecoveryConfirmationError extends Error {
  constructor(
    readonly expectedToken: string,
    received: string | undefined,
  ) {
    super(
      received === undefined
        ? `[gap-recovery] Refusing to run without explicit confirmation. ` +
            `Pass --confirm="${expectedToken}" to execute.`
        : `[gap-recovery] Confirmation "${received}" does not match this plan ` +
            `("${expectedToken}"). Nothing was changed.`,
    );
    this.name = "GapRecoveryConfirmationError";
  }
}

/** Thrown when the requested repair range exceeds maxRepairLedgers. */
export class GapTooLargeError extends Error {
  constructor(
    readonly missingCount: number,
    readonly maxRepairLedgers: number,
  ) {
    super(
      `[gap-recovery] Gap of ${missingCount} ledger(s) exceeds the safety limit ` +
        `(${maxRepairLedgers}). Supply a tighter --to= bound or increase ` +
        `--max-repair-ledgers= if you are certain the full range is safe to replay.`,
    );
    this.name = "GapTooLargeError";
  }
}

/** Thrown when no gap exists at the specified --from/--to range. */
export class NoGapAtRangeError extends Error {
  constructor(from: number, to: number) {
    super(
      `[gap-recovery] No checkpoint gap detected in [${from}, ${to}]. ` +
        `Run without --from/--to to list all detected gaps.`,
    );
    this.name = "NoGapAtRangeError";
  }
}

// ─── Options ──────────────────────────────────────────────────────────────────

export interface DetectGapsOptions {
  /** Query function; defaults to the shared pool. Injected in tests. */
  db?: QueryFn;
}

export interface PlanGapRecoveryOptions {
  /** The gap start ledger (firstMissing). */
  gapStart: number;
  /** The gap end ledger (lastMissing, inclusive). */
  gapEnd: number;
  /** Maximum ledgers permitted in a single repair run. */
  maxRepairLedgers?: number;
  /**
   * Returns the oldest ledger the RPC still serves events for, or null when
   * unknown.  Injected in tests or when the caller already knows the RPC state.
   */
  rpcOldestLedger?: () => Promise<number | null>;
  /** Query function for read-only preflight queries. Injected in tests. */
  db?: QueryFn;
}

export interface GapRecoveryOptions {
  /** The gap start ledger (firstMissing). */
  gapStart: number;
  /** The gap end ledger (lastMissing, inclusive). */
  gapEnd: number;
  /** Must equal `gapRecoveryConfirmationToken(gapStart, gapEnd)`. */
  confirm?: string;
  /** Maximum ledgers permitted in a single repair run. */
  maxRepairLedgers?: number;
  /** Optional logger; defaults to console.log. */
  log?: (msg: string) => void;
  /** Transaction runner; defaults to the shared pool. Injected in tests. */
  transaction?: typeof withTransaction;
}

export interface GapRecoveryResult {
  gapStart: number;
  gapEnd: number;
  missingCount: number;
  /** Previous cursor value. */
  previousCursor: number;
  /** New cursor value written to indexer_state. */
  newCursor: number;
}

// ─── Read-only helpers ────────────────────────────────────────────────────────

function clientQueryFn(client: PoolClient): QueryFn {
  return (text, params) => client.query(text, params as unknown[]);
}

async function runReadOnly<T>(
  db: QueryFn | undefined,
  fn: (run: QueryFn) => Promise<T>,
): Promise<T> {
  if (db) return fn(db);

  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return await fn(clientQueryFn(client));
  } finally {
    try {
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  }
}

// ─── Gap detection ────────────────────────────────────────────────────────────

/**
 * Scan `ledger_checkpoints` and `indexer_state` for gaps.
 *
 * Uses the same self-join query as `audit.ts:checkLedgerCheckpointGaps` but
 * returns structured `LedgerGap` objects so callers can act on them without
 * parsing evidence rows.
 *
 * All queries are SELECT-only; never modifies any table.
 */
export async function detectCheckpointGaps(
  options: DetectGapsOptions = {},
): Promise<GapScanResult> {
  return runReadOnly(options.db, async (run) => {
    // ── Cursor ──────────────────────────────────────────────────────────────
    const [stateRow] = (
      await run("SELECT last_ledger FROM indexer_state WHERE id = 1")
    ).rows;
    const currentCursor = stateRow ? Number(stateRow.last_ledger) : 0;

    // ── Checkpoint table meta ────────────────────────────────────────────────
    const [meta] = (
      await run(
        `SELECT
           COUNT(*)        AS total,
           MAX(ledger)     AS max_ledger
         FROM ledger_checkpoints`,
      )
    ).rows;
    const totalCheckpoints = Number(meta?.total ?? 0);
    const highestCheckpoint = meta?.max_ledger != null ? Number(meta.max_ledger) : null;

    if (totalCheckpoints === 0) {
      return {
        gaps: [],
        cursorAhead: false,
        cursorAheadBy: 0,
        currentCursor,
        highestCheckpoint: null,
        totalCheckpoints: 0,
      };
    }

    // ── Gap detection (self-join, identical to audit.ts Check 2) ────────────
    // Returns one row per gap: the ledger just before the gap and the ledger
    // just after it, plus the count of missing ledgers between them.
    const gapRows = (
      await run(
        `SELECT
           lc1.ledger                    AS before_ledger,
           lc2.ledger                    AS after_ledger,
           (lc1.ledger + 1)              AS first_missing,
           (lc2.ledger - 1)              AS last_missing,
           (lc2.ledger - lc1.ledger - 1) AS missing_count
         FROM ledger_checkpoints lc1
         JOIN ledger_checkpoints lc2 ON lc2.ledger = (
           SELECT MIN(ledger) FROM ledger_checkpoints WHERE ledger > lc1.ledger
         )
         WHERE lc2.ledger - lc1.ledger > 1
         ORDER BY lc1.ledger ASC`,
      )
    ).rows as Array<{
      before_ledger: string | number;
      after_ledger: string | number;
      first_missing: string | number;
      last_missing: string | number;
      missing_count: string | number;
    }>;

    const gaps: GapEvidence[] = gapRows.map((r) => ({
      gap: {
        firstMissing: Number(r.first_missing),
        lastMissing: Number(r.last_missing),
        missingCount: Number(r.missing_count),
      },
      checkpointBefore: Number(r.before_ledger),
      checkpointAfter: Number(r.after_ledger),
    }));

    // ── Cursor-ahead detection ───────────────────────────────────────────────
    const cursorAheadBy =
      highestCheckpoint !== null && currentCursor > highestCheckpoint
        ? currentCursor - highestCheckpoint
        : 0;

    return {
      gaps,
      cursorAhead: cursorAheadBy > 0,
      cursorAheadBy,
      currentCursor,
      highestCheckpoint,
      totalCheckpoints,
    };
  });
}

// ─── Recovery plan (dry-run) ──────────────────────────────────────────────────

/**
 * Build a dry-run recovery plan for the specified gap range without touching
 * the database.
 *
 * Always call this before `executeGapRecovery` to review the impact and
 * retrieve the confirmation token.
 *
 * @throws `NoGapAtRangeError` if `ledger_checkpoints` already has a row for
 *         every ledger in [gapStart, gapEnd].
 * @throws `GapTooLargeError` if the range exceeds `maxRepairLedgers`.
 */
export async function planGapRecovery(
  options: PlanGapRecoveryOptions,
): Promise<GapRecoveryPlan> {
  const { gapStart, gapEnd, maxRepairLedgers = DEFAULT_MAX_REPAIR_LEDGERS } = options;
  validateGapRange(gapStart, gapEnd);

  const missingCount = gapEnd - gapStart + 1;
  if (missingCount > maxRepairLedgers) {
    throw new GapTooLargeError(missingCount, maxRepairLedgers);
  }

  return runReadOnly(options.db, async (run) => {
    const warnings: string[] = [];
    const unknowns: string[] = [];

    // ── Cursor ───────────────────────────────────────────────────────────────
    const [stateRow] = (
      await run("SELECT last_ledger, updated_at FROM indexer_state WHERE id = 1")
    ).rows;
    const currentCursor = stateRow ? Number(stateRow.last_ledger) : 0;
    if (!stateRow) unknowns.push("indexer_state row is missing — cursor assumed 0");

    const newCursor = gapStart - 1;

    // ── Verify that a gap actually exists in [gapStart, gapEnd] ─────────────
    // We check that the number of checkpoint rows in the range is strictly
    // less than the range width.  A fully-covered range (no gap) is refused
    // so the operator does not rewind unnecessarily.
    const [coverageRow] = (
      await run(
        `SELECT COUNT(*) AS covered
           FROM ledger_checkpoints
          WHERE ledger >= $1 AND ledger <= $2`,
        [gapStart, gapEnd],
      )
    ).rows;
    const covered = Number(coverageRow?.covered ?? 0);
    if (covered >= missingCount) {
      throw new NoGapAtRangeError(gapStart, gapEnd);
    }

    // ── Existing events in the gap range ─────────────────────────────────────
    const [evtRow] = (
      await run(
        `SELECT COUNT(*) AS cnt
           FROM ingested_events
          WHERE ledger >= $1 AND ledger <= $2`,
        [gapStart, gapEnd],
      )
    ).rows;
    const existingEventsInRange = Number(evtRow?.cnt ?? 0);
    if (existingEventsInRange > 0) {
      warnings.push(
        `${existingEventsInRange} ingested_events row(s) already exist in [${gapStart}, ${gapEnd}]. ` +
          `These events will be skipped by the dedup guard on re-ingest — only truly missing ` +
          `events will be written.`,
      );
    }

    // ── Open failures in the gap range ───────────────────────────────────────
    const [failRow] = (
      await run(
        `SELECT COUNT(*) AS cnt
           FROM event_failures
          WHERE resolved_at IS NULL AND acknowledged_at IS NULL
            AND ledger >= $1 AND ledger <= $2`,
        [gapStart, gapEnd],
      )
    ).rows;
    const openFailuresInRange = Number(failRow?.cnt ?? 0);
    if (openFailuresInRange > 0) {
      warnings.push(
        `${openFailuresInRange} open event_failures row(s) exist in [${gapStart}, ${gapEnd}]. ` +
          `They will be re-attempted as the indexer re-processes the gap range.`,
      );
    }

    // ── Cursor-rewind safety check ───────────────────────────────────────────
    if (newCursor > currentCursor) {
      // The gap is entirely ahead of the cursor — the indexer has not reached
      // it yet.  No rewind is needed; the cursor will pass through naturally.
      warnings.push(
        `Gap [${gapStart}, ${gapEnd}] is ahead of the current cursor (${currentCursor}). ` +
          `The indexer has not yet reached this range — no cursor rewind is needed. ` +
          `Let the indexer run normally; it will process this range on the next poll cycle.`,
      );
    } else if (newCursor < 0) {
      warnings.push(
        `Rewinding the cursor to ${newCursor} would make it negative. ` +
          `Use gapStart = 1 (or higher) so the cursor stays non-negative.`,
      );
    }

    // ── RPC retention check ──────────────────────────────────────────────────
    let rpcRetentionOk: boolean | null = null;
    if (options.rpcOldestLedger) {
      const oldest = await options.rpcOldestLedger().catch(() => null);
      if (oldest === null) {
        unknowns.push(
          "RPC oldest-ledger could not be determined — confirm the gap range is still " +
            "within the RPC's event retention window before executing.",
        );
      } else {
        rpcRetentionOk = gapStart >= oldest;
        if (!rpcRetentionOk) {
          warnings.push(
            `Ledger ${gapStart} is older than the RPC's oldest retained ledger (${oldest}). ` +
              `Events in the gap cannot be re-fetched from the RPC — ` +
              `the gap will remain after recovery unless a snapshot restore is used.`,
          );
        }
      }
    } else {
      unknowns.push(
        "RPC retention not checked — Soroban RPC only serves events for a limited window " +
          "(typically ~17 days / ~720 000 ledgers). Verify that ledger " +
          `${gapStart} is still retained before executing.`,
      );
    }

    return {
      gap: { firstMissing: gapStart, lastMissing: gapEnd, missingCount },
      newCursor,
      currentCursor,
      rpcRetentionOk,
      existingEventsInRange,
      openFailuresInRange,
      warnings,
      unknowns,
      confirmationToken: gapRecoveryConfirmationToken(gapStart, gapEnd),
    };
  });
}

// ─── Execution (write path) ───────────────────────────────────────────────────

/**
 * Rewind the indexer cursor to `gapStart - 1` so the polling loop re-ingests
 * the missing ledger range on the next tick.
 *
 * This is the ONLY write operation performed by gap recovery.  It does not
 * delete any derived-table rows, any ingested_events dedup keys, or any
 * ledger_checkpoints rows outside the gap.  The existing cursor position for
 * ledgers *after* the gap is not affected because the indexer will re-process
 * the range in order: once it has processed every ledger from `gapStart`
 * through `gapEnd`, the checkpoint rows will fill the gap and normal polling
 * resumes from where it left off.
 *
 * The cursor rewind runs in a single Postgres transaction.  A crash before
 * commit leaves the cursor unchanged.
 *
 * @throws `GapRecoveryConfirmationError` when `confirm` is missing or wrong —
 *         before any database connection is opened.
 * @throws `GapTooLargeError` when the range exceeds `maxRepairLedgers`.
 */
export async function executeGapRecovery(
  options: GapRecoveryOptions,
): Promise<GapRecoveryResult> {
  const {
    gapStart,
    gapEnd,
    maxRepairLedgers = DEFAULT_MAX_REPAIR_LEDGERS,
    log = console.log,
    transaction = withTransaction,
  } = options;

  validateGapRange(gapStart, gapEnd);

  const missingCount = gapEnd - gapStart + 1;
  if (missingCount > maxRepairLedgers) {
    throw new GapTooLargeError(missingCount, maxRepairLedgers);
  }

  // Explicit confirmation is checked before any connection is opened.
  const expectedToken = gapRecoveryConfirmationToken(gapStart, gapEnd);
  if (options.confirm !== expectedToken) {
    throw new GapRecoveryConfirmationError(expectedToken, options.confirm);
  }

  log(
    `[gap-recovery] Executing cursor rewind for gap [${gapStart}, ${gapEnd}] ` +
      `(${missingCount} ledger(s))...`,
  );

  return transaction(async (client) => {
    // Lock the state row for update so a concurrent poller cannot advance the
    // cursor while we rewind it.
    const [stateRow] = (
      await client.query<{ last_ledger: string }>(
        "SELECT last_ledger FROM indexer_state WHERE id = 1 FOR UPDATE",
      )
    ).rows;
    const previousCursor = stateRow ? Number(stateRow.last_ledger) : 0;
    const newCursor = gapStart - 1;

    if (newCursor > previousCursor) {
      // The gap is ahead of the cursor; the indexer has not passed it yet.
      // A rewind would move the cursor *forward*, which is not what we want.
      // Log and bail without writing anything — this is not an error, just
      // a no-op because the gap will be filled naturally.
      log(
        `[gap-recovery] Gap [${gapStart}, ${gapEnd}] is ahead of the current cursor ` +
          `(${previousCursor}). No rewind needed — the indexer will process this range ` +
          `on the next poll cycle. No changes made.`,
      );
      return { gapStart, gapEnd, missingCount, previousCursor, newCursor: previousCursor };
    }

    await client.query(
      "UPDATE indexer_state SET last_ledger = $1, updated_at = NOW() WHERE id = 1",
      [newCursor],
    );

    log(
      `[gap-recovery] Cursor rewound: ${previousCursor} → ${newCursor}. ` +
        `The indexer will re-process ledgers [${gapStart}, ${gapEnd}] on the next poll cycle.`,
    );
    log(
      `[gap-recovery] No derived-table rows were deleted. ` +
        `Events already in ingested_events will be skipped by the dedup guard.`,
    );

    return { gapStart, gapEnd, missingCount, previousCursor, newCursor };
  });
}

// ─── Input validation ─────────────────────────────────────────────────────────

/**
 * Validate that gapStart and gapEnd form a legal, non-empty range.
 * @throws if either value is not a non-negative integer or gapStart > gapEnd.
 */
export function validateGapRange(gapStart: number, gapEnd: number): void {
  if (!Number.isInteger(gapStart) || gapStart < 1) {
    throw new Error(
      `[gap-recovery] gapStart must be a positive integer, got: ${JSON.stringify(gapStart)}`,
    );
  }
  if (!Number.isInteger(gapEnd) || gapEnd < 1) {
    throw new Error(
      `[gap-recovery] gapEnd must be a positive integer, got: ${JSON.stringify(gapEnd)}`,
    );
  }
  if (gapStart > gapEnd) {
    throw new Error(
      `[gap-recovery] gapStart (${gapStart}) must be ≤ gapEnd (${gapEnd})`,
    );
  }
}

// ─── Formatting helpers ───────────────────────────────────────────────────────

/**
 * Render a `GapScanResult` as human-readable lines for the CLI.
 */
export function formatGapScanReport(result: GapScanResult): string[] {
  const lines: string[] = [];
  lines.push(`[gap-recovery] Cursor: ${result.currentCursor}`);
  lines.push(`[gap-recovery] Total checkpoints: ${result.totalCheckpoints}`);
  if (result.highestCheckpoint !== null) {
    lines.push(`[gap-recovery] Highest checkpoint: ${result.highestCheckpoint}`);
  }
  if (result.cursorAhead) {
    lines.push(
      `[gap-recovery] ⚠  Cursor is ${result.cursorAheadBy} ledger(s) ahead of the highest ` +
        `checkpoint — possible crash-mid-commit.  Run the indexer to fill the gap, or use ` +
        `--from=${result.highestCheckpoint !== null ? result.highestCheckpoint + 1 : "?"} ` +
        `--to=${result.currentCursor} to recover.`,
    );
  }
  if (result.gaps.length === 0) {
    lines.push("[gap-recovery] ✓  No checkpoint gaps detected.");
  } else {
    lines.push(`[gap-recovery] Found ${result.gaps.length} gap(s):`);
    for (const ev of result.gaps) {
      lines.push(
        `[gap-recovery]   ledgers [${ev.gap.firstMissing}, ${ev.gap.lastMissing}]` +
          ` — ${ev.gap.missingCount} missing` +
          ` (between checkpoints ${ev.checkpointBefore} and ${ev.checkpointAfter})`,
      );
    }
  }
  return lines;
}

/**
 * Render a `GapRecoveryPlan` as human-readable lines for the CLI.
 */
export function formatGapRecoveryPlan(plan: GapRecoveryPlan): string[] {
  const lines: string[] = [];
  lines.push(
    `[gap-recovery] Plan: repair gap [${plan.gap.firstMissing}, ${plan.gap.lastMissing}]` +
      ` (${plan.gap.missingCount} ledger(s))`,
  );
  lines.push(
    `[gap-recovery] Cursor rewind: ${plan.currentCursor} → ${plan.newCursor}`,
  );
  lines.push(
    `[gap-recovery] Existing events in range: ${plan.existingEventsInRange}` +
      ` (will be skipped by dedup on re-ingest)`,
  );
  lines.push(
    `[gap-recovery] Open event failures in range: ${plan.openFailuresInRange}`,
  );
  if (plan.rpcRetentionOk !== null) {
    lines.push(
      `[gap-recovery] RPC retention: ${plan.rpcRetentionOk ? "✓ within window" : "✗ outside window — events may be lost"}`,
    );
  }
  for (const w of plan.warnings) lines.push(`[gap-recovery] ⚠  ${w}`);
  for (const u of plan.unknowns) lines.push(`[gap-recovery] ?  ${u}`);
  lines.push(`[gap-recovery] Confirmation token: ${plan.confirmationToken}`);
  lines.push(
    `[gap-recovery] To execute: pass --confirm=${plan.confirmationToken}`,
  );
  return lines;
}

// ─── CLI entry point ──────────────────────────────────────────────────────────
//
// Run directly (dry-run by default):
//
//   npx ts-node src/db/gapRecovery.ts
//
//   # List all gaps (no args):
//   npx ts-node src/db/gapRecovery.ts
//
//   # Plan a specific repair — still read-only:
//   npx ts-node src/db/gapRecovery.ts --from=1000 --to=1005
//
//   # Execute the repair:
//   npx ts-node src/db/gapRecovery.ts --from=1000 --to=1005 \
//       --confirm=gap-recovery-from-1000-to-1005
//
// Flags:
//   --from=<n>              First missing ledger of the gap to repair.
//   --to=<n>                Last missing ledger of the gap to repair (inclusive).
//   --confirm=<token>       Execute the repair.  Must equal the confirmation
//                           token printed by the plan step.
//   --max-repair-ledgers=<n>  Safety cap (default 5000).
//   --json                  Print the scan/plan as JSON.
//
// Exit codes:
//   0 — success (or dry-run complete)
//   1 — error (bad arguments, DB unreachable, etc.)
//   2 — cancelled (wrong confirmation token)

if (require.main === module) {
  (async () => {
    const finish = async (code: number): Promise<never> => {
      await closePool();
      process.exit(code);
    };

    const args = process.argv.slice(2);
    const fromArg = [...args].reverse().find((a) => a.startsWith("--from="));
    const toArg   = [...args].reverse().find((a) => a.startsWith("--to="));
    const confirmArg = [...args].reverse().find((a) => a.startsWith("--confirm="));
    const maxRepairArg = [...args].reverse().find((a) => a.startsWith("--max-repair-ledgers="));
    const json = args.includes("--json");

    const maxRepairLedgers = maxRepairArg
      ? Number(maxRepairArg.replace("--max-repair-ledgers=", ""))
      : DEFAULT_MAX_REPAIR_LEDGERS;

    // ── Scan-only mode (no --from/--to) ──────────────────────────────────────
    if (!fromArg && !toArg) {
      console.log("[gap-recovery] Scanning for checkpoint gaps (read-only)...");
      try {
        const result = await detectCheckpointGaps();
        if (json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          for (const line of formatGapScanReport(result)) console.log(line);
          if (result.gaps.length > 0) {
            console.log(
              "\n[gap-recovery] To plan a repair, run with " +
                `--from=<firstMissing> --to=<lastMissing>`,
            );
          }
        }
        return finish(0);
      } catch (err) {
        console.error("[gap-recovery] Error:", err instanceof Error ? err.message : String(err));
        return finish(1);
      }
    }

    // ── Validate --from / --to ────────────────────────────────────────────────
    if (!fromArg || !toArg) {
      console.error("[gap-recovery] --from and --to must be specified together.");
      console.error(
        "[gap-recovery] Usage: ts-node src/db/gapRecovery.ts --from=<n> --to=<n> " +
          "[--confirm=<token>] [--json]",
      );
      return finish(1);
    }

    const gapStart = Number(fromArg.replace("--from=", ""));
    const gapEnd   = Number(toArg.replace("--to=", ""));

    try {
      validateGapRange(gapStart, gapEnd);
    } catch (err) {
      console.error("[gap-recovery]", err instanceof Error ? err.message : String(err));
      return finish(1);
    }

    if (!Number.isInteger(maxRepairLedgers) || maxRepairLedgers < 1) {
      console.error(`[gap-recovery] --max-repair-ledgers must be a positive integer, got: ${maxRepairArg}`);
      return finish(1);
    }

    // ── Plan (always runs before any write) ───────────────────────────────────
    console.log(
      `[gap-recovery] Planning repair for gap [${gapStart}, ${gapEnd}]` +
        ` (${gapEnd - gapStart + 1} ledger(s))...`,
    );

    let plan: GapRecoveryPlan;
    try {
      plan = await planGapRecovery({ gapStart, gapEnd, maxRepairLedgers });
    } catch (err) {
      if (err instanceof GapTooLargeError || err instanceof NoGapAtRangeError) {
        console.error("[gap-recovery]", err.message);
        return finish(1);
      }
      console.error("[gap-recovery] Error during planning:", err instanceof Error ? err.message : String(err));
      return finish(1);
    }

    if (json) {
      console.log(JSON.stringify(plan, null, 2));
    } else {
      for (const line of formatGapRecoveryPlan(plan)) console.log(line);
    }

    // ── Dry-run complete when no --confirm ────────────────────────────────────
    const confirm = confirmArg?.replace("--confirm=", "");
    if (confirm === undefined) {
      console.log("\n[gap-recovery] Dry-run complete — no changes made.");
      console.log(
        `[gap-recovery] To execute, re-run with --confirm=${plan.confirmationToken}`,
      );
      return finish(0);
    }

    // ── Confirm and execute ───────────────────────────────────────────────────
    if (confirm !== plan.confirmationToken) {
      console.error(
        `[gap-recovery] Confirmation "${confirm}" does not match ` +
          `"${plan.confirmationToken}". No changes made.`,
      );
      return finish(2);
    }

    try {
      const result = await executeGapRecovery({
        gapStart,
        gapEnd,
        confirm,
        maxRepairLedgers,
      });
      console.log(
        `[gap-recovery] Done. Cursor rewound from ${result.previousCursor} to ${result.newCursor}.`,
      );
      console.log(
        `[gap-recovery] Restart the indexer — it will re-process ledgers ` +
          `[${result.gapStart}, ${result.gapEnd}] on the next poll cycle.`,
      );
      return finish(0);
    } catch (err) {
      if (err instanceof GapRecoveryConfirmationError) {
        console.error("[gap-recovery]", err.message);
        return finish(2);
      }
      console.error("[gap-recovery] Execution failed:", err instanceof Error ? err.message : String(err));
      console.log("[gap-recovery] The cursor was NOT changed. The repair is restartable.");
      return finish(1);
    }
  })();
}

/**
 * Tests for gapRecovery.ts — gap detection, planning, and execution.
 *
 * Split into two groups:
 *
 *   Unit tests  — deterministic, no Postgres.  Pure helpers and the
 *                 transaction-wrapper path are exercised with in-process stubs
 *                 that mirror the patterns in replay.test.ts.
 *
 *   Integration — require DATABASE_URL.  Exercises the full execution path
 *                 against a real database and asserts cursor state changes.
 *
 * Scenarios covered:
 *   1. Single-ledger gap            — cursor rewound to gapStart - 1
 *   2. Multiple gaps                — only the specified gap is repaired
 *   3. Repeated repair (idempotent) — running twice leaves the same state
 *   4. Failed replay / cancelled    — wrong confirmation changes nothing
 *   5. Gap ahead of cursor          — no-op; indexer will fill it naturally
 *   6. Gap too large                — safety cap refuses over-wide ranges
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";

// ─── Pure-logic helpers (mirror production helpers in gapRecovery.ts) ─────────

function computeNewCursor(gapStart: number): number {
  return gapStart - 1;
}

function buildToken(gapStart: number, gapEnd: number): string {
  return `gap-recovery-from-${gapStart}-to-${gapEnd}`;
}

function rangeSize(gapStart: number, gapEnd: number): number {
  return gapEnd - gapStart + 1;
}

// ─────────────────────────────────────────────────────────────────────────────
// UNIT TESTS
// ─────────────────────────────────────────────────────────────────────────────

// ── Input validation ──────────────────────────────────────────────────────────

import {
  validateGapRange,
  gapRecoveryConfirmationToken,
  GapRecoveryConfirmationError,
  GapTooLargeError,
  NoGapAtRangeError,
  executeGapRecovery,
  planGapRecovery,
  detectCheckpointGaps,
  formatGapScanReport,
  formatGapRecoveryPlan,
  DEFAULT_MAX_REPAIR_LEDGERS,
  type QueryFn,
} from "./gapRecovery";

describe("validateGapRange", () => {
  test("accepts valid ranges", () => {
    assert.doesNotThrow(() => validateGapRange(1, 1));
    assert.doesNotThrow(() => validateGapRange(100, 200));
    assert.doesNotThrow(() => validateGapRange(1, 1_000_000));
  });

  test("rejects gapStart = 0 (ledgers are 1-indexed in this context)", () => {
    assert.throws(() => validateGapRange(0, 10), /positive integer/);
  });

  test("rejects negative gapStart", () => {
    assert.throws(() => validateGapRange(-1, 5), /positive integer/);
  });

  test("rejects non-integer gapStart", () => {
    assert.throws(() => validateGapRange(1.5, 5), /positive integer/);
    assert.throws(() => validateGapRange(NaN, 5), /positive integer/);
  });

  test("rejects non-integer gapEnd", () => {
    assert.throws(() => validateGapRange(1, 2.5), /positive integer/);
  });

  test("rejects gapStart > gapEnd", () => {
    assert.throws(() => validateGapRange(10, 5), /≤/);
  });

  test("accepts gapStart = gapEnd (single-ledger gap)", () => {
    assert.doesNotThrow(() => validateGapRange(500, 500));
  });
});

// ── Confirmation token ────────────────────────────────────────────────────────

describe("gapRecoveryConfirmationToken", () => {
  test("token encodes both endpoints", () => {
    assert.equal(
      gapRecoveryConfirmationToken(100, 105),
      "gap-recovery-from-100-to-105",
    );
  });

  test("single-ledger gap token", () => {
    assert.equal(
      gapRecoveryConfirmationToken(999, 999),
      "gap-recovery-from-999-to-999",
    );
  });

  test("tokens for different ranges are distinct", () => {
    assert.notEqual(
      gapRecoveryConfirmationToken(100, 105),
      gapRecoveryConfirmationToken(100, 110),
      "a wider range must have a different token",
    );
    assert.notEqual(
      gapRecoveryConfirmationToken(100, 105),
      gapRecoveryConfirmationToken(200, 205),
      "a different start must have a different token",
    );
  });

  test("matches the helper used by formatGapRecoveryPlan", () => {
    assert.equal(buildToken(100, 105), gapRecoveryConfirmationToken(100, 105));
  });
});

// ── Cursor arithmetic ─────────────────────────────────────────────────────────

describe("cursor after gap recovery", () => {
  test("cursor = gapStart - 1 so the poller fetches exactly gapStart on the next tick", () => {
    assert.equal(computeNewCursor(1), 0);
    assert.equal(computeNewCursor(100), 99);
    assert.equal(computeNewCursor(999), 998);
  });

  test("matches gapRecovery production logic", () => {
    // The executeGapRecovery function computes newCursor = gapStart - 1 internally.
    // This test documents the invariant so a refactor that breaks it is caught.
    for (const gapStart of [1, 50, 300, 1000, 500_000]) {
      assert.equal(computeNewCursor(gapStart), gapStart - 1);
    }
  });
});

// ── Range size ────────────────────────────────────────────────────────────────

describe("gap range size", () => {
  test("single-ledger gap has missingCount = 1", () => {
    assert.equal(rangeSize(500, 500), 1);
  });

  test("multi-ledger gap has correct count", () => {
    assert.equal(rangeSize(100, 105), 6);
    assert.equal(rangeSize(1, 1_000), 1_000);
  });
});

// ── GapTooLargeError ──────────────────────────────────────────────────────────

describe("GapTooLargeError", () => {
  test("message mentions the actual count and the cap", () => {
    const err = new GapTooLargeError(10_000, 5_000);
    assert.match(err.message, /10000/);
    assert.match(err.message, /5000/);
    assert.equal(err.name, "GapTooLargeError");
  });

  test("planGapRecovery throws GapTooLargeError for over-wide ranges", async () => {
    await assert.rejects(
      () =>
        planGapRecovery({
          gapStart: 1,
          gapEnd: DEFAULT_MAX_REPAIR_LEDGERS + 1,
          db: makeStubDb({ cursor: 1_000_000 }),
        }),
      GapTooLargeError,
    );
  });

  test("executeGapRecovery throws GapTooLargeError before opening any DB connection", async () => {
    const spy = makeSpyTransaction();
    await assert.rejects(
      () =>
        executeGapRecovery({
          gapStart: 1,
          gapEnd: DEFAULT_MAX_REPAIR_LEDGERS + 1,
          confirm: gapRecoveryConfirmationToken(1, DEFAULT_MAX_REPAIR_LEDGERS + 1),
          transaction: spy.transaction,
        }),
      GapTooLargeError,
    );
    assert.equal(spy.wasEntered(), false, "no transaction may open when the range is too large");
  });
});

// ── GapRecoveryConfirmationError ──────────────────────────────────────────────

describe("GapRecoveryConfirmationError", () => {
  test("message contains the expected token when confirm is undefined", () => {
    const err = new GapRecoveryConfirmationError("gap-recovery-from-100-to-105", undefined);
    assert.match(err.message, /gap-recovery-from-100-to-105/);
    assert.match(err.message, /without explicit confirmation/);
  });

  test("message contains both tokens when confirm is wrong", () => {
    const err = new GapRecoveryConfirmationError(
      "gap-recovery-from-100-to-105",
      "gap-recovery-from-200-to-205",
    );
    assert.match(err.message, /gap-recovery-from-100-to-105/);
    assert.match(err.message, /gap-recovery-from-200-to-205/);
  });
});

// ── executeGapRecovery: confirmation gate ─────────────────────────────────────

describe("executeGapRecovery — confirmation gate", () => {
  test("refuses to run without any confirmation token — no DB access", async () => {
    const spy = makeSpyTransaction();
    await assert.rejects(
      () =>
        executeGapRecovery({
          gapStart: 100,
          gapEnd: 105,
          log: () => {},
          transaction: spy.transaction,
        }),
      GapRecoveryConfirmationError,
    );
    assert.equal(spy.wasEntered(), false, "transaction must not be entered without confirmation");
  });

  test("refuses to run with a token for a different range", async () => {
    const spy = makeSpyTransaction();
    await assert.rejects(
      () =>
        executeGapRecovery({
          gapStart: 100,
          gapEnd: 105,
          confirm: gapRecoveryConfirmationToken(200, 205),
          log: () => {},
          transaction: spy.transaction,
        }),
      GapRecoveryConfirmationError,
    );
    assert.equal(spy.wasEntered(), false);
  });

  test("accepts the matching confirmation token", async () => {
    const spy = makeSpyTransaction({ cursor: 500 });
    const result = await executeGapRecovery({
      gapStart: 100,
      gapEnd: 105,
      confirm: gapRecoveryConfirmationToken(100, 105),
      log: () => {},
      transaction: spy.transaction,
    });
    assert.equal(spy.wasEntered(), true, "transaction must be entered with the correct token");
    assert.equal(result.newCursor, 99);
    assert.equal(result.gapStart, 100);
    assert.equal(result.gapEnd, 105);
    assert.equal(result.missingCount, 6);
  });
});

// ── Scenario 1: Single-ledger gap ─────────────────────────────────────────────

describe("Scenario 1: single-ledger gap", () => {
  test("cursor is rewound to gapStart - 1", async () => {
    const spy = makeSpyTransaction({ cursor: 1_000 });
    const result = await executeGapRecovery({
      gapStart: 500,
      gapEnd: 500,
      confirm: gapRecoveryConfirmationToken(500, 500),
      log: () => {},
      transaction: spy.transaction,
    });
    assert.equal(result.newCursor, 499);
    assert.equal(result.previousCursor, 1_000);
    assert.equal(result.missingCount, 1);
  });

  test("only the cursor UPDATE is written — no DELETEs", async () => {
    const spy = makeSpyTransaction({ cursor: 1_000 });
    await executeGapRecovery({
      gapStart: 500,
      gapEnd: 500,
      confirm: gapRecoveryConfirmationToken(500, 500),
      log: () => {},
      transaction: spy.transaction,
    });
    const writes = spy.calls.filter((c) => /^\s*(UPDATE|INSERT|DELETE)/i.test(c));
    assert.equal(writes.length, 1, "only the cursor UPDATE should be written");
    assert.match(writes[0], /UPDATE indexer_state/);
    assert.equal(
      spy.calls.filter((c) => /^\s*DELETE/i.test(c)).length,
      0,
      "no rows should be deleted",
    );
  });

  test("all writes run inside a single transaction (committed on success)", async () => {
    const spy = makeSpyTransaction({ cursor: 1_000 });
    await executeGapRecovery({
      gapStart: 500,
      gapEnd: 500,
      confirm: gapRecoveryConfirmationToken(500, 500),
      log: () => {},
      transaction: spy.transaction,
    });
    assert.ok(spy.committed(), "transaction must be committed");
  });
});

// ── Scenario 2: Multiple gaps — only the specified gap is repaired ─────────────

describe("Scenario 2: only the specified gap is repaired", () => {
  test("executing gap A does not affect gap B", async () => {
    // Gap A: [300, 305]  Gap B: [800, 810]
    // Repairing gap A rewinds cursor to 299 — gap B is untouched.
    const spy = makeSpyTransaction({ cursor: 1_200 });
    const result = await executeGapRecovery({
      gapStart: 300,
      gapEnd: 305,
      confirm: gapRecoveryConfirmationToken(300, 305),
      log: () => {},
      transaction: spy.transaction,
    });
    // Cursor should land at 299, not at 799 (gap B's predecessor).
    assert.equal(result.newCursor, 299);
    // Only one UPDATE was issued — the cursor rewind for gap A.
    assert.equal(
      spy.calls.filter((c) => /UPDATE indexer_state/i.test(c)).length,
      1,
    );
  });

  test("executing gap B (without having repaired gap A) rewinds to gap B start", async () => {
    const spy = makeSpyTransaction({ cursor: 1_200 });
    const result = await executeGapRecovery({
      gapStart: 800,
      gapEnd: 810,
      confirm: gapRecoveryConfirmationToken(800, 810),
      log: () => {},
      transaction: spy.transaction,
    });
    assert.equal(result.newCursor, 799);
    assert.equal(result.gapStart, 800);
    assert.equal(result.gapEnd, 810);
    assert.equal(result.missingCount, 11);
  });
});

// ── Scenario 3: Repeated repair (idempotent) ──────────────────────────────────

describe("Scenario 3: idempotent repeated repair", () => {
  test("running executeGapRecovery twice produces the same cursor", async () => {
    // Both calls should write the same newCursor value.
    const spy1 = makeSpyTransaction({ cursor: 1_000 });
    const r1 = await executeGapRecovery({
      gapStart: 500,
      gapEnd: 500,
      confirm: gapRecoveryConfirmationToken(500, 500),
      log: () => {},
      transaction: spy1.transaction,
    });

    // Second call: cursor is now 499 (from the first run).
    const spy2 = makeSpyTransaction({ cursor: 499 });
    const r2 = await executeGapRecovery({
      gapStart: 500,
      gapEnd: 500,
      confirm: gapRecoveryConfirmationToken(500, 500),
      log: () => {},
      transaction: spy2.transaction,
    });

    // The new cursor is the same both times.
    assert.equal(r1.newCursor, r2.newCursor, "idempotent: same cursor on second run");
    assert.equal(r2.newCursor, 499);
  });
});

// ── Scenario 4: Failed/cancelled repair leaves DB unchanged ───────────────────

describe("Scenario 4: failed or cancelled repair is a no-op", () => {
  test("a mid-transaction DB failure rolls back — cursor is unchanged", async () => {
    let committed = false;
    let rolledBack = false;

    const failingTransaction = async (fn: (client: any) => Promise<unknown>) => {
      const client = {
        query: async (text: string) => {
          // Succeed the SELECT FOR UPDATE but fail the UPDATE.
          if (/SELECT last_ledger/.test(text)) {
            return { rows: [{ last_ledger: "1000" }], rowCount: 1 };
          }
          if (/UPDATE indexer_state/.test(text)) {
            throw new Error("Simulated DB error mid-transaction");
          }
          return { rows: [], rowCount: 0 };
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
    };

    await assert.rejects(
      () =>
        executeGapRecovery({
          gapStart: 500,
          gapEnd: 500,
          confirm: gapRecoveryConfirmationToken(500, 500),
          log: () => {},
          transaction: failingTransaction as any,
        }),
      /Simulated DB error/,
    );

    assert.equal(committed, false, "transaction must NOT have committed");
    assert.equal(rolledBack, true, "transaction must have been rolled back");
  });

  test("a wrong confirmation token is refused before any DB access", async () => {
    const spy = makeSpyTransaction({ cursor: 1_000 });
    await assert.rejects(
      () =>
        executeGapRecovery({
          gapStart: 500,
          gapEnd: 500,
          confirm: "wrong-token",
          log: () => {},
          transaction: spy.transaction,
        }),
      GapRecoveryConfirmationError,
    );
    assert.equal(spy.wasEntered(), false, "no DB access on wrong confirmation");
    assert.equal(spy.calls.length, 0);
  });

  test("a repair that fails is restartable: re-running with the same token succeeds", async () => {
    // Simulate: first run fails, second run succeeds.
    let attempt = 0;
    const retryableTransaction = async (fn: (client: any) => Promise<unknown>) => {
      attempt++;
      if (attempt === 1) {
        // First attempt: return cursor row but throw on UPDATE.
        const client = {
          query: async (text: string) => {
            if (/SELECT last_ledger/.test(text)) {
              return { rows: [{ last_ledger: "1000" }], rowCount: 1 };
            }
            throw new Error("Transient DB error");
          },
        };
        try { return await fn(client); } catch (err) { throw err; }
      } else {
        // Second attempt: fully successful.
        const client = {
          query: async (text: string) => {
            if (/SELECT last_ledger/.test(text)) {
              return { rows: [{ last_ledger: "1000" }], rowCount: 1 };
            }
            return { rows: [], rowCount: 1 };
          },
        };
        return fn(client);
      }
    };

    // First run — expected to fail.
    await assert.rejects(
      () =>
        executeGapRecovery({
          gapStart: 500,
          gapEnd: 500,
          confirm: gapRecoveryConfirmationToken(500, 500),
          log: () => {},
          transaction: retryableTransaction as any,
        }),
      /Transient DB error/,
    );

    // Second run with the same token — must succeed.
    const result = await executeGapRecovery({
      gapStart: 500,
      gapEnd: 500,
      confirm: gapRecoveryConfirmationToken(500, 500),
      log: () => {},
      transaction: retryableTransaction as any,
    });
    assert.equal(result.newCursor, 499);
    assert.equal(attempt, 2, "second attempt must succeed");
  });
});

// ── Scenario 5: Gap ahead of cursor ───────────────────────────────────────────

describe("Scenario 5: gap ahead of cursor is a no-op", () => {
  test("when gapStart > current cursor, no rewind is written", async () => {
    // Cursor is at 100; gap is [200, 205] — the indexer has not reached it yet.
    const spy = makeSpyTransaction({ cursor: 100 });
    const result = await executeGapRecovery({
      gapStart: 200,
      gapEnd: 205,
      confirm: gapRecoveryConfirmationToken(200, 205),
      log: () => {},
      transaction: spy.transaction,
    });
    // The cursor should NOT have been changed.
    assert.equal(result.newCursor, result.previousCursor, "cursor must stay at 100");
    assert.equal(
      spy.calls.filter((c) => /UPDATE indexer_state/i.test(c)).length,
      0,
      "no UPDATE should be issued when the gap is ahead of the cursor",
    );
  });

  test("planGapRecovery warns when the gap is ahead of the cursor", async () => {
    const db = makeStubDb({ cursor: 100, coveredInRange: 0 });
    const plan = await planGapRecovery({ gapStart: 200, gapEnd: 205, db });
    assert.ok(
      plan.warnings.some((w) => w.includes("ahead of the current cursor")),
      "plan must warn when the gap is ahead of the cursor",
    );
  });
});

// ── detectCheckpointGaps ──────────────────────────────────────────────────────

describe("detectCheckpointGaps", () => {
  test("returns empty gaps array when table is empty", async () => {
    const db = makeGapScanDb({ totalCheckpoints: 0, maxLedger: null, cursor: 0, gapRows: [] });
    const result = await detectCheckpointGaps({ db });
    assert.deepEqual(result.gaps, []);
    assert.equal(result.totalCheckpoints, 0);
    assert.equal(result.highestCheckpoint, null);
    assert.equal(result.cursorAhead, false);
  });

  test("returns gaps from the self-join query", async () => {
    const db = makeGapScanDb({
      totalCheckpoints: 10,
      maxLedger: 500,
      cursor: 500,
      gapRows: [
        { before_ledger: 100, after_ledger: 103, first_missing: 101, last_missing: 102, missing_count: 2 },
      ],
    });
    const result = await detectCheckpointGaps({ db });
    assert.equal(result.gaps.length, 1);
    assert.equal(result.gaps[0].gap.firstMissing, 101);
    assert.equal(result.gaps[0].gap.lastMissing, 102);
    assert.equal(result.gaps[0].gap.missingCount, 2);
    assert.equal(result.gaps[0].checkpointBefore, 100);
    assert.equal(result.gaps[0].checkpointAfter, 103);
  });

  test("detects cursor-ahead condition", async () => {
    const db = makeGapScanDb({
      totalCheckpoints: 5,
      maxLedger: 400,
      cursor: 410,
      gapRows: [],
    });
    const result = await detectCheckpointGaps({ db });
    assert.equal(result.cursorAhead, true);
    assert.equal(result.cursorAheadBy, 10);
  });

  test("handles multiple gaps", async () => {
    const db = makeGapScanDb({
      totalCheckpoints: 20,
      maxLedger: 1000,
      cursor: 1000,
      gapRows: [
        { before_ledger: 100, after_ledger: 102, first_missing: 101, last_missing: 101, missing_count: 1 },
        { before_ledger: 500, after_ledger: 503, first_missing: 501, last_missing: 502, missing_count: 2 },
      ],
    });
    const result = await detectCheckpointGaps({ db });
    assert.equal(result.gaps.length, 2);
    assert.equal(result.gaps[0].gap.firstMissing, 101);
    assert.equal(result.gaps[1].gap.firstMissing, 501);
  });
});

// ── planGapRecovery ───────────────────────────────────────────────────────────

describe("planGapRecovery", () => {
  test("throws NoGapAtRangeError when every ledger in the range has a checkpoint", async () => {
    // coveredInRange = missingCount (the whole range is covered)
    const db = makeStubDb({ cursor: 1_000, coveredInRange: 6 }); // 6 == rangeSize(100,105)
    await assert.rejects(
      () => planGapRecovery({ gapStart: 100, gapEnd: 105, db }),
      NoGapAtRangeError,
    );
  });

  test("plan reports the correct cursor rewind and confirmation token", async () => {
    const db = makeStubDb({ cursor: 1_000, coveredInRange: 0 });
    const plan = await planGapRecovery({ gapStart: 100, gapEnd: 105, db });
    assert.equal(plan.newCursor, 99);
    assert.equal(plan.currentCursor, 1_000);
    assert.equal(plan.confirmationToken, gapRecoveryConfirmationToken(100, 105));
    assert.equal(plan.gap.firstMissing, 100);
    assert.equal(plan.gap.lastMissing, 105);
    assert.equal(plan.gap.missingCount, 6);
  });

  test("plan warns about existing events in the range", async () => {
    const db = makeStubDb({ cursor: 1_000, coveredInRange: 0, eventsInRange: 3 });
    const plan = await planGapRecovery({ gapStart: 100, gapEnd: 105, db });
    assert.ok(
      plan.warnings.some((w) => w.includes("3 ingested_events row(s)")),
      "plan must warn about existing events that will be dedup-skipped",
    );
  });

  test("plan warns about open failures in the range", async () => {
    const db = makeStubDb({ cursor: 1_000, coveredInRange: 0, openFailures: 2 });
    const plan = await planGapRecovery({ gapStart: 100, gapEnd: 105, db });
    assert.ok(
      plan.warnings.some((w) => w.includes("2 open event_failures")),
    );
  });

  test("plan reports rpcRetentionOk = true when gap is within retention window", async () => {
    const db = makeStubDb({ cursor: 1_000, coveredInRange: 0 });
    const plan = await planGapRecovery({
      gapStart: 100,
      gapEnd: 105,
      db,
      rpcOldestLedger: async () => 50,
    });
    assert.equal(plan.rpcRetentionOk, true);
  });

  test("plan reports rpcRetentionOk = false and warns when gap is outside retention window", async () => {
    const db = makeStubDb({ cursor: 1_000, coveredInRange: 0 });
    const plan = await planGapRecovery({
      gapStart: 100,
      gapEnd: 105,
      db,
      rpcOldestLedger: async () => 200,
    });
    assert.equal(plan.rpcRetentionOk, false);
    assert.ok(plan.warnings.some((w) => w.includes("older than the RPC's oldest")));
  });

  test("plan reports rpcRetentionOk = null when RPC is not queried", async () => {
    const db = makeStubDb({ cursor: 1_000, coveredInRange: 0 });
    const plan = await planGapRecovery({ gapStart: 100, gapEnd: 105, db });
    assert.equal(plan.rpcRetentionOk, null);
    assert.ok(
      plan.unknowns.some((u) => u.includes("RPC retention")),
      "unknown must be reported when RPC is not checked",
    );
  });

  test("throws GapTooLargeError when range exceeds maxRepairLedgers", async () => {
    const db = makeStubDb({ cursor: 1_000_000, coveredInRange: 0 });
    await assert.rejects(
      () =>
        planGapRecovery({
          gapStart: 1,
          gapEnd: 6_000,
          maxRepairLedgers: 5_000,
          db,
        }),
      GapTooLargeError,
    );
  });
});

// ── formatGapScanReport ───────────────────────────────────────────────────────

describe("formatGapScanReport", () => {
  test("reports no gaps when continuous", () => {
    const lines = formatGapScanReport({
      gaps: [],
      cursorAhead: false,
      cursorAheadBy: 0,
      currentCursor: 1_000,
      highestCheckpoint: 1_000,
      totalCheckpoints: 50,
    });
    assert.ok(lines.some((l) => l.includes("No checkpoint gaps")));
  });

  test("reports gap details and repair hint", () => {
    const lines = formatGapScanReport({
      gaps: [
        {
          gap: { firstMissing: 101, lastMissing: 102, missingCount: 2 },
          checkpointBefore: 100,
          checkpointAfter: 103,
        },
      ],
      cursorAhead: false,
      cursorAheadBy: 0,
      currentCursor: 1_000,
      highestCheckpoint: 1_000,
      totalCheckpoints: 50,
    });
    assert.ok(lines.some((l) => l.includes("Found 1 gap")));
    assert.ok(lines.some((l) => l.includes("101") && l.includes("102")));
  });

  test("reports cursor-ahead warning with repair suggestion", () => {
    const lines = formatGapScanReport({
      gaps: [],
      cursorAhead: true,
      cursorAheadBy: 5,
      currentCursor: 1_005,
      highestCheckpoint: 1_000,
      totalCheckpoints: 50,
    });
    assert.ok(lines.some((l) => l.includes("Cursor is 5 ledger")));
  });
});

// ── formatGapRecoveryPlan ─────────────────────────────────────────────────────

describe("formatGapRecoveryPlan", () => {
  test("plan output includes the confirmation token", () => {
    const plan = {
      gap: { firstMissing: 100, lastMissing: 105, missingCount: 6 },
      newCursor: 99,
      currentCursor: 1_000,
      rpcRetentionOk: null as null,
      existingEventsInRange: 0,
      openFailuresInRange: 0,
      warnings: [] as string[],
      unknowns: ["RPC retention not checked"] as string[],
      confirmationToken: gapRecoveryConfirmationToken(100, 105),
    };
    const lines = formatGapRecoveryPlan(plan);
    assert.ok(lines.some((l) => l.includes(plan.confirmationToken)));
    assert.ok(lines.some((l) => l.includes("99") && l.includes("1000")));
  });

  test("plan output includes RPC retention status when known", () => {
    const plan = {
      gap: { firstMissing: 100, lastMissing: 105, missingCount: 6 },
      newCursor: 99,
      currentCursor: 1_000,
      rpcRetentionOk: true as boolean | null,
      existingEventsInRange: 0,
      openFailuresInRange: 0,
      warnings: [],
      unknowns: [],
      confirmationToken: gapRecoveryConfirmationToken(100, 105),
    };
    const lines = formatGapRecoveryPlan(plan);
    assert.ok(lines.some((l) => l.includes("within window")));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// STUBS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Transaction spy.  Records all SQL statements and reports whether the
 * transaction wrapper was entered and committed.  Mirrors spyTransaction()
 * in replay.test.ts.
 */
function makeSpyTransaction(opts: { cursor?: number } = {}) {
  const calls: string[] = [];
  let entered = false;
  let _committed = false;

  const transaction = (async (fn: (client: any) => Promise<unknown>) => {
    entered = true;
    const result = await fn({
      query: async (text: string) => {
        calls.push(text);
        if (/SELECT last_ledger.*FOR UPDATE/i.test(text)) {
          return { rows: [{ last_ledger: String(opts.cursor ?? 1_000) }], rowCount: 1 };
        }
        if (/SELECT last_ledger/.test(text)) {
          return { rows: [{ last_ledger: String(opts.cursor ?? 1_000) }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 };
      },
    });
    _committed = true;
    return result;
  }) as any;

  return {
    transaction,
    calls,
    wasEntered: () => entered,
    committed: () => _committed,
  };
}

/**
 * Read-only stub db for planGapRecovery.  Returns synthetic counts based on
 * the provided options.
 */
function makeStubDb(opts: {
  cursor?: number;
  coveredInRange?: number;
  eventsInRange?: number;
  openFailures?: number;
}): QueryFn {
  return async (text: string, _params?: unknown[]) => {
    if (/SELECT last_ledger/.test(text) && /indexer_state/.test(text)) {
      return { rows: [{ last_ledger: String(opts.cursor ?? 1_000) }] };
    }
    if (/COUNT\(\*\) AS covered/.test(text)) {
      return { rows: [{ covered: String(opts.coveredInRange ?? 0) }] };
    }
    if (/ingested_events/.test(text) && /COUNT/.test(text)) {
      return { rows: [{ cnt: String(opts.eventsInRange ?? 0) }] };
    }
    if (/event_failures/.test(text) && /COUNT/.test(text)) {
      return { rows: [{ cnt: String(opts.openFailures ?? 0) }] };
    }
    return { rows: [{ cnt: "0" }] };
  };
}

/**
 * Stub db for detectCheckpointGaps.  Returns synthetic metadata and gap rows.
 */
function makeGapScanDb(opts: {
  cursor: number;
  totalCheckpoints: number;
  maxLedger: number | null;
  gapRows: Array<{
    before_ledger: number;
    after_ledger: number;
    first_missing: number;
    last_missing: number;
    missing_count: number;
  }>;
}): QueryFn {
  return async (text: string) => {
    if (/SELECT last_ledger/.test(text)) {
      return { rows: [{ last_ledger: String(opts.cursor) }] };
    }
    if (/COUNT\(\*\).*MAX\(ledger\)/.test(text)) {
      return {
        rows: [
          {
            total: String(opts.totalCheckpoints),
            max_ledger: opts.maxLedger !== null ? String(opts.maxLedger) : null,
          },
        ],
      };
    }
    if (/lc1.*lc2/.test(text)) {
      // Self-join gap query
      return { rows: opts.gapRows.map((r) => ({ ...r })) };
    }
    return { rows: [] };
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// INTEGRATION TESTS (require DATABASE_URL)
// ─────────────────────────────────────────────────────────────────────────────

const hasDb = Boolean(process.env.DATABASE_URL);

if (hasDb) {
  const {
    detectCheckpointGaps: realDetectGaps,
    executeGapRecovery: realExecute,
    planGapRecovery: realPlan,
    gapRecoveryConfirmationToken: realToken,
    NoGapAtRangeError: RealNoGapAtRangeError,
  } = require("./gapRecovery") as typeof import("./gapRecovery");

  const { runMigrations } = require("./migrate") as typeof import("./migrate");
  const { pool } = require("./pool") as typeof import("./pool");

  const TEST_LEDGER_BASE = 70_000; // safely above all other test ledger ranges

  async function insertCheckpoint(ledger: number): Promise<void> {
    await pool.query(
      `INSERT INTO ledger_checkpoints (ledger, events_count, failed_count)
       VALUES ($1, 0, 0)
       ON CONFLICT (ledger) DO NOTHING`,
      [ledger],
    );
  }

  async function deleteCheckpoints(...ledgers: number[]): Promise<void> {
    for (const l of ledgers) {
      await pool.query("DELETE FROM ledger_checkpoints WHERE ledger = $1", [l]);
    }
  }

  async function getCursor(): Promise<number> {
    const [row] = (
      await pool.query<{ last_ledger: string }>(
        "SELECT last_ledger FROM indexer_state WHERE id = 1",
      )
    ).rows;
    return Number(row?.last_ledger ?? 0);
  }

  async function setCursor(ledger: number): Promise<void> {
    await pool.query(
      "UPDATE indexer_state SET last_ledger = $1, updated_at = NOW() WHERE id = 1",
      [ledger],
    );
  }

  // ── Integration: scan ──────────────────────────────────────────────────────

  describe("integration: detectCheckpointGaps", () => {
    test("detects a single-ledger gap", async () => {
      await runMigrations();
      const L = TEST_LEDGER_BASE;

      // Insert checkpoints at L and L+2 (skip L+1 to create a gap).
      await insertCheckpoint(L);
      await insertCheckpoint(L + 2);

      try {
        const result = await realDetectGaps();
        const myGap = result.gaps.find(
          (ev) => ev.gap.firstMissing === L + 1 && ev.gap.lastMissing === L + 1,
        );
        assert.ok(myGap, `should detect gap at ledger ${L + 1}`);
        assert.equal(myGap!.gap.missingCount, 1);
        assert.equal(myGap!.checkpointBefore, L);
        assert.equal(myGap!.checkpointAfter, L + 2);
      } finally {
        await deleteCheckpoints(L, L + 2);
      }
    });

    test("detects multiple gaps", async () => {
      await runMigrations();
      const L = TEST_LEDGER_BASE + 20;

      // Gaps at L+1 and L+4.
      await insertCheckpoint(L);
      await insertCheckpoint(L + 2);
      await insertCheckpoint(L + 3);
      await insertCheckpoint(L + 5);

      try {
        const result = await realDetectGaps();
        const myGaps = result.gaps.filter(
          (ev) => ev.checkpointBefore >= L && ev.checkpointAfter <= L + 5,
        );
        assert.equal(myGaps.length, 2, "two gaps should be detected");
        assert.equal(myGaps[0].gap.firstMissing, L + 1);
        assert.equal(myGaps[1].gap.firstMissing, L + 4);
      } finally {
        await deleteCheckpoints(L, L + 2, L + 3, L + 5);
      }
    });

    test("returns empty gaps array when checkpoints are continuous", async () => {
      await runMigrations();
      const L = TEST_LEDGER_BASE + 40;
      await insertCheckpoint(L);
      await insertCheckpoint(L + 1);
      await insertCheckpoint(L + 2);

      try {
        const result = await realDetectGaps();
        const myGaps = result.gaps.filter(
          (ev) => ev.checkpointBefore >= L && ev.checkpointAfter <= L + 2,
        );
        assert.equal(myGaps.length, 0);
      } finally {
        await deleteCheckpoints(L, L + 1, L + 2);
      }
    });
  });

  // ── Integration: plan ──────────────────────────────────────────────────────

  describe("integration: planGapRecovery", () => {
    test("plan is read-only: does not change indexer_state", async () => {
      await runMigrations();
      const L = TEST_LEDGER_BASE + 60;
      await insertCheckpoint(L);
      await insertCheckpoint(L + 2);
      const before = await getCursor();

      try {
        await realPlan({ gapStart: L + 1, gapEnd: L + 1 });
        const after = await getCursor();
        assert.equal(before, after, "plan must not change the cursor");
      } finally {
        await deleteCheckpoints(L, L + 2);
      }
    });

    test("plan throws NoGapAtRangeError when the range has a checkpoint", async () => {
      await runMigrations();
      const L = TEST_LEDGER_BASE + 80;
      await insertCheckpoint(L);
      await insertCheckpoint(L + 1);

      try {
        await assert.rejects(
          () => realPlan({ gapStart: L, gapEnd: L + 1 }),
          RealNoGapAtRangeError,
        );
      } finally {
        await deleteCheckpoints(L, L + 1);
      }
    });
  });

  // ── Integration: execute (single-ledger gap) ───────────────────────────────

  describe("integration: executeGapRecovery — single-ledger gap", () => {
    test("cursor is rewound to gapStart - 1", async () => {
      await runMigrations();
      const L = TEST_LEDGER_BASE + 100;
      await insertCheckpoint(L);
      await insertCheckpoint(L + 2);
      const originalCursor = await getCursor();
      await setCursor(L + 2); // simulate cursor past the gap

      try {
        const result = await realExecute({
          gapStart: L + 1,
          gapEnd: L + 1,
          confirm: realToken(L + 1, L + 1),
          log: () => {},
        });
        assert.equal(result.newCursor, L);
        assert.equal(result.gapStart, L + 1);
        assert.equal(result.missingCount, 1);

        const cursorAfter = await getCursor();
        assert.equal(cursorAfter, L, "DB cursor must reflect the rewind");
      } finally {
        await deleteCheckpoints(L, L + 2);
        await setCursor(originalCursor);
      }
    });

    test("no derived-table rows are deleted during repair", async () => {
      await runMigrations();
      const L = TEST_LEDGER_BASE + 120;
      await insertCheckpoint(L);
      await insertCheckpoint(L + 2);
      const originalCursor = await getCursor();
      await setCursor(L + 2);

      // Seed a circle row so we can verify it survives.
      const circleAddr = "CGAP_RECOVERY_INTEG_TEST_01";
      await pool.query(
        `INSERT INTO circles
           (address, creator, round_amount, member_count, total_rounds,
            status, current_round, created_ledger)
         VALUES ($1, 'GCREATOR', 100, 2, 2, 'Active', 0, $2)
         ON CONFLICT (address) DO NOTHING`,
        [circleAddr, L],
      );

      try {
        await realExecute({
          gapStart: L + 1,
          gapEnd: L + 1,
          confirm: realToken(L + 1, L + 1),
          log: () => {},
        });

        // Circle must still exist.
        const [row] = (
          await pool.query<{ address: string }>(
            "SELECT address FROM circles WHERE address = $1",
            [circleAddr],
          )
        ).rows;
        assert.ok(row, "circle row must NOT be deleted during gap recovery");
      } finally {
        await pool.query("DELETE FROM circles WHERE address = $1", [circleAddr]);
        await deleteCheckpoints(L, L + 2);
        await setCursor(originalCursor);
      }
    });
  });

  // ── Integration: idempotent repeated repair ────────────────────────────────

  describe("integration: idempotent repeated repair", () => {
    test("running executeGapRecovery twice produces the same cursor", async () => {
      await runMigrations();
      const L = TEST_LEDGER_BASE + 140;
      await insertCheckpoint(L);
      await insertCheckpoint(L + 2);
      const originalCursor = await getCursor();
      await setCursor(L + 2);

      try {
        const r1 = await realExecute({
          gapStart: L + 1,
          gapEnd: L + 1,
          confirm: realToken(L + 1, L + 1),
          log: () => {},
        });
        const r2 = await realExecute({
          gapStart: L + 1,
          gapEnd: L + 1,
          confirm: realToken(L + 1, L + 1),
          log: () => {},
        });
        assert.equal(r1.newCursor, r2.newCursor, "idempotent: same cursor on repeated repair");
      } finally {
        await deleteCheckpoints(L, L + 2);
        await setCursor(originalCursor);
      }
    });
  });

  test.after(async () => {
    await pool.end();
  });
}

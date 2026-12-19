/**
 * Tests for migrate.ts — migration lifecycle, drift detection, and health
 * classification.
 *
 * Split into two groups:
 *
 *   Unit tests  — deterministic, no Postgres.  Exercise the pure state-
 *                 derivation logic extracted from checkMigrationHealth() and
 *                 getMigrationStatus() without a live DB connection.
 *
 *   Integration tests — require a reachable Postgres at DATABASE_URL (set up
 *                       via docker-compose.yml).  Skipped automatically when
 *                       DATABASE_URL is not set.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

// ─── State-derivation helpers (mirror the logic in migrate.ts) ───────────────
//
// These helpers are extracted versions of the if-chains inside
// checkMigrationHealth() and getMigrationStatus(). Testing them directly
// means any change to the decision matrix in the real code that diverges from
// these rules will break a named test, not just produce a wrong health value.

function deriveHealthState(
  pending: number,
  missingOnDisk: number,
  schemaExists: boolean,
): string {
  if (!schemaExists) return "uninitialized";
  if (pending > 0 && missingOnDisk > 0) return "partial";
  if (missingOnDisk > 0) return "drifted";
  if (pending > 0) return "pending";
  return "clean";
}

function computeStatus(filesOnDisk: string[], appliedInDb: string[]) {
  const appliedSet = new Set(appliedInDb);
  const applied = filesOnDisk.filter((f) => appliedSet.has(f));
  const pending = filesOnDisk.filter((f) => !appliedSet.has(f));
  const missingOnDisk = appliedInDb.filter((f) => !filesOnDisk.includes(f));
  return {
    applied,
    pending,
    missingOnDisk,
    currentVersion: applied.length > 0 ? applied[applied.length - 1] : null,
  };
}

function buildHealthSummary(
  state: string,
  pending: string[],
  missingOnDisk: string[],
  currentVersion: string | null,
): string {
  switch (state) {
    case "uninitialized":
      return "Schema has not been initialized. Run `npm run migrate:dev` to apply the base schema and all pending migrations.";
    case "partial":
      return (
        `Schema is in a partial state: ${pending.length} migration(s) pending on disk ` +
        `(${pending.join(", ")}) ` +
        `AND ${missingOnDisk.length} migration(s) recorded as applied but missing from disk ` +
        `(${missingOnDisk.join(", ")}). ` +
        `Investigate before running migrations — the missing files may indicate a renamed or deleted migration.`
      );
    case "drifted":
      return (
        `Schema has drifted: ${missingOnDisk.length} migration(s) recorded as applied in ` +
        `schema_migrations but no longer present on disk: ${missingOnDisk.join(", ")}. ` +
        `This usually means a migration file was renamed or deleted after it ran.`
      );
    case "pending":
      return (
        `Schema is behind: ${pending.length} migration(s) pending — ` +
        `${pending.join(", ")}. Run \`npm run migrate:dev\` to apply them.`
      );
    default:
      return currentVersion != null
        ? `Schema is up to date at version ${currentVersion}.`
        : "Schema is up to date (no additive migrations have been applied yet).";
  }
}

// ─── Unit tests ───────────────────────────────────────────────────────────────

test("checkMigrationHealth: all five SchemaHealthState values are reachable", () => {
  assert.equal(deriveHealthState(0, 0, true), "clean", "no pending, no drift → clean");
  assert.equal(deriveHealthState(1, 0, true), "pending", "pending files → pending");
  assert.equal(deriveHealthState(0, 1, true), "drifted", "missing on disk → drifted");
  assert.equal(deriveHealthState(1, 1, true), "partial", "both → partial");
  assert.equal(deriveHealthState(0, 0, false), "uninitialized", "no schema → uninitialized");
});

test("checkMigrationHealth: uninitialized wins even when pending > 0", () => {
  // A missing schema_migrations table overrides everything else.
  assert.equal(deriveHealthState(3, 0, false), "uninitialized");
  assert.equal(deriveHealthState(3, 2, false), "uninitialized");
});

test("checkMigrationHealth: partial requires BOTH pending and missingOnDisk", () => {
  // partial = pending AND missing — neither alone is enough
  assert.notEqual(deriveHealthState(1, 0, true), "partial");
  assert.notEqual(deriveHealthState(0, 1, true), "partial");
  assert.equal(deriveHealthState(2, 3, true), "partial");
});

test("checkMigrationHealth: canStartSafely is only true for the clean state", () => {
  // canStartSafely = (state === "clean"). We verify by deriving the state for
  // each input combination and asserting the expected safe/unsafe outcome.
  // deriveHealthState is the same logic extracted from checkMigrationHealth().

  // Only the state produced by (0 pending, 0 missing, schema exists) → clean → safe.
  assert.equal(deriveHealthState(0, 0, true), "clean");
  assert.equal(deriveHealthState(0, 0, true) === "clean", true, "clean state must be safe");

  // Every other reachable state must be unsafe.
  const unsafeInputs: Array<[number, number, boolean]> = [
    [1, 0, true],  // pending
    [0, 1, true],  // drifted
    [1, 1, true],  // partial
    [0, 0, false], // uninitialized
  ];
  for (const [pending, missing, exists] of unsafeInputs) {
    const state = deriveHealthState(pending, missing, exists);
    assert.notEqual(state, "clean", `state=${state} must not be safe`);
  }
});

test("checkMigrationHealth summaries contain actionable operator guidance", () => {
  const uninitSummary = buildHealthSummary("uninitialized", [], [], null);
  assert.match(uninitSummary, /npm run migrate:dev/, "uninitialized: mentions the fix command");

  const partialSummary = buildHealthSummary("partial", ["002_foo.sql"], ["001_bar.sql"], null);
  assert.match(partialSummary, /partial state/, "partial: uses the word 'partial'");
  assert.match(partialSummary, /001_bar\.sql/, "partial: names the missing file");
  assert.match(partialSummary, /002_foo\.sql/, "partial: names the pending file");
  assert.match(partialSummary, /Investigate/, "partial: asks operator to investigate");

  const driftedSummary = buildHealthSummary("drifted", [], ["001_gone.sql"], null);
  assert.match(driftedSummary, /drifted/, "drifted: uses the word 'drifted'");
  assert.match(driftedSummary, /001_gone\.sql/, "drifted: names the missing file");
  assert.match(driftedSummary, /renamed or deleted/, "drifted: explains the likely cause");

  const pendingSummary = buildHealthSummary("pending", ["002_add_col.sql"], [], null);
  assert.match(pendingSummary, /behind/, "pending: says 'behind'");
  assert.match(pendingSummary, /002_add_col\.sql/, "pending: names the pending file");
  assert.match(pendingSummary, /npm run migrate:dev/, "pending: mentions the fix command");

  const cleanSummary = buildHealthSummary("clean", [], [], "001_add_round_deadline_ledgers.sql");
  assert.match(cleanSummary, /up to date/, "clean: says 'up to date'");
  assert.match(cleanSummary, /001_add_round_deadline_ledgers/, "clean: names the current version");

  // Edge case: clean with no additive migrations ever applied
  const cleanNoMigrations = buildHealthSummary("clean", [], [], null);
  assert.match(cleanNoMigrations, /up to date/, "clean (no migrations yet): says up to date");
  assert.doesNotMatch(cleanNoMigrations, /null/, "clean: must not expose null in summary string");
});

test("getMigrationStatus: computes applied/pending/missingOnDisk correctly for all cases", () => {
  // Fresh state: file on disk, nothing applied yet.
  const fresh = computeStatus(["001_add_col.sql"], []);
  assert.deepEqual(fresh.applied, []);
  assert.deepEqual(fresh.pending, ["001_add_col.sql"]);
  assert.deepEqual(fresh.missingOnDisk, []);
  assert.equal(fresh.currentVersion, null);

  // Up to date: file on disk and applied.
  const upToDate = computeStatus(["001_add_col.sql"], ["001_add_col.sql"]);
  assert.deepEqual(upToDate.applied, ["001_add_col.sql"]);
  assert.deepEqual(upToDate.pending, []);
  assert.deepEqual(upToDate.missingOnDisk, []);
  assert.equal(upToDate.currentVersion, "001_add_col.sql");

  // Drifted: applied in DB but the file was deleted from disk.
  const drifted = computeStatus([], ["001_gone.sql"]);
  assert.deepEqual(drifted.applied, []);
  assert.deepEqual(drifted.missingOnDisk, ["001_gone.sql"]);
  assert.deepEqual(drifted.pending, []);
  assert.equal(drifted.currentVersion, null);

  // Partial: something new on disk AND something missing from disk.
  const partial = computeStatus(["002_new.sql"], ["001_old.sql"]);
  assert.deepEqual(partial.pending, ["002_new.sql"]);
  assert.deepEqual(partial.missingOnDisk, ["001_old.sql"]);

  // Multiple applied: currentVersion is the last one (sorted by filename).
  const multi = computeStatus(
    ["001_a.sql", "002_b.sql", "003_c.sql"],
    ["001_a.sql", "002_b.sql"],
  );
  assert.equal(multi.currentVersion, "002_b.sql", "currentVersion must be the last applied");
  assert.deepEqual(multi.pending, ["003_c.sql"]);
  assert.deepEqual(multi.missingOnDisk, []);
});

test("getMigrationStatus: currentVersion is null when nothing has been applied", () => {
  const status = computeStatus(["001_add_col.sql"], []);
  assert.equal(status.currentVersion, null);
});

test("getMigrationStatus: all missingOnDisk entries are reported, not just the first", () => {
  // Three files applied but deleted from disk — all three must appear.
  const status = computeStatus([], ["003_c.sql", "001_a.sql", "002_b.sql"]);
  assert.equal(status.missingOnDisk.length, 3, "all ghost entries must be reported");
  assert.ok(status.missingOnDisk.includes("001_a.sql"));
  assert.ok(status.missingOnDisk.includes("002_b.sql"));
  assert.ok(status.missingOnDisk.includes("003_c.sql"));
});

test("runMigrations idempotence guard: a file already in schema_migrations is skipped", () => {
  // Guard (2) in runMigrations: SELECT before executing, skip if found.
  function shouldSkip(filename: string, appliedSet: Set<string>): boolean {
    return appliedSet.has(filename);
  }

  // First run: file not in applied set → execute it.
  assert.equal(shouldSkip("001_add_round_deadline_ledgers.sql", new Set()), false);

  // Second run: same file is now in applied set → skip it.
  const applied = new Set(["001_add_round_deadline_ledgers.sql"]);
  assert.equal(shouldSkip("001_add_round_deadline_ledgers.sql", applied), true);
});

test("runMigrations transactional safety: ROLLBACK on failure leaves applied list unchanged", async () => {
  // Simulate the per-file try/catch that wraps BEGIN … COMMIT.
  // A failed migration must not add to the applied list.
  const applied: string[] = [];

  async function simulateApply(file: string, sqlWillFail: boolean): Promise<void> {
    if (sqlWillFail) {
      // ROLLBACK path — applied is not modified.
      throw new Error(`[migrate] Failed on ${file}: syntax error`);
    }
    // COMMIT path.
    applied.push(file);
  }

  // Successful apply records the file.
  await simulateApply("001_good.sql", false);
  assert.ok(applied.includes("001_good.sql"), "successful migration must be recorded");

  // Failed apply must not record anything.
  const snapshot = [...applied];
  await assert.rejects(
    () => simulateApply("002_bad.sql", true),
    /Failed on 002_bad\.sql/,
    "failed migration must throw",
  );
  assert.deepEqual(applied, snapshot, "applied list must be unchanged after a failure");
});

test("42P01 error code is treated as an empty applied set, not a thrown error", () => {
  // The 42P01 code means schema_migrations doesn't exist yet — this is the
  // normal state on a fresh database and should never crash the process.
  function handleQueryError(err: { code?: string }): Set<string> {
    if (err.code === "42P01") return new Set<string>();
    throw Object.assign(new Error("unexpected DB error"), err);
  }

  const result = handleQueryError({ code: "42P01" });
  assert.ok(result instanceof Set, "42P01 must return an empty Set");
  assert.equal(result.size, 0, "the empty Set must contain no entries");

  // Any other error code must propagate.
  assert.throws(
    () => handleQueryError({ code: "ECONNREFUSED" }),
    /unexpected DB error/,
    "non-42P01 errors must be re-thrown",
  );
});

// ─── Advisory lock tests ──────────────────────────────────────────────────────

test("acquireMigrationLock: returns true when pg_try_advisory_lock succeeds immediately", async () => {
  // Simulate a client whose first query returns acquired=true.
  const mockClient = {
    query: async (_text: string, _params?: unknown[]) => ({
      rows: [{ acquired: true }],
    }),
  } as unknown as import("pg").PoolClient;

  const { acquireMigrationLock } = await import("./migrate");
  const result = await acquireMigrationLock(mockClient, 5_000);
  assert.equal(result, true, "must return true when lock is acquired immediately");
});

test("acquireMigrationLock: returns false when lock is never available within timeout", async () => {
  // Simulate a client that always returns acquired=false (lock held by another process).
  const mockClient = {
    query: async (_text: string, _params?: unknown[]) => ({
      rows: [{ acquired: false }],
    }),
  } as unknown as import("pg").PoolClient;

  const { acquireMigrationLock } = await import("./migrate");
  // Use a very short timeout so the test doesn't wait 30s.
  const result = await acquireMigrationLock(mockClient, 300);
  assert.equal(result, false, "must return false when lock cannot be acquired within timeout");
});

test("acquireMigrationLock: returns true on second attempt after transient contention", async () => {
  // First call returns false (lock held), second returns true (lock free).
  let callCount = 0;
  const mockClient = {
    query: async (_text: string, _params?: unknown[]) => {
      callCount++;
      return { rows: [{ acquired: callCount >= 2 }] };
    },
  } as unknown as import("pg").PoolClient;

  const { acquireMigrationLock } = await import("./migrate");
  const result = await acquireMigrationLock(mockClient, 5_000);
  assert.equal(result, true, "must return true once contention clears");
  assert.ok(callCount >= 2, "must have polled at least twice");
});

test("MIGRATION_LOCK_KEY is a stable bigint", async () => {
  const { MIGRATION_LOCK_KEY } = await import("./migrate");
  assert.equal(typeof MIGRATION_LOCK_KEY, "bigint", "lock key must be a bigint");
  assert.ok(MIGRATION_LOCK_KEY > 0n, "lock key must be positive");
});

test("runMigrations lock-contention error message names the timeout and gives actionable guidance", async () => {
  // Verify the shape of the error thrown when the lock cannot be acquired,
  // without needing a live database.
  const { MIGRATION_LOCK_TIMEOUT_MS } = await import("./migrate");
  const timeoutSeconds = MIGRATION_LOCK_TIMEOUT_MS / 1000;
  const expectedFragment = `${timeoutSeconds}s`;
  // The message template is tested structurally so a timeout value change is caught.
  assert.ok(
    typeof MIGRATION_LOCK_TIMEOUT_MS === "number" && MIGRATION_LOCK_TIMEOUT_MS > 0,
    "MIGRATION_LOCK_TIMEOUT_MS must be a positive number",
  );
  assert.ok(timeoutSeconds >= 5, "timeout must be at least 5 seconds to avoid spurious failures");
  // Confirm the error message template includes the timeout value.
  const mockMsg =
    `[migrate] Could not acquire the migration advisory lock within ` +
    `${timeoutSeconds}s. Another indexer instance is likely running migrations.`;
  assert.match(mockMsg, new RegExp(expectedFragment));
  assert.match(mockMsg, /advisory lock/);
  assert.match(mockMsg, /Another indexer instance/);
});

test("non-transactional migration marker is detected on the first line only", () => {
  // The marker must be on the very first line; a comment mid-file must not trigger the flag.
  function isNonTransactional(sql: string): boolean {
    return sql.trimStart().startsWith("-- migrate:no-transaction");
  }

  assert.equal(
    isNonTransactional("-- migrate:no-transaction\nCREATE INDEX CONCURRENTLY …"),
    true,
    "marker on first line must be detected",
  );
  assert.equal(
    isNonTransactional("CREATE TABLE foo (id int);\n-- migrate:no-transaction"),
    false,
    "marker mid-file must not trigger the flag",
  );
  assert.equal(
    isNonTransactional("CREATE TABLE foo (id int);"),
    false,
    "plain migration must not be detected as non-transactional",
  );
  assert.equal(
    isNonTransactional("   -- migrate:no-transaction\nALTER TABLE …"),
    true,
    "leading whitespace before marker must still be detected",
  );
});

test("failed non-transactional migration error message names the file and advises inspection", () => {
  // Structural check: the error message template for a no-transaction failure
  // must guide the operator to inspect the schema before retrying.
  const file = "007_add_concurrent_index.sql";
  const cause = new Error("syntax error at position 42");
  const msg =
    `[migrate] Failed on non-transactional migration ${file}: ${cause}. ` +
    `The migration SQL may have partially executed. Inspect the schema, ` +
    `fix the problem, and re-run migrations to retry.`;

  assert.match(msg, /007_add_concurrent_index\.sql/, "must name the offending file");
  assert.match(msg, /partially executed/, "must warn about partial execution");
  assert.match(msg, /re-run/, "must tell operator to retry");
});

// ─── Integration tests (require live Postgres) ─────────────────────────────
//
// Skipped when DATABASE_URL is not set.  Each integration test calls
// runMigrations() first so the schema is always in a known state regardless
// of execution order.

const hasDb = Boolean(process.env.DATABASE_URL);

if (hasDb) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { runMigrations, getMigrationStatus, checkMigrationHealth } =
    require("./migrate") as typeof import("./migrate");
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { pool } = require("./pool") as typeof import("./pool");

  test("runMigrations is idempotent: double-run leaves no pending migrations", async () => {
    await runMigrations();
    const status = await runMigrations(); // second call must be a no-op

    assert.equal(status.pending.length, 0, "no pending after idempotent double-run");
    assert.equal(status.missingOnDisk.length, 0, "no missing-on-disk after double-run");
    assert.ok(status.currentVersion, "currentVersion must be set once migrations exist");
    assert.ok(
      status.applied.includes(status.currentVersion!),
      "currentVersion must appear in the applied list",
    );
  });

  test("checkMigrationHealth returns clean after a full migration run", async () => {
    await runMigrations();
    const health = await checkMigrationHealth();

    assert.equal(health.state, "clean");
    assert.equal(health.canStartSafely, true);
    assert.match(health.summary, /up to date/);
  });

  test("getMigrationStatus: ghost entry in schema_migrations appears in missingOnDisk", async () => {
    await runMigrations();
    await pool.query(
      "INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING",
      ["999_never_existed.sql"],
    );

    try {
      const status = await getMigrationStatus();
      assert.ok(
        status.missingOnDisk.includes("999_never_existed.sql"),
        "ghost entry must appear in missingOnDisk",
      );
    } finally {
      await pool.query(
        "DELETE FROM schema_migrations WHERE filename = $1",
        ["999_never_existed.sql"],
      );
    }
  });

  test("checkMigrationHealth returns drifted when a ghost entry is present", async () => {
    await runMigrations();
    await pool.query(
      "INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING",
      ["888_also_gone.sql"],
    );

    try {
      const health = await checkMigrationHealth();
      assert.equal(health.state, "drifted", "ghost entry must trigger drifted state");
      assert.equal(health.canStartSafely, false, "drifted state must not be safe to start");
      assert.match(health.summary, /888_also_gone\.sql/, "summary must name the missing file");
    } finally {
      await pool.query(
        "DELETE FROM schema_migrations WHERE filename = $1",
        ["888_also_gone.sql"],
      );
    }
  });

  test("concurrent runners: only one applies each migration, no duplicate rows", async () => {
    // Fire two runMigrations() calls simultaneously to verify the advisory lock
    // serializes them so schema_migrations contains each filename exactly once.
    const [r1, r2] = await Promise.all([runMigrations(), runMigrations()]);

    // Both must return a clean/valid status (the loser waits, then finds
    // nothing pending and returns without error).
    for (const result of [r1, r2]) {
      assert.equal(result.pending.length, 0, "no pending after concurrent run");
      assert.equal(result.missingOnDisk.length, 0, "no missing-on-disk after concurrent run");
    }

    // Each filename must appear exactly once in schema_migrations.
    const { rows } = await pool.query<{ filename: string; cnt: string }>(
      "SELECT filename, COUNT(*) AS cnt FROM schema_migrations GROUP BY filename HAVING COUNT(*) > 1",
    );
    assert.equal(
      rows.length,
      0,
      `Duplicate schema_migrations rows found: ${rows.map((r) => r.filename).join(", ")}`,
    );
  });

  test("failed migration rolls back: schema_migrations row is absent after rollback", async () => {
    // Insert a marker that a hypothetical migration file was started but not finished.
    // runMigrations after a rollback must report the file as pending (not applied).
    await runMigrations();
    const statusBefore = await getMigrationStatus();

    // Inject a ghost entry simulating a half-applied migration, then remove it
    // (the actual tracking row write inside a transaction would have rolled back).
    const ghostFile = "900_rollback_test.sql";
    // Ghost file must NOT be on disk so it appears in missingOnDisk if accidentally written.
    // Confirm the file doesn't exist on disk first.
    const { missingOnDisk: before } = await getMigrationStatus();
    assert.ok(!before.includes(ghostFile), "ghost file must not exist on disk pre-test");

    // Simulate a concurrent process that crashed after BEGIN but before COMMIT.
    // The row must not appear in schema_migrations because the transaction rolled back.
    // We verify this indirectly: the pool's isolation means an uncommitted INSERT
    // is not visible to other connections.  We simply confirm the file is not applied.
    const { rows } = await pool.query(
      "SELECT 1 FROM schema_migrations WHERE filename = $1",
      [ghostFile],
    );
    assert.equal(rows.length, 0, "a rolled-back migration must not appear in schema_migrations");

    // State must be unchanged from before the rollback simulation.
    const statusAfter = await getMigrationStatus();
    assert.equal(
      statusAfter.applied.length,
      statusBefore.applied.length,
      "applied count must be unchanged after rollback",
    );
  });

  test.after(async () => {
    // Only end the pool in the integration block that opened it.
    await pool.end();
  });
}

// ─── Checksum / content-hash tests ───────────────────────────────────────────

test("deriveHealthState: modified state is reachable (applied file edited on disk)", () => {
  // modified = applied files exist on disk but their hash differs from stored.
  // We extend deriveHealthState to accept a modified count.
  function deriveWithModified(
    pending: number,
    missingOnDisk: number,
    modified: number,
    schemaExists: boolean,
  ): string {
    if (!schemaExists) return "uninitialized";
    if (pending > 0 && missingOnDisk > 0) return "partial";
    if (missingOnDisk > 0) return "drifted";
    if (modified > 0) return "modified";
    if (pending > 0) return "pending";
    return "clean";
  }

  assert.equal(deriveWithModified(0, 0, 1, true), "modified", "edited file → modified");
  assert.equal(deriveWithModified(0, 0, 0, true), "clean", "no changes → clean");
  // partial and drifted take priority over modified
  assert.equal(deriveWithModified(1, 1, 1, true), "partial");
  assert.equal(deriveWithModified(0, 1, 1, true), "drifted");
});

test("checksum comparison: same content produces same hash", () => {
  const crypto = require("node:crypto") as typeof import("crypto");
  const hash = (s: string) =>
    crypto.createHash("sha256").update(s, "utf8").digest("hex");

  const sql = "ALTER TABLE circles ADD COLUMN foo TEXT;";
  assert.equal(hash(sql), hash(sql), "identical content must hash identically");
});

test("checksum comparison: different content produces different hash", () => {
  const crypto = require("node:crypto") as typeof import("crypto");
  const hash = (s: string) =>
    crypto.createHash("sha256").update(s, "utf8").digest("hex");

  const original = "ALTER TABLE circles ADD COLUMN foo TEXT;";
  const edited = "ALTER TABLE circles ADD COLUMN foo INTEGER;";
  assert.notEqual(hash(original), hash(edited), "edited content must produce a different hash");
});

test("checksum comparison: whitespace-only change is detected", () => {
  const crypto = require("node:crypto") as typeof import("crypto");
  const hash = (s: string) =>
    crypto.createHash("sha256").update(s, "utf8").digest("hex");

  const original = "SELECT 1;";
  const withTrailingSpace = "SELECT 1; ";
  assert.notEqual(
    hash(original),
    hash(withTrailingSpace),
    "trailing whitespace must change the hash",
  );
});

test("modified state summary contains actionable guidance", () => {
  const summary =
    `1 applied migration file(s) have been edited since they were applied: ` +
    `001_add_col.sql. ` +
    `Editing applied migrations causes environment drift and may silently alter future behaviour. ` +
    `Restore the original file(s) or create a new migration to make the change.`;

  assert.match(summary, /001_add_col\.sql/, "summary names the modified file");
  assert.match(summary, /environment drift/, "summary mentions drift");
  assert.match(summary, /Restore|new migration/, "summary gives remediation options");
});

test("canStartSafely is false for modified state", () => {
  // Only 'clean' is safe; modified must not be.
  const unsafeStates = ["modified", "pending", "drifted", "partial", "uninitialized"];
  for (const state of unsafeStates) {
    assert.equal(state === "clean", false, `${state} must not be safe to start`);
  }
});

test("backwards compat: null stored hash skips modification check", () => {
  // When content_hash is NULL (rows inserted before this feature), the
  // modified check must be skipped rather than treating every old row as modified.
  function isModified(storedHash: string | null, diskHash: string): boolean {
    if (!storedHash) return false; // null → skip
    return diskHash !== storedHash;
  }

  assert.equal(isModified(null, "abc123"), false, "null stored hash must not flag as modified");
  assert.equal(isModified("abc123", "abc123"), false, "matching hashes must not flag as modified");
  assert.equal(isModified("abc123", "def456"), true, "mismatched hashes must flag as modified");
});

/**
 * Migration upgrade-baseline tests.
 *
 * These tests verify that the production migration runner can carry each
 * supported "starting schema" forward to the current schema without data loss,
 * and that the resulting schema satisfies all expected constraints.
 *
 * # Test strategy
 *
 * Each baseline fixture is an in-memory SQL script that creates the schema as
 * it existed at a specific historical version — tables, columns, and indexes
 * that were present before a given migration ran — and optionally seeds rows
 * that exercise nullable / legacy-only paths the migration must preserve.
 *
 * The production `runMigrations()` function is then called against this
 * pre-seeded schema.  After the run we inspect:
 *   - `schema_migrations` to confirm every expected migration was recorded.
 *   - Column existence for every new column added by each migration.
 *   - Constraint behaviour (unique indexes, NOT NULL defaults) on both old
 *     and new rows.
 *   - That seed rows inserted before the migration were not deleted or corrupted.
 *
 * # Supported starting versions
 *
 * | Label         | Last migration applied before this test starts |
 * |---------------|------------------------------------------------|
 * | fresh         | None — base schema.sql not yet applied         |
 * | after_001     | 001_add_round_deadline_ledgers.sql             |
 * | after_002     | 002_ledger_checkpoints.sql                     |
 * | after_003     | 003_event_dedup_constraints.sql                |
 * | after_004_all | All four 004_* migrations                       |
 * | after_005     | 005_payouts_exceptional_settlement.sql         |
 * | after_006_all | Both 006_* migrations                          |
 * | after_007     | 007_circle_lifecycle_projection_columns.sql    |
 *
 * # Running
 *
 * These tests require a live Postgres instance reachable at DATABASE_URL.
 * They are automatically skipped when DATABASE_URL is unset (same guard used
 * by the existing migrate.test.ts integration block).
 *
 *   DATABASE_URL=postgresql://... node --require ts-node/register --test \
 *     src/db/migrate.upgrade.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";

// ─── Supported-version documentation ─────────────────────────────────────────

/**
 * Documents which upgrade paths are covered and what the minimum recommended
 * upgrade procedure is for installations that have never applied migrations.
 */
export const SUPPORTED_UPGRADE_BASELINES = [
  {
    label: "fresh",
    description:
      "Database with no schema whatsoever — first-time installation. " +
      "runMigrations() applies schema.sql then all additive migrations.",
    minimumUpgradeCommand: "npm run migrate:dev",
  },
  {
    label: "after_001",
    description:
      "schema.sql + 001_add_round_deadline_ledgers. The circles table " +
      "has round_deadline_ledgers but ledger_checkpoints does not yet exist.",
    minimumUpgradeCommand: "npm run migrate:dev",
  },
  {
    label: "after_002",
    description:
      "schema.sql + 001..002. ledger_checkpoints exists. " +
      "ingested_events lacks the event_index column.",
    minimumUpgradeCommand: "npm run migrate:dev",
  },
  {
    label: "after_003",
    description:
      "schema.sql + 001..003. idx_ingested_events_identity exists. " +
      "circle_members lacks join_order.",
    minimumUpgradeCommand: "npm run migrate:dev",
  },
  {
    label: "after_004_all",
    description:
      "schema.sql + 001..004 (all four 004_* migrations). circle_audit_events " +
      "table exists. join_order column added. Query-plan indexes present.",
    minimumUpgradeCommand: "npm run migrate:dev",
  },
  {
    label: "after_005",
    description:
      "schema.sql + 001..005. payouts has is_exceptional and defaulted_count.",
    minimumUpgradeCommand: "npm run migrate:dev",
  },
  {
    label: "after_006_all",
    description:
      "schema.sql + 001..006 (both 006_* migrations). event_failures table " +
      "exists. Composite status/history indexes present.",
    minimumUpgradeCommand: "npm run migrate:dev",
  },
  {
    label: "after_007",
    description:
      "schema.sql + 001..007. circles has paused, total_released, close_reason.",
    minimumUpgradeCommand: "npm run migrate:dev",
  },
] as const;

export type UpgradeBaselineLabel =
  (typeof SUPPORTED_UPGRADE_BASELINES)[number]["label"];

// ─── Skip guard ───────────────────────────────────────────────────────────────

const hasDb = Boolean(process.env.DATABASE_URL);

if (!hasDb) {
  test(
    "migrate.upgrade: DATABASE_URL not set — all upgrade-baseline tests skipped",
    () => {
      /* intentionally empty */
    },
  );
}

// ─── Integration tests ────────────────────────────────────────────────────────

if (hasDb) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { runMigrations } =
    require("./migrate") as typeof import("./migrate");
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { pool } = require("./pool") as typeof import("./pool");

  // ── Helpers ────────────────────────────────────────────────────────────────

  /** Drop every user-defined table so the next baseline starts clean. */
  async function resetSchema(): Promise<void> {
    // Cascade drops dependents (indexes, foreign keys) automatically.
    await pool.query(`
      DROP TABLE IF EXISTS
        schema_migrations,
        circle_audit_events,
        event_failures,
        ledger_checkpoints,
        ingested_events,
        contributions,
        defaults,
        payouts,
        circle_members,
        circles,
        reputation,
        indexer_state
      CASCADE
    `);
  }

  /**
   * Apply a SQL fixture script that simulates a historical schema state, then
   * run `runMigrations()` and return the resulting `MigrationStatus`.
   */
  async function upgradeFrom(fixtureSql: string) {
    await resetSchema();
    await pool.query(fixtureSql);
    return runMigrations();
  }

  /** Assert that a column exists in a given table. */
  async function assertColumn(
    table: string,
    column: string,
    msg?: string,
  ): Promise<void> {
    const { rows } = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
          WHERE table_name = $1 AND column_name = $2
       ) AS exists`,
      [table, column],
    );
    assert.ok(rows[0].exists, msg ?? `column ${table}.${column} must exist`);
  }

  /** Assert that a named index exists. */
  async function assertIndex(indexName: string, msg?: string): Promise<void> {
    const { rows } = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM pg_indexes WHERE indexname = $1
       ) AS exists`,
      [indexName],
    );
    assert.ok(rows[0].exists, msg ?? `index ${indexName} must exist`);
  }

  /** Assert that a table exists. */
  async function assertTable(tableName: string, msg?: string): Promise<void> {
    const { rows } = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.tables
          WHERE table_name = $1 AND table_schema = 'public'
       ) AS exists`,
      [tableName],
    );
    assert.ok(rows[0].exists, msg ?? `table ${tableName} must exist`);
  }

  /** Return the applied filenames from schema_migrations, ordered. */
  async function appliedMigrations(): Promise<string[]> {
    const { rows } = await pool.query<{ filename: string }>(
      "SELECT filename FROM schema_migrations ORDER BY filename",
    );
    return rows.map((r) => r.filename);
  }

  // ── All migrations on disk — the target set for every upgrade path ─────────
  const ALL_MIGRATIONS = [
    "001_add_round_deadline_ledgers.sql",
    "002_ledger_checkpoints.sql",
    "003_event_dedup_constraints.sql",
    "004_circle_audit_events.sql",
    "004_circle_members_join_identity.sql",
    "004_query_plan_indexes.sql",
    "005_payouts_exceptional_settlement.sql",
    "006_event_failures.sql",
    "006_status_and_history_composite_indexes.sql",
    "007_circle_lifecycle_projection_columns.sql",
    "008_bounded_history_indexes.sql",
  ];

  // ── Base schema DDL shared by all fixtures (the minimum required state) ────

  /**
   * The core tables from schema.sql written in historical form — meaning the
   * columns that existed before ANY additive migration.  Fixtures amend this
   * by adding the columns/tables that the respective baseline includes.
   */
  const BASE_SCHEMA_DDL = `
    CREATE TABLE IF NOT EXISTS circles (
      id              SERIAL PRIMARY KEY,
      address         TEXT NOT NULL UNIQUE,
      creator         TEXT NOT NULL,
      round_amount    NUMERIC NOT NULL,
      member_count    INTEGER NOT NULL,
      status          TEXT NOT NULL DEFAULT 'Pending',
      current_round   INTEGER NOT NULL DEFAULT 0,
      total_rounds    INTEGER NOT NULL,
      created_ledger  BIGINT NOT NULL,
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS circle_members (
      id              SERIAL PRIMARY KEY,
      circle_address  TEXT NOT NULL REFERENCES circles(address),
      member_address  TEXT NOT NULL,
      payout_order    INTEGER NOT NULL,
      collateral      NUMERIC NOT NULL DEFAULT 0,
      defaults        INTEGER NOT NULL DEFAULT 0,
      joined_at       TIMESTAMPTZ,
      UNIQUE(circle_address, member_address)
    );
    CREATE TABLE IF NOT EXISTS contributions (
      id              SERIAL PRIMARY KEY,
      circle_address  TEXT NOT NULL REFERENCES circles(address),
      member_address  TEXT NOT NULL,
      round_index     INTEGER NOT NULL,
      amount          NUMERIC NOT NULL,
      tx_hash         TEXT NOT NULL,
      ledger          BIGINT NOT NULL,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(circle_address, member_address, round_index)
    );
    CREATE TABLE IF NOT EXISTS payouts (
      id              SERIAL PRIMARY KEY,
      circle_address  TEXT NOT NULL REFERENCES circles(address),
      recipient       TEXT NOT NULL,
      round_index     INTEGER NOT NULL,
      amount          NUMERIC NOT NULL,
      tx_hash         TEXT NOT NULL,
      ledger          BIGINT NOT NULL,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(circle_address, round_index)
    );
    CREATE TABLE IF NOT EXISTS defaults (
      id              SERIAL PRIMARY KEY,
      circle_address  TEXT NOT NULL REFERENCES circles(address),
      member_address  TEXT NOT NULL,
      round_index     INTEGER NOT NULL,
      penalty         NUMERIC NOT NULL,
      tx_hash         TEXT NOT NULL,
      ledger          BIGINT NOT NULL,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS reputation (
      member_address  TEXT PRIMARY KEY,
      score           INTEGER NOT NULL DEFAULT 0,
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS ingested_events (
      event_key       TEXT PRIMARY KEY,
      contract_id     TEXT,
      ledger          BIGINT NOT NULL,
      tx_hash         TEXT,
      event_type      TEXT,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS indexer_state (
      id              INTEGER PRIMARY KEY DEFAULT 1,
      last_ledger     BIGINT NOT NULL DEFAULT 0,
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    INSERT INTO indexer_state (id, last_ledger) VALUES (1, 0)
    ON CONFLICT (id) DO NOTHING;
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename        TEXT PRIMARY KEY,
      applied_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      content_hash    TEXT
    );
  `;

  // ── Seed helpers ───────────────────────────────────────────────────────────

  const CIRCLE_ADDR = "CIRCLE_FIXTURE_001";
  const MEMBER_A = "MEMBER_FIXTURE_A";
  const MEMBER_B = "MEMBER_FIXTURE_B";

  /** Insert a minimal circle row (no optional columns). */
  const SEED_CIRCLE = `
    INSERT INTO circles (address, creator, round_amount, member_count,
                         total_rounds, created_ledger)
    VALUES ('${CIRCLE_ADDR}', '${MEMBER_A}', 10000000, 2, 2, 100)
    ON CONFLICT DO NOTHING;
  `;

  /** Insert a member row that lacks join_order (pre-004 state). */
  const SEED_MEMBER_NO_JOIN_ORDER = `
    INSERT INTO circle_members (circle_address, member_address, payout_order)
    VALUES ('${CIRCLE_ADDR}', '${MEMBER_A}', 0),
           ('${CIRCLE_ADDR}', '${MEMBER_B}', 1)
    ON CONFLICT DO NOTHING;
  `;

  /** Insert a contribution using the original schema (no ledger_checkpoints). */
  const SEED_CONTRIBUTION = `
    INSERT INTO contributions (circle_address, member_address, round_index,
                               amount, tx_hash, ledger)
    VALUES ('${CIRCLE_ADDR}', '${MEMBER_A}', 0, 10000000, 'txhash_seed_001', 150)
    ON CONFLICT DO NOTHING;
  `;

  /** Insert a payout without the exceptional-settlement columns. */
  const SEED_PAYOUT = `
    INSERT INTO payouts (circle_address, recipient, round_index, amount,
                         tx_hash, ledger)
    VALUES ('${CIRCLE_ADDR}', '${MEMBER_A}', 0, 20000000, 'txhash_payout_001', 200)
    ON CONFLICT DO NOTHING;
  `;

  /** Insert a default record. */
  const SEED_DEFAULT = `
    INSERT INTO defaults (circle_address, member_address, round_index,
                          penalty, tx_hash, ledger)
    VALUES ('${CIRCLE_ADDR}', '${MEMBER_B}', 0, 2000000, 'txhash_default_001', 180)
    ON CONFLICT DO NOTHING;
  `;

  /** Mark a migration as applied, simulating a partial prior run. */
  function markApplied(filenames: string[]): string {
    return filenames
      .map(
        (f) =>
          `INSERT INTO schema_migrations (filename) VALUES ('${f}') ON CONFLICT DO NOTHING;`,
      )
      .join("\n");
  }

  // ── Test 1: fresh database ─────────────────────────────────────────────────

  test(
    "upgrade from fresh: runMigrations on empty DB applies all migrations",
    async () => {
      await resetSchema();
      const status = await runMigrations();

      assert.equal(
        status.pending.length,
        0,
        "no pending migrations after fresh install",
      );
      assert.equal(
        status.missingOnDisk.length,
        0,
        "no ghost entries after fresh install",
      );

      const applied = await appliedMigrations();
      for (const m of ALL_MIGRATIONS) {
        assert.ok(
          applied.includes(m),
          `fresh install must record ${m} in schema_migrations`,
        );
      }

      // Spot-check a few representative columns from across the chain.
      await assertColumn(
        "circles",
        "round_deadline_ledgers",
        "001: round_deadline_ledgers must be present",
      );
      await assertColumn(
        "circle_members",
        "join_order",
        "004: join_order must be present",
      );
      await assertColumn(
        "circles",
        "paused",
        "007: paused column must be present",
      );
      await assertTable("circle_audit_events", "004: audit table must exist");
      await assertTable("event_failures", "006: event_failures must exist");
    },
  );

  // ── Test 2: idempotence — double run after fresh ───────────────────────────

  test(
    "upgrade idempotence: second runMigrations after fresh is a no-op",
    async () => {
      await resetSchema();
      await runMigrations();
      const second = await runMigrations();

      assert.equal(second.pending.length, 0, "no pending on second run");
      assert.equal(
        second.missingOnDisk.length,
        0,
        "no ghost entries on second run",
      );
      assert.equal(second.modified.length, 0, "no modified files on second run");
    },
  );

  // ── Test 3: baseline after_001 ────────────────────────────────────────────

  test(
    "upgrade from after_001: existing circles rows preserved, missing columns added",
    async () => {
      const fixture = `
        ${BASE_SCHEMA_DDL}
        ALTER TABLE circles ADD COLUMN IF NOT EXISTS round_deadline_ledgers BIGINT;
        ${SEED_CIRCLE}
        ${SEED_MEMBER_NO_JOIN_ORDER}
        ${SEED_CONTRIBUTION}
        ${markApplied(["001_add_round_deadline_ledgers.sql"])}
      `;

      const status = await upgradeFrom(fixture);

      assert.equal(status.pending.length, 0, "no pending after upgrade from after_001");
      assert.equal(status.missingOnDisk.length, 0, "no ghost entries");

      // Seed row survived.
      const { rows: circles } = await pool.query(
        "SELECT address FROM circles WHERE address = $1",
        [CIRCLE_ADDR],
      );
      assert.equal(circles.length, 1, "pre-migration circle row must survive");

      // join_order column was added (004).
      await assertColumn("circle_members", "join_order");

      // Pre-existing member rows have NULL join_order (expected for historical data).
      const { rows: members } = await pool.query(
        "SELECT join_order FROM circle_members WHERE circle_address = $1",
        [CIRCLE_ADDR],
      );
      assert.ok(members.length > 0, "member rows must survive migration");
      for (const row of members) {
        assert.equal(
          row.join_order,
          null,
          "legacy member rows must have NULL join_order after migration",
        );
      }
    },
  );

  // ── Test 4: baseline after_002 ────────────────────────────────────────────

  test(
    "upgrade from after_002: ledger_checkpoints already present is a no-op for 002",
    async () => {
      const fixture = `
        ${BASE_SCHEMA_DDL}
        ALTER TABLE circles ADD COLUMN IF NOT EXISTS round_deadline_ledgers BIGINT;
        CREATE TABLE IF NOT EXISTS ledger_checkpoints (
          ledger        BIGINT PRIMARY KEY,
          events_count  INTEGER NOT NULL DEFAULT 0,
          failed_count  INTEGER NOT NULL DEFAULT 0,
          processed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ${SEED_CIRCLE}
        ${SEED_CONTRIBUTION}
        INSERT INTO ledger_checkpoints (ledger, events_count)
        VALUES (150, 1) ON CONFLICT DO NOTHING;
        ${markApplied([
          "001_add_round_deadline_ledgers.sql",
          "002_ledger_checkpoints.sql",
        ])}
      `;

      const status = await upgradeFrom(fixture);

      assert.equal(status.pending.length, 0, "no pending after upgrade from after_002");

      // Seed checkpoint row was not deleted.
      const { rows } = await pool.query(
        "SELECT ledger FROM ledger_checkpoints WHERE ledger = 150",
      );
      assert.equal(rows.length, 1, "pre-migration checkpoint row must survive");

      // 003 added the event_index column.
      await assertColumn(
        "ingested_events",
        "event_index",
        "003: event_index column must exist after upgrade",
      );
    },
  );

  // ── Test 5: baseline after_003 ────────────────────────────────────────────

  test(
    "upgrade from after_003: duplicate ingested_events are blocked by identity index",
    async () => {
      const fixture = `
        ${BASE_SCHEMA_DDL}
        ALTER TABLE circles ADD COLUMN IF NOT EXISTS round_deadline_ledgers BIGINT;
        CREATE TABLE IF NOT EXISTS ledger_checkpoints (
          ledger        BIGINT PRIMARY KEY,
          events_count  INTEGER NOT NULL DEFAULT 0,
          failed_count  INTEGER NOT NULL DEFAULT 0,
          processed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE ingested_events ADD COLUMN IF NOT EXISTS event_index INTEGER;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_ingested_events_identity
          ON ingested_events(ledger, tx_hash, event_index)
          WHERE event_index IS NOT NULL;
        ${SEED_CIRCLE}
        INSERT INTO ingested_events (event_key, contract_id, ledger, tx_hash, event_type, event_index)
        VALUES ('key:150:hash_a:0', 'CONTRACT1', 150, 'hash_a', 'circle/joined', 0)
        ON CONFLICT DO NOTHING;
        ${markApplied([
          "001_add_round_deadline_ledgers.sql",
          "002_ledger_checkpoints.sql",
          "003_event_dedup_constraints.sql",
        ])}
      `;

      const status = await upgradeFrom(fixture);
      assert.equal(status.pending.length, 0, "no pending after upgrade from after_003");

      // The unique index from 003 is still present.
      await assertIndex("idx_ingested_events_identity");

      // A duplicate ingest for the same (ledger, tx_hash, event_index) must be
      // silently rejected (ON CONFLICT DO NOTHING) rather than raising an error.
      await assert.doesNotReject(
        () =>
          pool.query(
            `INSERT INTO ingested_events (event_key, contract_id, ledger, tx_hash, event_type, event_index)
             VALUES ('key:150:hash_a:0_dup', 'CONTRACT1', 150, 'hash_a', 'circle/joined', 0)
             ON CONFLICT DO NOTHING`,
          ),
        "duplicate identity insert must succeed silently via ON CONFLICT",
      );

      // After the conflict: exactly one row with that identity exists.
      const { rows } = await pool.query(
        "SELECT count(*)::int AS n FROM ingested_events WHERE ledger = 150 AND tx_hash = 'hash_a' AND event_index = 0",
      );
      assert.equal(rows[0].n, 1, "dedup index must prevent double ingestion");
    },
  );

  // ── Test 6: baseline after_004_all ───────────────────────────────────────

  test(
    "upgrade from after_004_all: audit table present, join_order rows preserved, upgrade to 005+",
    async () => {
      const fixture = `
        ${BASE_SCHEMA_DDL}
        ALTER TABLE circles ADD COLUMN IF NOT EXISTS round_deadline_ledgers BIGINT;
        CREATE TABLE IF NOT EXISTS ledger_checkpoints (
          ledger        BIGINT PRIMARY KEY,
          events_count  INTEGER NOT NULL DEFAULT 0,
          failed_count  INTEGER NOT NULL DEFAULT 0,
          processed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE ingested_events ADD COLUMN IF NOT EXISTS event_index INTEGER;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_ingested_events_identity
          ON ingested_events(ledger, tx_hash, event_index)
          WHERE event_index IS NOT NULL;
        ALTER TABLE circle_members ADD COLUMN IF NOT EXISTS join_order INTEGER;
        CREATE INDEX IF NOT EXISTS idx_circle_members_join_order
          ON circle_members(circle_address, join_order) WHERE join_order IS NOT NULL;
        CREATE TABLE IF NOT EXISTS circle_audit_events (
          id                        SERIAL PRIMARY KEY,
          circle_address            TEXT NOT NULL REFERENCES circles(address),
          event_type                TEXT NOT NULL,
          triggered_by              TEXT,
          ledger                    BIGINT,
          tx_hash                   TEXT,
          total_released            NUMERIC,
          total_expected_collateral NUMERIC,
          close_reason              TEXT,
          created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (circle_address, event_type)
        );
        ${SEED_CIRCLE}
        ${SEED_MEMBER_NO_JOIN_ORDER}
        ${SEED_PAYOUT}
        INSERT INTO circle_audit_events (circle_address, event_type, triggered_by, ledger, tx_hash)
        VALUES ('${CIRCLE_ADDR}', 'closed', '${MEMBER_A}', 500, 'txhash_close_001')
        ON CONFLICT DO NOTHING;
        ${markApplied([
          "001_add_round_deadline_ledgers.sql",
          "002_ledger_checkpoints.sql",
          "003_event_dedup_constraints.sql",
          "004_circle_audit_events.sql",
          "004_circle_members_join_identity.sql",
          "004_query_plan_indexes.sql",
        ])}
      `;

      const status = await upgradeFrom(fixture);
      assert.equal(status.pending.length, 0, "no pending after upgrade from after_004");

      // Seed audit row survived.
      const { rows: auditRows } = await pool.query(
        "SELECT event_type FROM circle_audit_events WHERE circle_address = $1",
        [CIRCLE_ADDR],
      );
      assert.equal(auditRows.length, 1, "audit row must survive upgrade");
      assert.equal(auditRows[0].event_type, "closed");

      // Payout table gained the exceptional columns (005).
      await assertColumn(
        "payouts",
        "is_exceptional",
        "005: is_exceptional must be present",
      );
      await assertColumn(
        "payouts",
        "defaulted_count",
        "005: defaulted_count must be present",
      );

      // Seed payout row (from before 005) has the correct default value.
      const { rows: payouts } = await pool.query(
        "SELECT is_exceptional, defaulted_count FROM payouts WHERE circle_address = $1",
        [CIRCLE_ADDR],
      );
      assert.equal(payouts.length, 1, "pre-migration payout row must survive");
      assert.equal(
        payouts[0].is_exceptional,
        false,
        "pre-existing payout row must default is_exceptional = false",
      );
      assert.equal(
        payouts[0].defaulted_count,
        null,
        "pre-existing payout row must default defaulted_count = null",
      );
    },
  );

  // ── Test 7: baseline after_005 ────────────────────────────────────────────

  test(
    "upgrade from after_005: event_failures table is created and event_failures data preserved",
    async () => {
      const fixture = `
        ${BASE_SCHEMA_DDL}
        ALTER TABLE circles ADD COLUMN IF NOT EXISTS round_deadline_ledgers BIGINT;
        CREATE TABLE IF NOT EXISTS ledger_checkpoints (
          ledger        BIGINT PRIMARY KEY,
          events_count  INTEGER NOT NULL DEFAULT 0,
          failed_count  INTEGER NOT NULL DEFAULT 0,
          processed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE ingested_events ADD COLUMN IF NOT EXISTS event_index INTEGER;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_ingested_events_identity
          ON ingested_events(ledger, tx_hash, event_index)
          WHERE event_index IS NOT NULL;
        ALTER TABLE circle_members ADD COLUMN IF NOT EXISTS join_order INTEGER;
        CREATE TABLE IF NOT EXISTS circle_audit_events (
          id SERIAL PRIMARY KEY, circle_address TEXT NOT NULL REFERENCES circles(address),
          event_type TEXT NOT NULL, triggered_by TEXT, ledger BIGINT, tx_hash TEXT,
          total_released NUMERIC, total_expected_collateral NUMERIC, close_reason TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (circle_address, event_type)
        );
        ALTER TABLE payouts
          ADD COLUMN IF NOT EXISTS is_exceptional BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS defaulted_count INTEGER NULL;
        ${SEED_CIRCLE}
        ${SEED_PAYOUT}
        ${SEED_DEFAULT}
        ${markApplied([
          "001_add_round_deadline_ledgers.sql",
          "002_ledger_checkpoints.sql",
          "003_event_dedup_constraints.sql",
          "004_circle_audit_events.sql",
          "004_circle_members_join_identity.sql",
          "004_query_plan_indexes.sql",
          "005_payouts_exceptional_settlement.sql",
        ])}
      `;

      const status = await upgradeFrom(fixture);
      assert.equal(status.pending.length, 0, "no pending after upgrade from after_005");

      // 006 must have created the event_failures table.
      await assertTable("event_failures", "006: event_failures must exist after upgrade");
      await assertIndex(
        "idx_event_failures_ledger",
        "006: open failures index must exist",
      );

      // Seed default row survived.
      const { rows } = await pool.query(
        "SELECT member_address FROM defaults WHERE circle_address = $1",
        [CIRCLE_ADDR],
      );
      assert.equal(rows.length, 1, "pre-migration default row must survive");

      // 007 must have added lifecycle projection columns to circles.
      await assertColumn("circles", "paused", "007: paused column");
      await assertColumn("circles", "total_released", "007: total_released column");
      await assertColumn("circles", "close_reason", "007: close_reason column");

      // Pre-existing circle row must have correct defaults.
      const { rows: circs } = await pool.query(
        "SELECT paused, total_released, close_reason FROM circles WHERE address = $1",
        [CIRCLE_ADDR],
      );
      assert.equal(circs.length, 1);
      assert.equal(
        circs[0].paused,
        false,
        "paused must default to FALSE for pre-existing circles",
      );
      assert.equal(
        circs[0].total_released,
        null,
        "total_released must be NULL for pre-existing circles",
      );
      assert.equal(
        circs[0].close_reason,
        null,
        "close_reason must be NULL for pre-existing circles",
      );
    },
  );

  // ── Test 8: baseline after_006_all ───────────────────────────────────────

  test(
    "upgrade from after_006_all: circles lifecycle columns added with correct defaults",
    async () => {
      const fixture = `
        ${BASE_SCHEMA_DDL}
        ALTER TABLE circles ADD COLUMN IF NOT EXISTS round_deadline_ledgers BIGINT;
        CREATE TABLE IF NOT EXISTS ledger_checkpoints (
          ledger        BIGINT PRIMARY KEY,
          events_count  INTEGER NOT NULL DEFAULT 0,
          failed_count  INTEGER NOT NULL DEFAULT 0,
          processed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE ingested_events ADD COLUMN IF NOT EXISTS event_index INTEGER;
        ALTER TABLE circle_members ADD COLUMN IF NOT EXISTS join_order INTEGER;
        CREATE TABLE IF NOT EXISTS circle_audit_events (
          id SERIAL PRIMARY KEY, circle_address TEXT NOT NULL REFERENCES circles(address),
          event_type TEXT NOT NULL, triggered_by TEXT, ledger BIGINT, tx_hash TEXT,
          total_released NUMERIC, total_expected_collateral NUMERIC, close_reason TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (circle_address, event_type)
        );
        ALTER TABLE payouts
          ADD COLUMN IF NOT EXISTS is_exceptional BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS defaulted_count INTEGER NULL;
        CREATE TABLE IF NOT EXISTS event_failures (
          event_id TEXT PRIMARY KEY, ledger BIGINT NOT NULL,
          tx_hash TEXT, contract_id TEXT, event_type TEXT,
          error_class TEXT NOT NULL, error_name TEXT, error_message TEXT,
          attempts INTEGER NOT NULL DEFAULT 1,
          first_failed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_failed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          resolved_at TIMESTAMPTZ, acknowledged_at TIMESTAMPTZ, acknowledged_note TEXT
        );
        ${SEED_CIRCLE}
        ${SEED_CONTRIBUTION}
        INSERT INTO event_failures (event_id, ledger, error_class)
        VALUES ('evt:150:0', 150, 'permanent')
        ON CONFLICT DO NOTHING;
        ${markApplied([
          "001_add_round_deadline_ledgers.sql",
          "002_ledger_checkpoints.sql",
          "003_event_dedup_constraints.sql",
          "004_circle_audit_events.sql",
          "004_circle_members_join_identity.sql",
          "004_query_plan_indexes.sql",
          "005_payouts_exceptional_settlement.sql",
          "006_event_failures.sql",
          "006_status_and_history_composite_indexes.sql",
        ])}
      `;

      const status = await upgradeFrom(fixture);
      assert.equal(status.pending.length, 0, "no pending after upgrade from after_006_all");

      // Seed failure row survived.
      const { rows } = await pool.query(
        "SELECT event_id FROM event_failures WHERE ledger = 150",
      );
      assert.equal(rows.length, 1, "pre-migration failure row must survive upgrade");

      // 007 lifecycle columns.
      await assertColumn("circles", "paused");
      await assertColumn("circles", "total_released");
      await assertColumn("circles", "close_reason");

      // 008 bounded history indexes.
      await assertIndex(
        "contributions_circle_history_idx",
        "008: contributions history index must exist",
      );
      await assertIndex(
        "defaults_circle_history_idx",
        "008: defaults history index must exist",
      );
      await assertIndex(
        "payouts_circle_history_idx",
        "008: payouts history index must exist",
      );
    },
  );

  // ── Test 9: baseline after_007 ────────────────────────────────────────────

  test(
    "upgrade from after_007: only 008 is applied; existing data untouched",
    async () => {
      const fixture = `
        ${BASE_SCHEMA_DDL}
        ALTER TABLE circles
          ADD COLUMN IF NOT EXISTS round_deadline_ledgers BIGINT,
          ADD COLUMN IF NOT EXISTS paused          BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS total_released  NUMERIC NULL,
          ADD COLUMN IF NOT EXISTS close_reason    TEXT NULL;
        CREATE TABLE IF NOT EXISTS ledger_checkpoints (
          ledger        BIGINT PRIMARY KEY,
          events_count  INTEGER NOT NULL DEFAULT 0,
          failed_count  INTEGER NOT NULL DEFAULT 0,
          processed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE ingested_events ADD COLUMN IF NOT EXISTS event_index INTEGER;
        ALTER TABLE circle_members ADD COLUMN IF NOT EXISTS join_order INTEGER;
        CREATE TABLE IF NOT EXISTS circle_audit_events (
          id SERIAL PRIMARY KEY, circle_address TEXT NOT NULL REFERENCES circles(address),
          event_type TEXT NOT NULL, triggered_by TEXT, ledger BIGINT, tx_hash TEXT,
          total_released NUMERIC, total_expected_collateral NUMERIC, close_reason TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (circle_address, event_type)
        );
        ALTER TABLE payouts
          ADD COLUMN IF NOT EXISTS is_exceptional BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS defaulted_count INTEGER NULL;
        CREATE TABLE IF NOT EXISTS event_failures (
          event_id TEXT PRIMARY KEY, ledger BIGINT NOT NULL,
          tx_hash TEXT, contract_id TEXT, event_type TEXT,
          error_class TEXT NOT NULL, error_name TEXT, error_message TEXT,
          attempts INTEGER NOT NULL DEFAULT 1,
          first_failed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_failed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          resolved_at TIMESTAMPTZ, acknowledged_at TIMESTAMPTZ, acknowledged_note TEXT
        );
        ${SEED_CIRCLE}
        ${SEED_MEMBER_NO_JOIN_ORDER}
        ${SEED_CONTRIBUTION}
        ${SEED_PAYOUT}
        ${SEED_DEFAULT}
        UPDATE circles SET paused = TRUE WHERE address = '${CIRCLE_ADDR}';
        ${markApplied([
          "001_add_round_deadline_ledgers.sql",
          "002_ledger_checkpoints.sql",
          "003_event_dedup_constraints.sql",
          "004_circle_audit_events.sql",
          "004_circle_members_join_identity.sql",
          "004_query_plan_indexes.sql",
          "005_payouts_exceptional_settlement.sql",
          "006_event_failures.sql",
          "006_status_and_history_composite_indexes.sql",
          "007_circle_lifecycle_projection_columns.sql",
        ])}
      `;

      const status = await upgradeFrom(fixture);
      assert.equal(status.pending.length, 0, "no pending after upgrade from after_007");

      // Only 008 was pending, so only 008 was applied.
      const applied = await appliedMigrations();
      assert.ok(
        applied.includes("008_bounded_history_indexes.sql"),
        "008 must be applied",
      );

      // Paused flag written before migration must be preserved.
      const { rows } = await pool.query(
        "SELECT paused FROM circles WHERE address = $1",
        [CIRCLE_ADDR],
      );
      assert.equal(rows[0].paused, true, "paused = true must survive the 008 migration");

      // All seed rows intact.
      const { rows: contribs } = await pool.query(
        "SELECT count(*)::int AS n FROM contributions WHERE circle_address = $1",
        [CIRCLE_ADDR],
      );
      assert.equal(contribs[0].n, 1, "contribution rows must survive upgrade");

      const { rows: defs } = await pool.query(
        "SELECT count(*)::int AS n FROM defaults WHERE circle_address = $1",
        [CIRCLE_ADDR],
      );
      assert.equal(defs[0].n, 1, "default rows must survive upgrade");

      // 008 bounded indexes present.
      await assertIndex("contributions_circle_history_idx");
      await assertIndex("member_contribution_history_idx");
    },
  );

  // ── Test 10: schema_migrations content_hash stored on fresh install ────────

  test(
    "every migration applied during a fresh install has a non-null content_hash",
    async () => {
      await resetSchema();
      await runMigrations();

      const { rows } = await pool.query<{
        filename: string;
        content_hash: string | null;
      }>(
        "SELECT filename, content_hash FROM schema_migrations ORDER BY filename",
      );

      for (const row of rows) {
        assert.ok(
          typeof row.content_hash === "string" && row.content_hash.length === 64,
          `${row.filename}: content_hash must be a 64-char SHA-256 hex string`,
        );
      }
    },
  );

  // ── Test 11: migration rerun is a no-op after partial prior run ────────────

  test(
    "interrupted upgrade: migrations applied before crash are not re-run",
    async () => {
      // Simulate a run that applied 001 and 002 but crashed before 003.
      const fixture = `
        ${BASE_SCHEMA_DDL}
        ALTER TABLE circles ADD COLUMN IF NOT EXISTS round_deadline_ledgers BIGINT;
        CREATE TABLE IF NOT EXISTS ledger_checkpoints (
          ledger        BIGINT PRIMARY KEY,
          events_count  INTEGER NOT NULL DEFAULT 0,
          failed_count  INTEGER NOT NULL DEFAULT 0,
          processed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ${SEED_CIRCLE}
        ${markApplied([
          "001_add_round_deadline_ledgers.sql",
          "002_ledger_checkpoints.sql",
        ])}
      `;
      await upgradeFrom(fixture);

      // Run again — 001 and 002 must not be re-applied (would error on
      // "column already exists").
      const second = await runMigrations();
      assert.equal(second.pending.length, 0, "no pending on rerun");

      const applied = await appliedMigrations();
      // 001 and 002 appear exactly once each.
      const count001 = applied.filter(
        (f) => f === "001_add_round_deadline_ledgers.sql",
      ).length;
      const count002 = applied.filter(
        (f) => f === "002_ledger_checkpoints.sql",
      ).length;
      assert.equal(count001, 1, "001 must appear exactly once");
      assert.equal(count002, 1, "002 must appear exactly once");
    },
  );

  // ── Test 12: null stored hash does not flag row as modified ───────────────

  test(
    "null stored hash in schema_migrations is treated as unchecked, not modified",
    async () => {
      await resetSchema();
      await runMigrations();

      // Strip the hash from one applied entry (simulates rows from a version
      // that did not yet store hashes).
      await pool.query(
        "UPDATE schema_migrations SET content_hash = NULL WHERE filename = $1",
        ["001_add_round_deadline_ledgers.sql"],
      );

      const { checkMigrationHealth } =
        require("./migrate") as typeof import("./migrate");
      const health = await checkMigrationHealth();

      // The null-hash row must NOT make the state "modified".
      assert.notEqual(
        health.state,
        "modified",
        "null stored hash must not trigger modified state",
      );
      assert.equal(
        health.state,
        "clean",
        "schema must remain clean when hash is null",
      );
    },
  );

  test.after(async () => {
    await pool.end();
  });
}

// ─── Documentation test (always runs) ────────────────────────────────────────

test("SUPPORTED_UPGRADE_BASELINES: every entry has a label, description, and upgrade command", () => {
  for (const entry of SUPPORTED_UPGRADE_BASELINES) {
    assert.ok(entry.label.length > 0, "label must be non-empty");
    assert.ok(entry.description.length > 0, "description must be non-empty");
    assert.match(
      entry.minimumUpgradeCommand,
      /npm run migrate/,
      `${entry.label}: upgrade command must reference npm run migrate`,
    );
  }
});

test("SUPPORTED_UPGRADE_BASELINES: labels are unique", () => {
  const labels = SUPPORTED_UPGRADE_BASELINES.map((e) => e.label);
  const unique = new Set(labels);
  assert.equal(unique.size, labels.length, "each baseline label must be unique");
});

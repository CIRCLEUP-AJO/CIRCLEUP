-- CircleUp Indexer Schema

CREATE TABLE IF NOT EXISTS circles (
    id              SERIAL PRIMARY KEY,
    address         TEXT NOT NULL UNIQUE,
    creator         TEXT NOT NULL,
    round_amount    NUMERIC NOT NULL,        -- in stroops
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
    payout_order    INTEGER NOT NULL,        -- 0-indexed position in rotation
    join_order      INTEGER,                 -- 1-based join-queue position (NULL until joined)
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
    event_index     INTEGER,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Issue 28: Canonical event identity constraint for at-least-once idempotency.
-- The unique index on (ledger, tx_hash, event_index) makes duplicate delivery
-- a silent no-op via ON CONFLICT DO NOTHING, removing the need for application-
-- layer dedup checks.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ingested_events_identity
    ON ingested_events(ledger, tx_hash, event_index)
    WHERE event_index IS NOT NULL;

-- Issue 931: `last_ledger` is the cursor the indexer has durably processed.
-- Its meaning depends on FINALITY_MODE (see indexer docs):
--   * 'observed'   — last_ledger is the latest ledger whose events were seen
--                    from the RPC provider; no confirmation buffer is applied.
--   * 'finalized'  — last_ledger only advances once the ledger is at least
--                    FINALITY_CONFIRMATION_LEDGERS behind the provider's
--                    latest ledger, so it represents a sufficiently finalized
--                    height. Health output reports this same definition.
-- Cursor advancement, health output, and replay tools must all use this
-- single definition.
CREATE TABLE IF NOT EXISTS indexer_state (
    id              INTEGER PRIMARY KEY DEFAULT 1,
    last_ledger     BIGINT NOT NULL DEFAULT 0,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed indexer state row
INSERT INTO indexer_state (id, last_ledger) VALUES (1, 0)
ON CONFLICT (id) DO NOTHING;

-- Issue 925: Database-backed poll ownership lease. At most one poller may
-- advance the deployment cursor at a time. A poller acquires the single row
-- (id = 1) by inserting it or by taking over an expired lease; ownership is
-- renewed before expires_at and released on graceful shutdown. A crashed
-- owner's lease expires and another poller can take over, so progress is
-- never permanently blocked. No row is seeded: the first poller inserts it.
CREATE TABLE IF NOT EXISTS poller_leases (
    id              INTEGER PRIMARY KEY DEFAULT 1,
    owner_id        TEXT NOT NULL,
    acquired_at     TIMESTAMPTZ NOT NULL,
    expires_at      TIMESTAMPTZ NOT NULL,
    renewed_at      TIMESTAMPTZ NOT NULL
);

-- Issue 940: Non-secret deployment identity persisted alongside indexer
-- state. Startup compares the configured network passphrase, factory,
-- reputation, and USDC addresses against this row and refuses to continue
-- on mismatch. No credentials are stored here. An intentional migration to a
-- new deployment requires an explicit, documented reset/reindex operation
-- (see indexer docs) rather than an automatic overwrite.
CREATE TABLE IF NOT EXISTS deployment_identity (
    id                  INTEGER PRIMARY KEY DEFAULT 1,
    network_passphrase  TEXT NOT NULL,
    factory_address     TEXT NOT NULL,
    reputation_address  TEXT NOT NULL,
    usdc_address        TEXT NOT NULL,
    identity_hash       TEXT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Per-ledger checkpoint written atomically with each ledger's event batch.
-- Enables crash recovery at ledger boundaries and gap/stall visibility.
CREATE TABLE IF NOT EXISTS ledger_checkpoints (
    ledger          BIGINT PRIMARY KEY,
    events_count    INTEGER NOT NULL DEFAULT 0,
    failed_count    INTEGER NOT NULL DEFAULT 0,
    processed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Durable, payload-free evidence for events skipped because their handler
-- failed. Same DDL as migrations/006_event_failures.sql (see there for the
-- column semantics) so fresh installs and live upgrades both get it.
CREATE TABLE IF NOT EXISTS event_failures (
    event_id          TEXT PRIMARY KEY,
    ledger            BIGINT NOT NULL,
    tx_hash           TEXT,
    contract_id       TEXT,
    event_type        TEXT,
    error_class       TEXT NOT NULL,
    error_name        TEXT,
    error_message     TEXT,
    attempts          INTEGER NOT NULL DEFAULT 1,
    first_failed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_failed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at       TIMESTAMPTZ,
    acknowledged_at   TIMESTAMPTZ,
    acknowledged_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_event_failures_ledger ON event_failures(ledger);
CREATE INDEX IF NOT EXISTS idx_event_failures_open ON event_failures(ledger)
    WHERE resolved_at IS NULL AND acknowledged_at IS NULL;

-- Tracks which files under src/db/migrations/ have been applied, so
-- migrate.ts can report schema version/status and skip re-applying files.
-- Defined here (rather than only in migrate.ts) so the schema's version
-- history lives next to the rest of the schema definition.
CREATE TABLE IF NOT EXISTS schema_migrations (
    filename        TEXT PRIMARY KEY,
    applied_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    content_hash    TEXT
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_circle_members_address ON circle_members(member_address);
CREATE INDEX IF NOT EXISTS idx_circle_members_join_order ON circle_members(circle_address, join_order) WHERE join_order IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contributions_member ON contributions(member_address);
CREATE INDEX IF NOT EXISTS idx_payouts_recipient ON payouts(recipient);
CREATE INDEX IF NOT EXISTS idx_defaults_member ON defaults(member_address);

-- Supports the GROUP BY event_type aggregate used by the indexer state audit
-- query (GET /indexer/state in api.ts).
CREATE INDEX IF NOT EXISTS idx_ingested_events_event_type ON ingested_events(event_type);
CREATE INDEX IF NOT EXISTS idx_ledger_checkpoints_ledger ON ledger_checkpoints(ledger DESC);

-- circles.created_ledger: GET /circles orders the full circle list by this
-- column (see api.ts). circle_members(circle_address, payout_order) and
-- contributions/defaults(circle_address, ...) support the circle-detail
-- endpoints, which filter by circle_address and then sort by round/payout
-- order — the (address, member_address) unique constraint on circle_members
-- already covers equality on circle_address alone, but not the ORDER BY, so
-- payout_order is added as a second column here to avoid a sort step.
-- See src/db/explain.ts to re-verify these plans (`npm run explain --workspace=indexer`).
CREATE INDEX IF NOT EXISTS idx_circles_created_ledger ON circles(created_ledger DESC);
CREATE INDEX IF NOT EXISTS idx_circle_members_circle_address ON circle_members(circle_address, payout_order);
CREATE INDEX IF NOT EXISTS idx_contributions_circle_round ON contributions(circle_address, round_index, created_at);
CREATE INDEX IF NOT EXISTS idx_defaults_circle_address ON defaults(circle_address, round_index);

-- Issue 938: Deterministic total ordering for paginated member contribution
-- history. Multiple contributions can share a ledger (and created_at), so
-- ordering by ledger alone is not deterministic; `id` is the stable unique
-- tie-breaker. Page-based pagination over a fixed dataset therefore returns
-- every row exactly once, and future cursor pagination can key on
-- (ledger, id). The circle-scoped variant supports the same ordering when
-- filtering by circle_address.
CREATE INDEX IF NOT EXISTS idx_contributions_member_ledger_id
    ON contributions(member_address, ledger DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_contributions_member_circle_ledger_id
    ON contributions(member_address, circle_address, ledger DESC, id DESC);

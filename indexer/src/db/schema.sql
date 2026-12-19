-- CircleUp Indexer Schema

-- Issue 86: Deployment identity metadata.
--
-- The indexer is a single-deployment process: one database belongs to exactly
-- one (network, contract set) deployment. This table records that identity so
-- startup can refuse to run against a database that was initialized for a
-- different network or contract set, instead of silently mixing rows from two
-- deployments in the same database.
--
-- The single-row constraint (id = 1) makes the identity unambiguous; the
-- deployment_key is a stable digest of the network passphrase plus the sorted
-- configured contract address set, and is carried on every event/circle row so
-- uniqueness constraints and queries are explicitly scoped to the deployment.
CREATE TABLE IF NOT EXISTS deployment_identity (
    id                  INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    network             TEXT NOT NULL,          -- e.g. 'testnet', 'mainnet', 'futurenet'
    network_passphrase  TEXT NOT NULL,          -- Stellar network passphrase
    contract_ids        TEXT[] NOT NULL,        -- sorted configured contract address set
    deployment_key      TEXT NOT NULL,          -- digest of passphrase + sorted contract_ids
    initialized_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS circles (
    id              SERIAL PRIMARY KEY,
    deployment_key  TEXT NOT NULL,
    address         TEXT NOT NULL,
    creator         TEXT NOT NULL,
    round_amount    NUMERIC NOT NULL,        -- in stroops
    member_count    INTEGER NOT NULL,
    status          TEXT NOT NULL DEFAULT 'Pending',
    current_round   INTEGER NOT NULL DEFAULT 0,
    total_rounds    INTEGER NOT NULL,
    created_ledger  BIGINT NOT NULL,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(deployment_key, address)
);

CREATE TABLE IF NOT EXISTS circle_members (
    id              SERIAL PRIMARY KEY,
    deployment_key  TEXT NOT NULL,
    circle_address  TEXT NOT NULL,
    member_address  TEXT NOT NULL,
    payout_order    INTEGER NOT NULL,        -- 0-indexed position in rotation
    join_order      INTEGER,                 -- 1-based join-queue position (NULL until joined)
    collateral      NUMERIC NOT NULL DEFAULT 0,
    defaults        INTEGER NOT NULL DEFAULT 0,
    joined_at       TIMESTAMPTZ,
    UNIQUE(deployment_key, circle_address, member_address),
    FOREIGN KEY (deployment_key, circle_address)
        REFERENCES circles(deployment_key, address)
);

CREATE TABLE IF NOT EXISTS contributions (
    id              SERIAL PRIMARY KEY,
    deployment_key  TEXT NOT NULL,
    circle_address  TEXT NOT NULL,
    member_address  TEXT NOT NULL,
    round_index     INTEGER NOT NULL,
    amount          NUMERIC NOT NULL,
    tx_hash         TEXT NOT NULL,
    ledger          BIGINT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(deployment_key, circle_address, member_address, round_index),
    FOREIGN KEY (deployment_key, circle_address)
        REFERENCES circles(deployment_key, address)
);

CREATE TABLE IF NOT EXISTS payouts (
    id              SERIAL PRIMARY KEY,
    deployment_key  TEXT NOT NULL,
    circle_address  TEXT NOT NULL,
    recipient       TEXT NOT NULL,
    round_index     INTEGER NOT NULL,
    amount          NUMERIC NOT NULL,
    tx_hash         TEXT NOT NULL,
    ledger          BIGINT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(deployment_key, circle_address, round_index),
    FOREIGN KEY (deployment_key, circle_address)
        REFERENCES circles(deployment_key, address)
);

CREATE TABLE IF NOT EXISTS defaults (
    id              SERIAL PRIMARY KEY,
    deployment_key  TEXT NOT NULL,
    circle_address  TEXT NOT NULL,
    member_address  TEXT NOT NULL,
    round_index     INTEGER NOT NULL,
    penalty         NUMERIC NOT NULL,
    tx_hash         TEXT NOT NULL,
    ledger          BIGINT NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (deployment_key, circle_address)
        REFERENCES circles(deployment_key, address)
);

CREATE TABLE IF NOT EXISTS reputation (
    deployment_key  TEXT NOT NULL,
    member_address  TEXT NOT NULL,
    score           INTEGER NOT NULL DEFAULT 0,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (deployment_key, member_address)
);

CREATE TABLE IF NOT EXISTS ingested_events (
<<<<<<< HEAD
    deployment_key  TEXT NOT NULL,
    event_key       TEXT NOT NULL,
=======
    event_key       TEXT PRIMARY KEY,
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
    contract_id     TEXT,
    ledger          BIGINT NOT NULL,
    tx_hash         TEXT,
    event_type      TEXT,
    event_index     INTEGER,
<<<<<<< HEAD
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (deployment_key, event_key)
);

-- Issue 28: Canonical event identity constraint for at-least-once idempotency.
-- The unique index on (deployment_key, ledger, tx_hash, event_index) makes
-- duplicate delivery a silent no-op via ON CONFLICT DO NOTHING, removing the
-- need for application-layer dedup checks. Scoped by deployment_key so rows
-- from distinct deployments can never collide or be merged.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ingested_events_identity
    ON ingested_events(deployment_key, ledger, tx_hash, event_index)
=======
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Issue 28: Canonical event identity constraint for at-least-once idempotency.
-- The unique index on (ledger, tx_hash, event_index) makes duplicate delivery
-- a silent no-op via ON CONFLICT DO NOTHING, removing the need for application-
-- layer dedup checks.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ingested_events_identity
    ON ingested_events(ledger, tx_hash, event_index)
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
    WHERE event_index IS NOT NULL;

CREATE TABLE IF NOT EXISTS indexer_state (
    id              INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    deployment_key  TEXT NOT NULL,
    last_ledger     BIGINT NOT NULL DEFAULT 0,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed indexer state row. deployment_key is filled in by the startup identity
-- guard (see deployment_identity); the placeholder keeps fresh installs valid
-- until the guard runs.
INSERT INTO indexer_state (id, deployment_key, last_ledger) VALUES (1, '', 0)
ON CONFLICT (id) DO NOTHING;

-- Per-ledger checkpoint written atomically with each ledger's event batch.
-- Enables crash recovery at ledger boundaries and gap/stall visibility.
CREATE TABLE IF NOT EXISTS ledger_checkpoints (
<<<<<<< HEAD
    deployment_key  TEXT NOT NULL,
    ledger          BIGINT NOT NULL,
    events_count    INTEGER NOT NULL DEFAULT 0,
    failed_count    INTEGER NOT NULL DEFAULT 0,
    processed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (deployment_key, ledger)
=======
    ledger          BIGINT PRIMARY KEY,
    events_count    INTEGER NOT NULL DEFAULT 0,
    failed_count    INTEGER NOT NULL DEFAULT 0,
    processed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
);

-- Durable, payload-free evidence for events skipped because their handler
-- failed. Same DDL as migrations/006_event_failures.sql (see there for the
-- column semantics) so fresh installs and live upgrades both get it.
CREATE TABLE IF NOT EXISTS event_failures (
<<<<<<< HEAD
    deployment_key    TEXT NOT NULL,
    event_id          TEXT NOT NULL,
=======
    event_id          TEXT PRIMARY KEY,
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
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
<<<<<<< HEAD
    acknowledged_note TEXT,
    PRIMARY KEY (deployment_key, event_id)
);
CREATE INDEX IF NOT EXISTS idx_event_failures_ledger ON event_failures(deployment_key, ledger);
CREATE INDEX IF NOT EXISTS idx_event_failures_open ON event_failures(deployment_key, ledger)
=======
    acknowledged_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_event_failures_ledger ON event_failures(ledger);
CREATE INDEX IF NOT EXISTS idx_event_failures_open ON event_failures(ledger)
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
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
<<<<<<< HEAD
CREATE INDEX IF NOT EXISTS idx_circle_members_address ON circle_members(deployment_key, member_address);
CREATE INDEX IF NOT EXISTS idx_circle_members_join_order ON circle_members(deployment_key, circle_address, join_order) WHERE join_order IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contributions_member ON contributions(deployment_key, member_address);
CREATE INDEX IF NOT EXISTS idx_payouts_recipient ON payouts(deployment_key, recipient);
CREATE INDEX IF NOT EXISTS idx_defaults_member ON defaults(deployment_key, member_address);

-- Supports the GROUP BY event_type aggregate used by the indexer state audit
-- query (GET /indexer/state in api.ts).
CREATE INDEX IF NOT EXISTS idx_ingested_events_event_type ON ingested_events(deployment_key, event_type);
CREATE INDEX IF NOT EXISTS idx_ledger_checkpoints_ledger ON ledger_checkpoints(deployment_key, ledger DESC);
=======
CREATE INDEX IF NOT EXISTS idx_circle_members_address ON circle_members(member_address);
CREATE INDEX IF NOT EXISTS idx_circle_members_join_order ON circle_members(circle_address, join_order) WHERE join_order IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contributions_member ON contributions(member_address);
CREATE INDEX IF NOT EXISTS idx_payouts_recipient ON payouts(recipient);
CREATE INDEX IF NOT EXISTS idx_defaults_member ON defaults(member_address);

-- Supports the GROUP BY event_type aggregate used by the indexer state audit
-- query (GET /indexer/state in api.ts).
CREATE INDEX IF NOT EXISTS idx_ingested_events_event_type ON ingested_events(event_type);
CREATE INDEX IF NOT EXISTS idx_ledger_checkpoints_ledger ON ledger_checkpoints(ledger DESC);
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

-- circles.created_ledger: GET /circles orders the full circle list by this
-- column (see api.ts). circle_members(circle_address, payout_order) and
-- contributions/defaults(circle_address, ...) support the circle-detail
-- endpoints, which filter by circle_address and then sort by round/payout
-- order — the (address, member_address) unique constraint on circle_members
-- already covers equality on circle_address alone, but not the ORDER BY, so
-- payout_order is added as a second column here to avoid a sort step.
-- See src/db/explain.ts to re-verify these plans (`npm run explain --workspace=indexer`).
<<<<<<< HEAD
CREATE INDEX IF NOT EXISTS idx_circles_created_ledger ON circles(deployment_key, created_ledger DESC);
CREATE INDEX IF NOT EXISTS idx_circle_members_circle_address ON circle_members(deployment_key, circle_address, payout_order);
CREATE INDEX IF NOT EXISTS idx_contributions_circle_round ON contributions(deployment_key, circle_address, round_index, created_at);
CREATE INDEX IF NOT EXISTS idx_defaults_circle_address ON defaults(deployment_key, circle_address, round_index);
=======
CREATE INDEX IF NOT EXISTS idx_circles_created_ledger ON circles(created_ledger DESC);
CREATE INDEX IF NOT EXISTS idx_circle_members_circle_address ON circle_members(circle_address, payout_order);
CREATE INDEX IF NOT EXISTS idx_contributions_circle_round ON contributions(circle_address, round_index, created_at);
CREATE INDEX IF NOT EXISTS idx_defaults_circle_address ON defaults(circle_address, round_index);
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

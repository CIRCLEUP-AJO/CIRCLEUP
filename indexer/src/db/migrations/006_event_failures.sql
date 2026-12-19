-- Migration 006: event_failures — durable evidence for skipped events
--
-- Issue: make event-handler failures observable and safely recoverable.
--
-- processLedger isolates each event in a savepoint. When a handler throws, the
-- savepoint rollback also removes the event's ingested_events row, the ledger
-- still commits, and the cursor moves past it. Before this table the only
-- trace was a log line, so a poison event could be skipped indefinitely
-- without anyone finding it.
--
<<<<<<< HEAD
-- One row per failed event, keyed by the canonical event identity (ledger /
-- transaction / event position — no payload). Repeat failures of the same
-- event increment `attempts` instead of inserting a second row, so a
-- duplicate delivery can never advance the event projection twice. The row is
-- "open" until:
=======
-- One row per failed event, keyed by the RPC event id (ledger / transaction /
-- event position — no payload). Repeat failures of the same event increment
-- `attempts`. The row is "open" until:
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
--   resolved_at      — set by processLedger, in the same transaction, when the
--                      event later ingests successfully (retry / replay);
--   acknowledged_at  — set by an operator who accepts the skip.
--
-- Privacy: no topics, no value, no event_key (event_key embeds the payload).
-- error_message is redacted and truncated by the indexer before insert.
<<<<<<< HEAD
-- Quarantine payloads are bounded: at most `max_payload_bytes` of the minimum
-- deterministic reprocessing input, redacted before insert, and dropped once
-- the retention window (`retention_until`) has elapsed.
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
--
-- Operational profile: additive. New table + indexes on an empty table — no
-- lock on existing tables, no data transformation. Reversible while the app
-- version that writes it is not running (DROP TABLE loses only failure
-- evidence, never projections). See docs/MIGRATIONS.md.

CREATE TABLE IF NOT EXISTS event_failures (
<<<<<<< HEAD
    event_id          TEXT PRIMARY KEY,                  -- canonical RPC event id (payload-free)
    ledger            BIGINT NOT NULL,
    tx_hash           TEXT,
    event_position    INTEGER,                           -- position within the ledger/tx
    contract_id       TEXT,
    event_type        TEXT,                              -- e.g. 'circle/joined'
    decoder_category  TEXT NOT NULL DEFAULT 'unknown',   -- 'decode' | 'schema' | 'handler' | 'unknown'
    error_class       TEXT NOT NULL,                     -- 'permanent' (transient errors retry the ledger instead)
    error_name        TEXT,                              -- Error name or Postgres SQLSTATE
    error_message     TEXT,                              -- redacted, truncated
    payload           TEXT,                              -- bounded, redacted reprocessing input (NULL once purged)
    payload_bytes     INTEGER NOT NULL DEFAULT 0,        -- size of stored payload, capped by max_payload_bytes
    max_payload_bytes INTEGER NOT NULL DEFAULT 4096,     -- explicit per-row payload-size limit
    payload_purged_at TIMESTAMPTZ,                       -- set when payload is dropped by retention
    replay_status     TEXT NOT NULL DEFAULT 'pending',   -- 'pending' | 'replaying' | 'succeeded' | 'failed' | 'skipped'
    replay_attempts   INTEGER NOT NULL DEFAULT 0,
    last_replay_at    TIMESTAMPTZ,
    last_replay_error TEXT,                              -- redacted, truncated
    attempts          INTEGER NOT NULL DEFAULT 1,
    first_failed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_failed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    retention_until   TIMESTAMPTZ,                       -- NULL = keep until resolved/acknowledged
    resolved_at       TIMESTAMPTZ,
    acknowledged_at   TIMESTAMPTZ,
    acknowledged_note TEXT,
    CONSTRAINT event_failures_payload_bounded
        CHECK (payload IS NULL OR payload_bytes <= max_payload_bytes),
    CONSTRAINT event_failures_replay_status_valid
        CHECK (replay_status IN ('pending', 'replaying', 'succeeded', 'failed', 'skipped'))
=======
    event_id          TEXT PRIMARY KEY,                  -- RPC event id (payload-free)
    ledger            BIGINT NOT NULL,
    tx_hash           TEXT,
    contract_id       TEXT,
    event_type        TEXT,                              -- e.g. 'circle/joined'
    error_class       TEXT NOT NULL,                     -- 'permanent' (transient errors retry the ledger instead)
    error_name        TEXT,                              -- Error name or Postgres SQLSTATE
    error_message     TEXT,                              -- redacted, truncated
    attempts          INTEGER NOT NULL DEFAULT 1,
    first_failed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_failed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at       TIMESTAMPTZ,
    acknowledged_at   TIMESTAMPTZ,
    acknowledged_note TEXT
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
);

-- Lookup by ledger (GET /indexer/failures?ledger=, replay preflight ranges).
CREATE INDEX IF NOT EXISTS idx_event_failures_ledger
    ON event_failures(ledger);

-- Health check / listing only ever look at open rows.
CREATE INDEX IF NOT EXISTS idx_event_failures_open
    ON event_failures(ledger)
    WHERE resolved_at IS NULL AND acknowledged_at IS NULL;
<<<<<<< HEAD

-- Operator lookup by canonical identity (ledger / tx / position) and decoder
-- category, so a failed event can be located without scanning logs.
CREATE INDEX IF NOT EXISTS idx_event_failures_identity
    ON event_failures(ledger, tx_hash, event_position);

CREATE INDEX IF NOT EXISTS idx_event_failures_decoder_category
    ON event_failures(decoder_category, ledger);

-- Replay reporting: pending/failed replays that still need operator action.
CREATE INDEX IF NOT EXISTS idx_event_failures_replay
    ON event_failures(replay_status, ledger)
    WHERE replay_status IN ('pending', 'failed');

-- Retention sweep: rows whose bounded payload has aged out.
CREATE INDEX IF NOT EXISTS idx_event_failures_retention
    ON event_failures(retention_until)
    WHERE retention_until IS NOT NULL AND payload_purged_at IS NULL;
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

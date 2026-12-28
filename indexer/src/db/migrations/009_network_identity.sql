-- Migration 009: Deployment identity guard table (Issue 1058 / Issue 86)
--
-- One database belongs to exactly one (network, contract set) deployment.
-- This table persists the identity so startup can refuse to run against a
-- database that was initialised for a different network or contract set,
-- preventing silent data mixing across deployments.
--
-- The single-row constraint (id = 1) makes the identity unambiguous.
-- The indexer writes this row on first boot and compares it on every subsequent
-- boot; a mismatch aborts with DeploymentIdentityMismatchError before any
-- ingestion begins.

CREATE TABLE IF NOT EXISTS indexer_deployment (
    id                  INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    network             TEXT NOT NULL,              -- e.g. 'testnet', 'mainnet'
    factory_address     TEXT NOT NULL,
    reputation_address  TEXT NOT NULL,
    usdc_address        TEXT NOT NULL,
    initialized_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

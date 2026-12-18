import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { pool, withPoolCleanup, connectWithRetry } from "./pool";
import { config } from "../config";

const migrationsDir = path.join(__dirname, "migrations");

// ─── Deployment identity ────────────────────────────────────────────────────
//
// Isolation model: ONE DATABASE PER DEPLOYMENT (strict invariant).
//
// The indexer schema does not carry a network/deployment namespace on its
// keys; instead, a database is bound to exactly one deployment identity
// (network + contract address set) the first time it is initialized.  Every
// subsequent startup verifies that the configured identity matches the one
// recorded in `deployment_identity` and refuses to start on a mismatch, so
// rows from distinct networks or contract sets can never be silently mixed.
//
// The identity is recorded by the `deployment_identity` migration (see
// src/db/migrations/) and backfilled for pre-existing databases from the
// current configuration, making the migration idempotent and restart-safe.

export interface DeploymentIdentity {
  network: string;
  contracts: string;
}

/**
 * Builds the canonical deployment identity from the current configuration.
 * Contract addresses are normalized (trimmed, lower-cased, sorted) so that
 * ordering or casing differences in configuration do not produce a spurious
 * identity mismatch.
 */
export function currentDeploymentIdentity(): DeploymentIdentity {
  const network = String(config.network ?? "").trim().toLowerCase();
  const contracts = [
    config.contracts?.registry,
    config.contracts?.events,
    config.contracts?.circles,
  ]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase())
    .sort()
    .join(",");
  return { network, contracts };
}

/**
 * Verifies that the database is bound to the currently configured deployment
 * identity.  Returns `null` when the database has not been bound yet (fresh
 * database — the migration will record the identity) or when it matches.
 * Throws a descriptive error when the database belongs to a different
 * deployment, preventing silent mixing of records.
 */
export async function assertDeploymentIdentity(
  existingClient?: import("pg").PoolClient,
): Promise<void> {
  const query = existingClient
    ? (text: string, params?: unknown[]) => existingClient.query(text, params)
    : (text: string, params?: unknown[]) => pool.query(text, params);

  let rows: Array<{ network: string; contracts: string }>;
  try {
    const result = await query(
      "SELECT network, contracts FROM deployment_identity WHERE id = 1",
    );
    rows = result.rows as Array<{ network: string; contracts: string }>;
  } catch (err) {
    // undefined_table — deployment_identity migration has not run yet.
    if ((err as { code?: string }).code === "42P01") return;
    throw err;
  }

  if (rows.length === 0) return; // not bound yet — migration will bind it

  const recorded = rows[0];
  const current = currentDeploymentIdentity();
  if (recorded.network !== current.network || recorded.contracts !== current.contracts) {
    throw new Error(
      `[migrate] Deployment identity mismatch — refusing to start. ` +
        `This database is bound to network="${recorded.network}" ` +
        `contracts=[${recorded.contracts}], but the indexer is configured for ` +
        `network="${current.network}" contracts=[${current.contracts}]. ` +
        `One database per deployment is a strict invariant: point the indexer at ` +
        `a separate database for the new deployment, or restore the original configuration.`,
    );
  }
}

function sha256File(filePath: string): string {
  const content = fs.readFileSync(filePath, "utf-8");
  return crypto.createHash("sha256").update(content, "utf8").digest("hex");
}

function migrationFilesOnDisk(): string[] {
  if (!fs.existsSync(migrationsDir)) return [];
  return fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort(); // lexicographic order, e.g. 001_..., 002_...
}

export interface MigrationStatus {
  applied: string[];
  pending: string[];
  // Filenames recorded as applied in schema_migrations but missing on disk —
  // signals someone deleted/renamed a migration that already ran elsewhere.
  missingOnDisk: string[];
  // Filenames whose on-disk content no longer matches the stored hash —
  // signals an edit to an already-applied migration file.
  modified: string[];
  // The most recently applied migration, or null if none have run yet. This
  // doubles as the schema's version identifier since migrations are ordered
  // and cumulative.
  currentVersion: string | null;
}

// ─── Schema health ─────────────────────────────────────────────────────────

/**
 * Classification of the database's schema state relative to the migration
 * files on disk.  Returned by `checkMigrationHealth()` so callers can make
 * structured decisions (block boot, warn, proceed) without parsing strings.
 *
 * States:
 *   clean      — schema_migrations matches disk perfectly; nothing pending.
 *   pending    — migrations exist on disk that have not been applied yet; DB
 *                is behind but not corrupt.
 *   drifted    — one or more filenames recorded as applied in
 *                schema_migrations have no corresponding file on disk; this
 *                usually means a migration was renamed or deleted after it ran.
 *   modified   — one or more applied migration files have been edited since
 *                they were applied (content hash mismatch); this indicates
 *                environment drift that could silently alter future behaviour.
 *   partial    — both pending migrations AND missingOnDisk entries exist at the
 *                same time; the DB is neither fully up-to-date nor clean.
 *   uninitialized — schema_migrations table itself doesn't exist yet; no base
 *                   schema has been applied.
 */
export type SchemaHealthState =
  | "clean"
  | "pending"
  | "drifted"
  | "modified"
  | "partial"
  | "uninitialized";

export interface MigrationHealth {
  state: SchemaHealthState;
  status: MigrationStatus;
  // Human-readable summary of the health state, suitable for logs and the
  // /health endpoint.
  summary: string;
  // true when the indexer can start safely without running migrations first.
  // Only true for the "clean" state.
  canStartSafely: boolean;
}

/**
 * Reads applied-migration state from the DB and compares it against the
 * migration files on disk. Requires schema_migrations to already exist
 * (see schema.sql), so callers should run the base schema first.
 *
 * Accepts an optional existing PoolClient to reuse an open connection rather
 * than acquiring a new one from the pool.
 */
export async function getMigrationStatus(
  existingClient?: import("pg").PoolClient,
): Promise<MigrationStatus> {
  const filesOnDisk = migrationFilesOnDisk();

  let appliedRows: Array<{ filename: string; content_hash: string | null }>;
  try {
    const queryFn = existingClient
      ? (text: string) => existingClient.query<{ filename: string; content_hash: string | null }>(text)
      : (text: string) => pool.query<{ filename: string; content_hash: string | null }>(text);
    const { rows } = await queryFn(
      "SELECT filename, content_hash FROM schema_migrations ORDER BY filename",
    );
    appliedRows = rows;
  } catch (err) {
    // undefined_table — schema.sql hasn't been applied yet, so nothing has run.
    if ((err as { code?: string }).code === "42P01") {
      appliedRows = [];
    } else {
      throw err;
    }
  }

  const appliedSet = new Set(appliedRows.map((r) => r.filename));
  const hashMap = new Map(appliedRows.map((r) => [r.filename, r.content_hash]));

  const applied = filesOnDisk.filter((f) => appliedSet.has(f));
  const pending = filesOnDisk.filter((f) => !appliedSet.has(f));
  const missingOnDisk = [...appliedSet].filter((f) => !filesOnDisk.includes(f));

  // Detect files that exist on disk AND are applied but whose content has changed.
  const modified = applied.filter((f) => {
    const storedHash = hashMap.get(f);
    if (!storedHash) return false; // no hash stored yet — skip (backwards compat)
    const diskHash = sha256File(path.join(migrationsDir, f));
    return diskHash !== storedHash;
  });

  return {
    applied,
    pending,
    missingOnDisk,
    modified,
    currentVersion: applied.length > 0 ? applied[applied.length - 1] : null,
  };
}

/**
 * Inspects the database state and classifies it as one of the well-defined
 * SchemaHealthState values.  Does not mutate the DB — safe to call at any
 * time, including from the /health endpoint.
 *
 * Accepts an optional existing PoolClient so callers that already hold a
 * connection (e.g. runMigrations) can avoid acquiring a second one from the
 * pool and prevent potential pool exhaustion under low max-connection configs.
 *
 * Decision matrix:
 *   schema_migrations missing             → uninitialized
 *   pending > 0 AND missingOnDisk > 0     → partial
 *   missingOnDisk > 0                     → drifted
 *   pending > 0                           → pending
 *   (else)                                → clean
 */
export async function checkMigrationHealth(
  existingClient?: import("pg").PoolClient,
): Promise<MigrationHealth> {
  const query = existingClient
    ? (text: string) => existingClient.query(text)
    : (text: string) => pool.query(text);

  // Check whether the base schema (schema_migrations table) even exists yet.
  let schemaExists = true;
  try {
    await query("SELECT 1 FROM schema_migrations LIMIT 1");
  } catch (err) {
    if ((err as { code?: string }).code === "42P01") {
      schemaExists = false;
    } else {
      throw err;
    }
  }

  if (!schemaExists) {
    const filesOnDisk = migrationFilesOnDisk();
    const status: MigrationStatus = {
      applied: [],
      pending: filesOnDisk,
      missingOnDisk: [],
      modified: [],
      currentVersion: null,
    };
    return {
      state: "uninitialized",
      status,
      summary:
        "Schema has not been initialized. Run `npm run migrate:dev` to apply the base schema and all pending migrations.",
      canStartSafely: false,
    };
  }

  const status = await getMigrationStatus(existingClient);
  const { pending, missingOnDisk, modified } = status;

  let state: SchemaHealthState;
  let summary: string;

  if (pending.length > 0 && missingOnDisk.length > 0) {
    state = "partial";
    summary =
      `Schema is in a partial state: ${pending.length} migration(s) pending on disk ` +
      `(${pending.join(", ")}) ` +
      `AND ${missingOnDisk.length} migration(s) recorded as applied but missing from disk ` +
      `(${missingOnDisk.join(", ")}). ` +
      `Investigate before running migrations — the missing files may indicate a renamed or deleted migration.`;
  } else if (missingOnDisk.length > 0) {
    state = "drifted";
    summary =
      `Schema has drifted: ${missingOnDisk.length} migration(s) recorded as applied in ` +
      `schema_migrations but no longer present on disk: ${missingOnDisk.join(", ")}. ` +
      `This usually means a migration file was renamed or deleted after it ran.`;
  } else if (modified.length > 0) {
    state = "modified";
    summary =
      `${modified.length} applied migration file(s) have been edited since they were applied: ` +
      `${modified.join(", ")}. ` +
      `Editing applied migrations causes environment drift and may silently alter future behaviour. ` +
      `Restore the original file(s) or create a new migration to make the change.`;
  } else if (pending.length > 0) {
    state = "pending";
    summary =
      `Schema is behind: ${pending.length} migration(s) pending — ` +
      `${pending.join(", ")}. Run \`npm run migrate:dev\` to apply them.`;
  } else {
    state = "clean";
    summary =
      status.currentVersion != null
        ? `Schema is up to date at version ${status.currentVersion}.`
        : "Schema is up to date (no additive migrations have been applied yet).";
  }

  return {
    state,
    status,
    summary,
    canStartSafely: state === "clean",
  };
}

function logStatus(status: MigrationStatus) {
  console.log(
    `[migrate] Schema version: ${status.currentVersion ?? "(none applied)"} ` +
      `— ${status.applied.length} applied, ${status.pending.length} pending`,
  );
  if (status.missingOnDisk.length > 0) {
    console.warn(
      `[migrate] Warning: ${status.missingOnDisk.length} migration(s) recorded ` +
        `as applied but missing from src/db/migrations/: ${status.missingOnDisk.join(", ")}`,
    );
  }
}

/**
 * Apply the base schema (idempotent CREATE TABLE IF NOT EXISTS statements)
 * followed by any additive .sql migration files in src/db/migrations/, ordered
 * by filename.  Each migration is wrapped in a transaction so a partial failure
 * leaves the DB in the last-good state.
 *
 * Drift is detected and logged before applying any migrations so operators
 * can see the health state in the same log run that applies fixes.  Drifted
 * or partial states do NOT abort the run — pending migrations are still
 * applied — but they produce a prominent warning so operators notice.
 */
export async function runMigrations(): Promise<MigrationStatus> {
  // Wait for Postgres to accept connections before touching the schema.  A
  // running container is not necessarily ready to serve queries, so retry the
  // initial connection using the shared DB_CONNECT_MAX_RETRIES /
  // DB_CONNECT_BASE_DELAY_MS settings.  If the database never becomes ready we
  // fail loudly rather than running migrations against an unready server.
  let client: import("pg").PoolClient;
  try {
    client = await connectWithRetry();
  } catch (err) {
    throw new Error(
      `[migrate] Database is not ready — could not acquire a connection after retries. ` +
        `Check that Postgres is running and healthy (e.g. \`docker compose ps\` / ` +
        `\`docker compose exec db pg_isready -U <user>\`) before running migrations. ` +
        `Underlying error: ${err}`,
    );
  }
  try {
    // ── Deployment identity guard ───────────────────────────────────────────
    // Fail fast if this database is already bound to a different deployment.
    // Checked before any schema work so a misconfigured indexer cannot write
    // a single row into another deployment's database.
    await assertDeploymentIdentity(client);

    // ── Base schema ─────────────────────────────────────────────────────────
    const schemaPath = path.join(__dirname, "schema.sql");
    const schemaSql = fs.readFileSync(schemaPath, "utf-8");
    await client.query(schemaSql);
    console.log("[migrate] Base schema applied");

    // ── Health check before applying additive migrations ─────────────────────
    // We run this after the base schema so schema_migrations is guaranteed to
    // exist for the health query.  Pass the existing client so we reuse the
    // open connection rather than acquiring a second one from the pool.
    const health = await checkMigrationHealth(client);
    if (health.state === "drifted" || health.state === "partial" || health.state === "modified") {
      console.warn(`[migrate] WARNING — ${health.summary}`);
    } else if (health.state === "pending") {
      console.log(`[migrate] ${health.summary}`);
    }

    // ── Additive migrations ──────────────────────────────────────────────────
    const files = migrationFilesOnDisk();
    if (files.length === 0) {
      console.log("[migrate] No migrations directory found — skipping");
    }

    for (const file of files) {
      const { rows } = await client.query(
        "SELECT 1 FROM schema_migrations WHERE filename = $1",
        [file],
      );
      if (rows.length > 0) {
        console.log(`[migrate] Already applied: ${file}`);
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
      const contentHash = crypto.createHash("sha256").update(sql, "utf8").digest("hex");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (filename, content_hash) VALUES ($1, $2)",
          [file, contentHash],
        );
        await client.query("COMMIT");
        console.log(`[migrate] Applied: ${file}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`[migrate] Failed on ${file}: ${err}`);
      }
    }
  } finally {
    client.release();
  }

  // Client is released above — use pool directly for the final status read.
  const status = await getMigrationStatus();
  logStatus(status);
  return status;
}

/**
 * Ensures the deployment identity row exists in `deployment_identity`.
 * Idempotent and restart-safe: inserts the current configuration's identity
 * only when no row exists, and verifies the existing row otherwise.  Called
 * after migrations so the table is guaranteed to exist.
 */
export async function ensureDeploymentIdentity(): Promise<DeploymentIdentity> {
  const identity = currentDeploymentIdentity();
  const client = await connectWithRetry();
  try {
    await client.query(
      "INSERT INTO deployment_identity (id, network, contracts) VALUES (1, $1, $2) " +
        "ON CONFLICT (id) DO NOTHING",
      [identity.network, identity.contracts],
    );
    await assertDeploymentIdentity(client);
  } finally {
    client.release();
  }
  return identity;
}

// Run directly: npx ts-node src/db/migrate.ts [--status] [--check]
if (require.main === module) {
  const statusOnly = process.argv.includes("--status");
  const checkOnly = process.argv.includes("--check");

  async function run(): Promise<number> {
    if (checkOnly) {
      const health = await checkMigrationHealth();
      console.log(`[migrate] Health state: ${health.state}`);
      console.log(`[migrate] ${health.summary}`);
      logStatus(health.status);
      // Return 1 for any unhealthy state so CI scripts can gate on this.
      return health.canStartSafely ? 0 : 1;
    }

    if (statusOnly) {
      const status = await getMigrationStatus();
      logStatus(status);
      return 0;
    }

    await runMigrations();
    await ensureDeploymentIdentity();
    return 0;
  }

  withPoolCleanup(run)
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error("[migrate] Error:", err);
      process.exit(1);
    });
}

import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
<<<<<<< HEAD
import { pool, withPoolCleanup, connectWithRetry } from "./pool";
import { config } from "../config";

// ─── Migration advisory lock ──────────────────────────────────────────────────
//
// Multiple indexer instances may start simultaneously (e.g. a rolling deploy
// or a crash-restart).  Without coordination two runners can both observe a
// migration as pending and attempt to apply it concurrently, risking:
//   • duplicate execution of non-idempotent DDL (data loss on DROP/TRUNCATE),
//   • two successful INSERTs into schema_migrations that violate the PRIMARY KEY,
//   • a partial state where the migration SQL committed but the tracking row
//     did not (or vice versa) due to an interleaved failure.
//
// PostgreSQL advisory locks are session-scoped, automatically released when the
// connection is closed, and do not require a table.  Lock key 7_236_419_301 is
// a stable, project-specific 64-bit integer derived from the ASCII sum of
// "circleup-migrations" — it will never collide with any other application.
//
// Behaviour:
//   • pg_try_advisory_lock returns true  → this process owns the lock; proceed.
//   • pg_try_advisory_lock returns false → another runner holds the lock;
//     wait up to MIGRATION_LOCK_TIMEOUT_MS, then give up with a clear error so
//     the operator (or container scheduler) can retry.
//
// The lock is acquired BEFORE the base schema is applied so the deployment
// identity guard, schema creation, and every migration file all run serially.
// It is released implicitly when the client connection is returned to the pool.

/** Stable project-scoped 64-bit advisory lock key for migration serialization. */
export const MIGRATION_LOCK_KEY = 7_236_419_301n;

/** How long (ms) a runner waits between lock attempts before giving up. */
const MIGRATION_LOCK_POLL_INTERVAL_MS = 500;

/** Maximum time (ms) a runner will wait to acquire the migration lock. */
export const MIGRATION_LOCK_TIMEOUT_MS = 30_000;

/**
 * Attempt to acquire the migration advisory lock within the timeout window.
 *
 * Returns `true` when the lock was acquired.  Returns `false` and logs a clear
 * message when the timeout expires.  Never throws: a lock failure is surfaced
 * as an explicit return value so `runMigrations` can emit a structured error.
 */
export async function acquireMigrationLock(
  client: import("pg").PoolClient,
  timeoutMs: number = MIGRATION_LOCK_TIMEOUT_MS,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { rows } = await client.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_lock($1) AS acquired",
      [String(MIGRATION_LOCK_KEY)],
    );
    if (rows[0]?.acquired) return true;
    // Another process holds the lock — wait a short interval before retrying.
    await new Promise((r) => setTimeout(r, MIGRATION_LOCK_POLL_INTERVAL_MS));
  }
  return false;
}

const migrationsDir = path.join(__dirname, "migrations");

// ─── Destructive-operation safeguards ───────────────────────────────────────
//
// Migration/reset entry points can alter or clear database contents.  Before
// any connection is opened we classify the configured target and refuse to
// proceed against ambiguous or non-local databases unless the operator has
// explicitly signalled a disposable environment.
//
// Classification of the actions in this module:
//   read-only   — `--status`, `--check` (no writes; no guard required)
//   additive    — `runMigrations()` (CREATE TABLE IF NOT EXISTS + new files)
//   destructive — any reset/rewind/recreate entry point (guarded below)

const LOCAL_DB_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", "db", "postgres"]);

export interface DestructiveGuardResult {
  allowed: boolean;
  reason: string;
  target: string;
}

function describeTarget(connectionString: string | undefined): string {
  if (!connectionString) return "(DATABASE_URL not set)";
  try {
    const url = new URL(connectionString);
    const dbName = url.pathname.replace(/^\//, "") || "(default)";
    return `${url.hostname || "(no host)"}:${url.port || "5432"}/${dbName}`;
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}

/**
 * Decides whether a destructive local database operation may proceed.
 *
 * Refuses by default when:
 *   - DATABASE_URL is missing or unparseable (ambiguous target), or
 *   - the target host is not a recognised local/disposable host, or
 *   - the explicit disposable-environment confirmation flag is absent.
 *
 * The confirmation flag is `--confirm-disposable` on the CLI, or the
 * `ALLOW_DISPOSABLE_DB_RESET=1` environment variable.  Both must be paired
 * with a local target; the flag alone never authorises a remote database.
 */
export function checkDestructiveGuard(
  connectionString: string | undefined = process.env.DATABASE_URL,
  argv: string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
): DestructiveGuardResult {
  const target = describeTarget(connectionString);

  if (!connectionString) {
    return {
      allowed: false,
      target,
      reason:
        "DATABASE_URL is not set — refusing to run a destructive operation against an ambiguous target.",
    };
  }

  let hostname: string;
  try {
    hostname = new URL(connectionString).hostname.toLowerCase();
  } catch {
    return {
      allowed: false,
      target,
      reason: "DATABASE_URL could not be parsed — refusing to run a destructive operation.",
    };
  }

  if (!LOCAL_DB_HOSTS.has(hostname)) {
    return {
      allowed: false,
      target,
      reason:
        `Target host "${hostname}" is not a recognised local/disposable database host. ` +
        `Destructive operations are only permitted against local databases.`,
    };
  }

  const confirmed =
    argv.includes("--confirm-disposable") || env.ALLOW_DISPOSABLE_DB_RESET === "1";
  if (!confirmed) {
    return {
      allowed: false,
      target,
      reason:
        "Missing explicit confirmation. Re-run with --confirm-disposable " +
        "(or ALLOW_DISPOSABLE_DB_RESET=1) after verifying the target is disposable.",
    };
  }

  return {
    allowed: true,
    target,
    reason: "Target is local and disposable-environment confirmation was supplied.",
  };
}

/**
 * Throws when the destructive guard refuses the configured target.  Call this
 * before opening any connection so refused commands never touch the database.
 */
export function assertDestructiveGuard(
  connectionString: string | undefined = process.env.DATABASE_URL,
  argv: string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const result = checkDestructiveGuard(connectionString, argv, env);
  if (!result.allowed) {
    throw new Error(
      `[migrate] Refusing destructive database operation against ${result.target}: ${result.reason}`,
    );
  }
  console.log(`[migrate] Destructive guard passed for target ${result.target}`);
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
 * Machine-readable evidence entry produced for the release compatibility gate.
 * The gate treats any entry with `ok === false` as a mandatory failure when
 * database checks are required for the release type.
 */
export interface MigrationEvidence {
  // Stable identifier for the check, e.g. "migration-health".
  check: string;
  // true only when the schema is clean (no pending, missing, or modified files).
  ok: boolean;
  // The classified schema health state, or "error" when the check could not run.
  state: SchemaHealthState | "error";
  // Human-readable, actionable description of the outcome.
  summary: string;
  // Individual offending migration filenames, grouped by problem kind.
  details: {
    pending: string[];
    missingOnDisk: string[];
    modified: string[];
  };
}

/**
 * Runs the migration health check and returns a structured evidence record
 * suitable for inclusion in the release compatibility gate report.
 *
 * Unlike `checkMigrationHealth()`, this never throws: connection or query
 * failures are captured as a failed evidence entry so the gate can report an
 * actionable failure instead of crashing mid-run.  A missing database service
 * must never be reported as success.
 */
export async function collectMigrationEvidence(
  existingClient?: import("pg").PoolClient,
): Promise<MigrationEvidence> {
  try {
    const health = await checkMigrationHealth(existingClient);
    const ok = health.state === "clean";
    return {
      check: "migration-health",
      ok,
      state: health.state,
      summary: ok
        ? health.summary
        : `${health.summary} (blocking: release candidates requiring database checks must have a clean schema)`,
      details: {
        pending: health.status.pending,
        missingOnDisk: health.status.missingOnDisk,
        modified: health.status.modified,
      },
    };
  } catch (err) {
    return {
      check: "migration-health",
      ok: false,
      state: "error",
      summary:
        `Migration health check could not run: ${err instanceof Error ? err.message : String(err)}. ` +
        `Ensure the database service is reachable before running the release gate.`,
      details: { pending: [], missingOnDisk: [], modified: [] },
    };
  }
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
=======
import { pool } from "./pool";
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

const migrationsDir = path.join(__dirname, "migrations");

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
 * Concurrency: a PostgreSQL advisory lock serializes concurrent runners so
 * the same migration can never be applied twice across simultaneous startups.
 * A runner that cannot acquire the lock within MIGRATION_LOCK_TIMEOUT_MS
 * exits with an actionable error; the winning runner's result is reflected in
 * the final getMigrationStatus() read.
 *
 * Drift is detected and logged before applying any migrations so operators
 * can see the health state in the same log run that applies fixes.  Drifted
 * or partial states do NOT abort the run — pending migrations are still
 * applied — but they produce a prominent warning so operators notice.
 *
 * Non-transactional migrations: some DDL statements (e.g. CREATE INDEX
 * CONCURRENTLY, ALTER TYPE … ADD VALUE) cannot run inside an explicit
 * transaction because Postgres forbids them inside a transaction block.  Any
 * migration file that requires this must include the marker comment
 * `-- migrate:no-transaction` on its first line.  Such files are executed
 * outside BEGIN/COMMIT, so a failure leaves the migration partially applied;
 * the tracking row is not written, letting the operator retry after fixing
 * the cause.  The filename and the no-transaction nature are logged
 * prominently so operators are aware.
 */
export async function runMigrations(): Promise<MigrationStatus> {
<<<<<<< HEAD
  // Wait for Postgres to accept connections before touching the schema.  A
  // running container is not necessarily ready to serve queries, so retry the
  // initial connection using the shared DB_CONNECT_MAX_RETRIES /
  // DB_CONNECT_BASE_DELAY_MS settings.  If the database never becomes ready we
  // fail loudly rather than running migrations against an unready server.
  let client: import("pg").PoolClient;
=======
  const client = await pool.connect();
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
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
    // ── Advisory lock ────────────────────────────────────────────────────────
    // Serializes concurrent runners (e.g. rolling deploy, container restart).
    // Lock is session-scoped and released automatically when this client
    // connection is returned to the pool in the finally block below.
    console.log(`[migrate] Acquiring migration lock (key ${MIGRATION_LOCK_KEY})…`);
    const locked = await acquireMigrationLock(client);
    if (!locked) {
      throw new Error(
        `[migrate] Could not acquire the migration advisory lock within ` +
          `${MIGRATION_LOCK_TIMEOUT_MS / 1000}s. Another indexer instance is likely ` +
          `running migrations. Wait for it to finish, then retry. ` +
          `If no other runner is active, the previous holder may have crashed without ` +
          `releasing the lock — restart Postgres or wait for the idle session to time out.`,
      );
    }
    console.log("[migrate] Migration lock acquired.");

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
      // Re-check inside the lock: a concurrent runner that won the race may
      // have applied this file between our initial health check and now.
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

      // Detect non-transactional migrations (e.g. CREATE INDEX CONCURRENTLY).
      // A file opts out of the transaction wrapper by placing
      // `-- migrate:no-transaction` as its very first line.
      const isNonTransactional = sql.trimStart().startsWith("-- migrate:no-transaction");

      if (isNonTransactional) {
        // ── Non-transactional path ──────────────────────────────────────────
        // Executed outside BEGIN/COMMIT because Postgres forbids these
        // statements inside a transaction block.  A failure leaves the
        // migration partially applied; the tracking row is intentionally NOT
        // written, so the operator can fix the cause and retry.  Log
        // prominently so operators know what happened.
        console.warn(
          `[migrate] Applying ${file} outside a transaction (migrate:no-transaction). ` +
            `A failure here may leave the schema partially modified; fix the cause ` +
            `and re-run to retry.`,
        );
        try {
          await client.query(sql);
          await client.query(
            "INSERT INTO schema_migrations (filename, content_hash) VALUES ($1, $2)",
            [file, contentHash],
          );
          console.log(`[migrate] Applied (no-transaction): ${file}`);
        } catch (err) {
          throw new Error(
            `[migrate] Failed on non-transactional migration ${file}: ${err}. ` +
              `The migration SQL may have partially executed. Inspect the schema, ` +
              `fix the problem, and re-run migrations to retry.`,
          );
        }
      } else {
        // ── Transactional path (default) ────────────────────────────────────
        // The migration SQL and its schema_migrations tracking row are
        // committed atomically.  A failure rolls back both, leaving the DB in
        // its pre-migration state so the operator can retry safely.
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
    }
  } finally {
    // Advisory lock is released automatically by Postgres when the connection
    // is returned to the pool.  Explicitly releasing it here is a belt-and-
    // suspenders measure so the lock is freed as soon as possible even if the
    // pool keeps the connection alive for reuse.
    try {
      await client.query(
        "SELECT pg_advisory_unlock($1)",
        [String(MIGRATION_LOCK_KEY)],
      );
    } catch {
      // Best-effort: the connection may already be in an error state.
    }
    client.release();
  }

  // Client is released above — use pool directly for the final status read.
  const status = await getMigrationStatus();
  logStatus(status);
  return status;
}

<<<<<<< HEAD
// Run directly: npx ts-node src/db/migrate.ts [--status] [--check] [--confirm-disposable]
if (require.main === module) {
  const statusOnly = process.argv.includes("--status");
  const checkOnly = process.argv.includes("--check");
  const evidenceOnly = process.argv.includes("--evidence");

  async function run(): Promise<number> {
    if (evidenceOnly) {
      // Emit a single JSON evidence record on stdout for the release gate to
      // consume.  Exit non-zero on any non-clean state so the gate cannot
      // mistake a skipped or failed check for success.
      const evidence = await collectMigrationEvidence();
      console.log(JSON.stringify(evidence));
      return evidence.ok ? 0 : 1;
    }

=======
// Run directly: npx ts-node src/db/migrate.ts [--status] [--check]
if (require.main === module) {
  const statusOnly = process.argv.includes("--status");
  const checkOnly = process.argv.includes("--check");

  async function run(): Promise<number> {
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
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

<<<<<<< HEAD
    // Guard before connecting: a refused run must never open a connection to
    // the configured (possibly remote) database.
    assertDestructiveGuard();

    await runMigrations();
    await ensureDeploymentIdentity();
    return 0;
  }

  withPoolCleanup(run)
=======
    await runMigrations();
    return 0;
  }

  run()
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error("[migrate] Error:", err);
      process.exit(1);
    });
}

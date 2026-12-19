import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { pool, withPoolCleanup, connectWithRetry } from "./pool";
import { config } from "../config";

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

// ─── Deployment identity (Issue #940) ──────────────────────────────────────

/**
 * Non-secret identity of the deployment an indexer database belongs to.
 * Circles, checkpoints and cursors are only meaningful for the exact network
 * and contract configuration that produced them, so this record is persisted
 * alongside indexer state and validated on every startup.
 *
 * Credentials (DB passwords, RPC API keys, etc.) are deliberately excluded.
 */
export interface DeploymentIdentity {
  networkPassphrase: string;
  factoryContractId: string;
  reputationContractId: string;
  usdcTokenContractId: string;
}

/**
 * Deterministic hash of the identity fields.  Field order is fixed so the
 * hash is stable across restarts and across replicas.
 */
export function computeDeploymentIdentityHash(identity: DeploymentIdentity): string {
  const canonical = JSON.stringify([
    identity.networkPassphrase,
    identity.factoryContractId,
    identity.reputationContractId,
    identity.usdcTokenContractId,
  ]);
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * Ensures the deployment_identity table exists.  schema.sql creates it for
 * fresh databases; this helper covers databases created before the table was
 * introduced so startup validation never fails with "relation does not exist".
 */
export async function ensureDeploymentIdentityTable(
  existingClient?: import("pg").PoolClient,
): Promise<void> {
  const query = existingClient
    ? (text: string) => existingClient.query(text)
    : (text: string) => pool.query(text);
  await query(`
    CREATE TABLE IF NOT EXISTS deployment_identity (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      network_passphrase TEXT NOT NULL,
      factory_contract_id TEXT NOT NULL,
      reputation_contract_id TEXT NOT NULL,
      usdc_token_contract_id TEXT NOT NULL,
      identity_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

/**
 * Validates the configured deployment identity against the identity stored in
 * the database.
 *
 * - No row yet: the configured identity is recorded (first boot / fresh DB).
 * - Row present and hash matches: returns normally.
 * - Row present and hash differs: throws an actionable error describing both
 *   identities and the documented reset/reindex procedure.
 *
 * Returns the stored identity so callers can log it.
 */
export async function ensureDeploymentIdentity(
  identity: DeploymentIdentity,
  existingClient?: import("pg").PoolClient,
): Promise<DeploymentIdentity> {
  await ensureDeploymentIdentityTable(existingClient);

  const query = existingClient
    ? <T extends import("pg").QueryResultRow = import("pg").QueryResultRow>(text: string, params?: unknown[]) =>
        existingClient.query<T>(text, params)
    : <T extends import("pg").QueryResultRow = import("pg").QueryResultRow>(text: string, params?: unknown[]) =>
        pool.query<T>(text, params);

  const configuredHash = computeDeploymentIdentityHash(identity);

  const { rows } = await query<{
    network_passphrase: string;
    factory_contract_id: string;
    reputation_contract_id: string;
    usdc_token_contract_id: string;
    identity_hash: string;
  }>(
    "SELECT network_passphrase, factory_contract_id, reputation_contract_id, " +
      "usdc_token_contract_id, identity_hash FROM deployment_identity WHERE id = 1",
  );

  if (rows.length === 0) {
    await query(
      "INSERT INTO deployment_identity " +
        "(id, network_passphrase, factory_contract_id, reputation_contract_id, " +
        "usdc_token_contract_id, identity_hash) VALUES (1, $1, $2, $3, $4, $5) " +
        "ON CONFLICT (id) DO NOTHING",
      [
        identity.networkPassphrase,
        identity.factoryContractId,
        identity.reputationContractId,
        identity.usdcTokenContractId,
        configuredHash,
      ],
    );
    console.log(
      `[migrate] Recorded deployment identity (hash ${configuredHash.slice(0, 12)}…) ` +
        `for network ${identity.networkPassphrase} / factory ${identity.factoryContractId}`,
    );
    return identity;
  }

  const stored = rows[0];
  if (stored.identity_hash === configuredHash) {
    return {
      networkPassphrase: stored.network_passphrase,
      factoryContractId: stored.factory_contract_id,
      reputationContractId: stored.reputation_contract_id,
      usdcTokenContractId: stored.usdc_token_contract_id,
    };
  }

  throw new Error(
    `[migrate] Deployment identity mismatch — refusing to start.\n` +
      `This database's indexer state (circles, checkpoints, cursors) was produced by a different deployment.\n` +
      `  Stored identity:\n` +
      `    networkPassphrase:      ${stored.network_passphrase}\n` +
      `    factoryContractId:      ${stored.factory_contract_id}\n` +
      `    reputationContractId:   ${stored.reputation_contract_id}\n` +
      `    usdcTokenContractId:    ${stored.usdc_token_contract_id}\n` +
      `    identityHash:           ${stored.identity_hash}\n` +
      `  Configured identity:\n` +
      `    networkPassphrase:      ${identity.networkPassphrase}\n` +
      `    factoryContractId:      ${identity.factoryContractId}\n` +
      `    reputationContractId:   ${identity.reputationContractId}\n` +
      `    usdcTokenContractId:    ${identity.usdcTokenContractId}\n` +
      `    identityHash:           ${configuredHash}\n` +
      `To proceed, either restore the original configuration, or perform an explicit reindex:\n` +
      `  1. Stop all indexer replicas.\n` +
      `  2. Clear the stored identity (e.g. \`DELETE FROM deployment_identity WHERE id = 1;\` or ` +
      `\`npm run migrate:reset-identity\`).\n` +
      `  3. Run the documented full replay: \`npm run replay -- --mode full --from 0 --confirm\`.\n` +
      `  4. Restart the indexer.`,
  );
}

/**
 * Explicit migration path for intentionally pointing an existing database at a
 * new deployment.  Removes the stored identity record so the next startup
 * records the newly configured one.  Callers are expected to have stopped all
 * replicas and to run a full replay afterwards.
 */
export async function resetDeploymentIdentity(
  existingClient?: import("pg").PoolClient,
): Promise<void> {
  await ensureDeploymentIdentityTable(existingClient);
  const query = existingClient
    ? (text: string) => existingClient.query(text)
    : (text: string) => pool.query(text);
  await query("DELETE FROM deployment_identity WHERE id = 1");
  console.warn(
    "[migrate] Cleared stored deployment identity. Run a full replay " +
      "(`npm run replay -- --mode full --from 0 --confirm`) before restarting the indexer.",
  );
}

// ─── Poller lease table (Issue #925) ───────────────────────────────────────

/**
 * Ensures the poller_leases table exists.  schema.sql creates it for fresh
 * databases; this helper covers databases created before the table was
 * introduced so lease acquisition never fails with "relation does not exist".
 */
export async function ensurePollerLeaseTable(
  existingClient?: import("pg").PoolClient,
): Promise<void> {
  const query = existingClient
    ? (text: string) => existingClient.query(text)
    : (text: string) => pool.query(text);
  await query(`
    CREATE TABLE IF NOT EXISTS poller_leases (
      lease_name TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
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

    // Ensure the deployment identity and poller lease tables exist for
    // databases created before those tables were introduced.
    await ensureDeploymentIdentityTable(client);
    await ensurePollerLeaseTable(client);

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

    // Guard before connecting: a refused run must never open a connection to
    // the configured (possibly remote) database.
    assertDestructiveGuard();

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

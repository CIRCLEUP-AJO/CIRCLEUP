/**
 * Database identity guard for destructive operations.
 *
 * The indexer's replay, reset, and test-setup commands wipe or rewrite large
 * portions of the database.  Running them against a staging or production URL
 * that somehow ends up in a local shell — via a copy-paste, an inherited env
 * var, or a misconfigured .env file — would be catastrophic and silent.
 *
 * This module enforces a single rule before any destructive operation runs:
 * the DATABASE_URL must refer to a local Postgres instance.  "Local" is
 * defined conservatively as:
 *
 *   1. Host is localhost, 127.0.0.1, or ::1.
 *   2. OR the database name ends with _test or _dev (explicit opt-in for
 *      non-local CI environments that provision an isolated test DB).
 *
 * Anything else — a remote host, an RDS endpoint, a Cloud SQL proxy, a
 * Heroku DATABASE_URL — is rejected with a clear error message that names
 * the offending URL (with credentials redacted) and explains the safeguard.
 *
 * The guard is intentionally conservative.  If you are running a legitimate
 * destructive operation against a non-local test database in CI, set the
 * database name to end with `_test` and the check will pass.
 *
 * In addition to the host/database check, destructive operations require an
 * explicit disposable-environment signal from the operator: either the
 * `--confirm-disposable` CLI flag or the `ALLOW_DISPOSABLE_DB_RESET=1`
 * environment variable.  Without it, the guard fails closed before any
 * connection is opened.
 */

export interface DbIdentity {
  host: string;
  database: string;
  /** Redacted URL safe to include in error messages and logs. */
  redactedUrl: string;
}

/** Environment variable that opts in to destructive local database resets. */
export const DISPOSABLE_DB_ENV = "ALLOW_DISPOSABLE_DB_RESET";

/** CLI flag that opts in to destructive local database resets. */
export const DISPOSABLE_DB_FLAG = "--confirm-disposable";

/** Classification of a database command's effect on stored data. */
export type DbOperationClass = "read-only" | "additive" | "destructive";

export interface DestructiveGuardOptions {
  /** The DATABASE_URL to validate (defaults to process.env.DATABASE_URL). */
  databaseUrl?: string;
  /** Human-readable name of the operation, used in error messages. */
  operation?: string;
  /** True when the operator passed the explicit confirmation flag. */
  confirmed?: boolean;
  /** Environment to read the opt-in signal from (defaults to process.env). */
  env?: NodeJS.ProcessEnv;
}

/**
 * Return true when the operator has supplied an explicit disposable-environment
 * signal, either via the confirmation flag or the opt-in environment variable.
 */
export function hasDisposableConfirmation(
  confirmed = false,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (confirmed) return true;
  const value = env[DISPOSABLE_DB_ENV];
  return value === "1" || value?.toLowerCase() === "true";
}

/**
 * Return true when the CLI argv contains the explicit confirmation flag.
 * Accepts both `--confirm-disposable` and `--confirm-disposable=true`.
 */
export function hasDisposableFlag(argv: readonly string[] = process.argv): boolean {
  return argv.some(
    (arg) => arg === DISPOSABLE_DB_FLAG || arg.startsWith(`${DISPOSABLE_DB_FLAG}=`),
  );
}

/**
 * Parse a postgres connection string into its host and database components.
 *
 * Accepts both URL format (postgres://user:pass@host:port/dbname) and the
 * subset of key=value DSN format (host=... dbname=...) used in some configs.
 * Returns null if the string cannot be parsed — callers treat an unparseable
 * URL as an unsafe target.
 */
export function parseDbIdentity(url: string): DbIdentity | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  // ── URL format ────────────────────────────────────────────────────────────
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "postgres:" || parsed.protocol === "postgresql:") {
      const host = parsed.hostname || "localhost";
      // pathname is "/dbname"; strip the leading slash
      const database = parsed.pathname.replace(/^\//, "") || "";
      const redactedUrl = trimmed
        .replace(/:([^@/]+)@/, ":***@") // mask password
        .replace(/\/\/[^:@/]+:[^@/]+@/, "//:***@"); // double-guard
      return { host, database, redactedUrl };
    }
  } catch {
    // Not a URL — try DSN format below
  }

  // ── Key=value DSN format ──────────────────────────────────────────────────
  const hostMatch = trimmed.match(/(?:^|[ ;])host=([^ ;]+)/i);
  const dbMatch = trimmed.match(/(?:^|[ ;])dbname=([^ ;]+)/i);
  if (dbMatch) {
    const host = hostMatch?.[1] ?? "localhost";
    const database = dbMatch[1];
    const redactedUrl = trimmed.replace(/password=[^ ;]+/gi, "password=***");
    return { host, database, redactedUrl };
  }

  return null;
}

/**
 * Return true when the database identity is considered safe for destructive
 * operations (local host OR test/dev database name).
 */
export function isLocalDatabase(identity: DbIdentity): boolean {
  const { host, database } = identity;

  const isLocalHost =
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "[::1]";

  const isTestOrDevDb =
    database.endsWith("_test") || database.endsWith("_dev");

  return isLocalHost || isTestOrDevDb;
}

/**
 * Throw an error if `databaseUrl` does not refer to a local or test database.
 *
 * Call this at the top of any CLI entry point that performs destructive
 * operations (replay, reset, schema wipe).  The check is intentionally
 * synchronous and cheap — it parses the URL only, no network call.
 *
 * @param databaseUrl  The DATABASE_URL to validate (defaults to process.env.DATABASE_URL).
 * @param operation    Human-readable name of the operation, used in the error message.
 *
 * @throws if the URL targets a non-local, non-test database.
 * @throws if the URL is absent or unparseable (fail-closed).
 */
export function assertLocalDatabase(
  databaseUrl: string | undefined = process.env.DATABASE_URL,
  operation = "this operation",
): void {
  if (!databaseUrl || databaseUrl.trim() === "") {
    throw new Error(
      `[db-guard] DATABASE_URL is not set. ` +
        `${operation} refuses to run without a confirmed local database target.\n` +
        `Set DATABASE_URL to a local Postgres instance (e.g. postgresql://postgres:password@localhost:5432/circleup_test).`,
    );
  }

  const identity = parseDbIdentity(databaseUrl);

  if (identity === null) {
    throw new Error(
      `[db-guard] DATABASE_URL could not be parsed: "${databaseUrl.slice(0, 60)}…"\n` +
        `${operation} refuses to run against an unrecognised connection string.\n` +
        `Use a standard postgres:// URL or a key=value DSN.`,
    );
  }

  if (!isLocalDatabase(identity)) {
    throw new Error(
      `[db-guard] Refusing to run ${operation} against a non-local database.\n` +
        `  Target:   ${identity.redactedUrl}\n` +
        `  Host:     ${identity.host}\n` +
        `  Database: ${identity.database}\n\n` +
        `Destructive operations are only permitted when:\n` +
        `  • host is localhost, 127.0.0.1, or ::1, OR\n` +
        `  • database name ends with _test or _dev.\n\n` +
        `If you are intentionally targeting a non-local test database, rename it to end with _test.`,
    );
  }
}

/**
 * Full guard for destructive operations (migrate, replay, reset, restore).
 *
 * Validates the target database identity AND requires an explicit
 * disposable-environment signal.  Fails closed before any connection is
 * opened, so a refused command never touches the configured database.
 *
 * @throws if DATABASE_URL is missing/unparseable, targets a non-local
 *         database, or the disposable-environment signal is absent.
 */
export function assertDestructiveOperationAllowed(
  options: DestructiveGuardOptions = {},
): DbIdentity {
  const {
    databaseUrl = process.env.DATABASE_URL,
    operation = "this operation",
    confirmed = false,
    env = process.env,
  } = options;

  // 1. Target identity check (fails closed on missing/unparseable/non-local).
  assertLocalDatabase(databaseUrl, operation);

  // 2. Explicit operator opt-in for disposable environments.
  if (!hasDisposableConfirmation(confirmed, env)) {
    const identity = parseDbIdentity(databaseUrl as string)!;
    throw new Error(
      `[db-guard] Refusing to run ${operation} without an explicit disposable-environment confirmation.\n` +
        `  Target:   ${identity.redactedUrl}\n` +
        `  Host:     ${identity.host}\n` +
        `  Database: ${identity.database}\n\n` +
        `Destructive operations require an explicit operator action:\n` +
        `  • pass ${DISPOSABLE_DB_FLAG} on the command line, OR\n` +
        `  • set ${DISPOSABLE_DB_ENV}=1 in the environment.\n\n` +
        `Take a backup first (see RUNBOOK) before resetting any data.`,
    );
  }

  return parseDbIdentity(databaseUrl as string)!;
}

/**
 * Convenience wrapper for CLI entry points: reads the confirmation flag from
 * argv and the opt-in env var from process.env, then runs the full guard.
 */
export function assertDestructiveCliAllowed(
  operation: string,
  argv: readonly string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
): DbIdentity {
  return assertDestructiveOperationAllowed({
    databaseUrl: env.DATABASE_URL,
    operation,
    confirmed: hasDisposableFlag(argv),
    env,
  });
}

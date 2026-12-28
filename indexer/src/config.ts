import { boundedInteger } from "./backfill";
/**
 * Environment variable validation and typed config for the indexer.
 *
 * Required vars are checked once at module load time so a missing address
 * fails loudly on boot (clear message, non-zero exit) instead of surfacing
 * later as a cryptic RPC/DB error — e.g. an empty CIRCLE_FACTORY_ADDRESS
 * would otherwise make getEvents() silently return nothing forever.
 */

import * as dotenv from "dotenv";

dotenv.config();

const REQUIRED_ENV_VARS = [
  "DATABASE_URL",
  "STELLAR_RPC_URL",
  "CIRCLE_FACTORY_ADDRESS",
  "REPUTATION_ADDRESS",
  "USDC_ADDRESS",
] as const;

const CONTRACT_ADDRESS_VARS = [
  "CIRCLE_FACTORY_ADDRESS",
  "REPUTATION_ADDRESS",
  "USDC_ADDRESS",
] as const;

/**
 * Canonical deployment identity for this indexer process.
 *
 * Isolation model: one database per deployment. The schema does not carry a
 * network/deployment namespace, so a shared database would silently mix rows
 * from distinct networks or contract sets. To make that invariant explicit,
 * the indexer derives a stable identity from the configured network and
 * contract addresses and records it in the database at startup; a mismatch
 * against an already-initialized database aborts boot instead of combining
 * records from different deployments.
 */
export interface DeploymentIdentity {
  /** Network name (e.g. "testnet", "mainnet", "futurenet"). */
  network: string;
  /** Soroban RPC endpoint the indexer polls. */
  rpcUrl: string;
  /** Contract addresses that define the deployment's event sources. */
  contracts: {
    circleFactory: string;
    reputation: string;
    usdc: string;
  };
  // Flat aliases used by config.test.ts for direct field access
  circleFactoryAddress: string;
  reputationAddress: string;
  usdcAddress: string;
}

/** Default network name when STELLAR_NETWORK is unset. */
export const DEFAULT_STELLAR_NETWORK = "testnet";

/**
 * Parse STELLAR_NETWORK. Returns the trimmed value, or the default when unset.
 * Exported for unit testing.
 */
export function parseStellarNetwork(raw: string | undefined): string {
  const value = raw?.trim();
  return value ? value : DEFAULT_STELLAR_NETWORK;
}

/**
 * Compute a stable fingerprint for a deployment identity. The fingerprint is
 * derived from the network, RPC URL, and contract set so any change to the
 * deployment configuration produces a different value. Exported for unit
 * testing.
 */
export function computeDeploymentFingerprint(
  identity: Pick<DeploymentIdentity, "network" | "rpcUrl" | "circleFactoryAddress" | "reputationAddress" | "usdcAddress">,
): string {
  const canonical = [
    identity.network,
    identity.rpcUrl,
    identity.circleFactoryAddress,
    identity.reputationAddress,
    identity.usdcAddress,
  ].join("|");
  // FNV-1a 64-bit hash rendered as hex; deterministic and dependency-free.
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= BigInt(canonical.charCodeAt(i));
    hash = (hash * prime) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

/**
 * Known Stellar network passphrases. Deployment output records the network
 * name alongside a passphrase fingerprint; the indexer must agree with it so
 * contract addresses and the RPC endpoint can never be mixed across networks.
 */
const NETWORK_PASSPHRASES: Record<string, string> = {
  mainnet: "Public Global Stellar Network ; September 2015",
  public: "Public Global Stellar Network ; September 2015",
  testnet: "Test SDF Network ; September 2015",
  futurenet: "Test SDF Future Network ; October 2022",
  local: "Standalone Network ; February 2017",
  standalone: "Standalone Network ; February 2017",
};

/** Normalizes a network name to its canonical lowercase form. */
export function normalizeNetworkName(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Resolve the expected network passphrase for a network name. Returns
 * undefined when the name is not a recognized Stellar network.
 */
export function passphraseForNetwork(name: string): string | undefined {
  return NETWORK_PASSPHRASES[normalizeNetworkName(name)];
}

/** Soroban contract IDs are C-prefixed, 56-char base32 strings. */
const SOROBAN_CONTRACT_ID_RE = /^C[A-Z2-7]{55}$/;

/** Hex-encoded SHA-256 fingerprint of a network passphrase. */
const PASSPHRASE_FINGERPRINT_RE = /^[0-9a-f]{64}$/;

type Env = Record<string, string | undefined>;

/**
 * Infer the network name from the RPC URL by matching known hostnames.
 * Returns undefined when the URL cannot be mapped to a recognized network.
 */
function inferNetworkFromRpcUrl(rpcUrl: string): string | undefined {
  const lower = rpcUrl.toLowerCase();
  if (lower.includes("mainnet") || lower.includes("soroban.stellar.org")) return "mainnet";
  if (lower.includes("testnet")) return "testnet";
  if (lower.includes("futurenet")) return "futurenet";
  if (lower.includes("localhost") || lower.includes("127.0.0.1")) return "local";
  return undefined;
}

/**
 * Build the canonical deployment identity from an env map.
 * Validates that the network is known and that all contract addresses are well-formed.
 * Throws with a descriptive message on any validation failure.
 * Exported for unit testing (also exported as `parseDeploymentIdentity`).
 */
export function getDeploymentIdentity(env: Env = process.env): DeploymentIdentity {
  const rpcUrl = (env.STELLAR_RPC_URL ?? "").trim();
  const networkRaw = env.STELLAR_NETWORK?.trim();

  let network: string;
  if (networkRaw) {
    network = normalizeNetworkName(networkRaw);
    if (!NETWORK_PASSPHRASES[network]) {
      throw new Error(
        `STELLAR_NETWORK "${networkRaw}" is not a recognized network (expected one of: ${Object.keys(NETWORK_PASSPHRASES).join(", ")})`,
      );
    }
  } else {
    // Infer from RPC URL — fall back to default if not determinable
    network = inferNetworkFromRpcUrl(rpcUrl) ?? DEFAULT_STELLAR_NETWORK;
  }

  const circleFactoryAddress = (env.CIRCLE_FACTORY_ADDRESS ?? "").trim();
  const reputationAddress = (env.REPUTATION_ADDRESS ?? "").trim();
  const usdcAddress = (env.USDC_ADDRESS ?? "").trim();

  // Validate contract addresses when present
  for (const [name, value] of [
    ["CIRCLE_FACTORY_ADDRESS", circleFactoryAddress],
    ["REPUTATION_ADDRESS", reputationAddress],
    ["USDC_ADDRESS", usdcAddress],
  ] as const) {
    if (value && !SOROBAN_CONTRACT_ID_RE.test(value)) {
      throw new Error(
        `${name} is not a valid Soroban contract ID (expected C-prefixed 56-char base32, got "${value}")`,
      );
    }
  }

  return {
    network,
    rpcUrl,
    contracts: {
      circleFactory: circleFactoryAddress,
      reputation: reputationAddress,
      usdc: usdcAddress,
    },
    // Flat aliases for test convenience
    circleFactoryAddress,
    reputationAddress,
    usdcAddress,
  };
}

/**
 * Alias of `getDeploymentIdentity` using the name expected by config.test.ts.
 * Exported for unit testing.
 */
export const parseDeploymentIdentity = getDeploymentIdentity;

/**
 * Assert that the current deployment identity matches a previously persisted
 * fingerprint.  Throws when the fingerprint is null/undefined or when it
 * does not match the fingerprint computed from `identity`.
 *
 * This is the runtime guard that prevents an indexer from silently continuing
 * to ingest against a database that was initialized under a different
 * network/contract configuration.
 *
 * Exported for unit testing.
 */
export function assertDeploymentIdentityMatches(
  identity: DeploymentIdentity,
  storedFingerprint: string | null | undefined,
): void {
  if (!storedFingerprint) {
    throw new Error(
      `[indexer] Deployment identity check failed: no fingerprint stored in the database. ` +
        `The database may not have been initialised yet, or the identity row is missing.`,
    );
  }
  const currentFingerprint = computeDeploymentFingerprint(identity);
  if (currentFingerprint !== storedFingerprint) {
    throw new Error(
      `[indexer] Deployment identity mismatch: the database was initialised for a different ` +
        `network or contract set (stored fingerprint: ${storedFingerprint}, ` +
        `current fingerprint: ${currentFingerprint}). ` +
        `Each database supports exactly one deployment — use a separate database for each network/contract set.`,
    );
  }
}

/**
 * Validate that the configured network identity is internally consistent.
 *
 * - STELLAR_NETWORK (optional) must be a recognized network name.
 * - STELLAR_NETWORK_PASSPHRASE (optional) must match the passphrase for
 *   STELLAR_NETWORK when both are set.
 * - DEPLOYMENT_NETWORK_PASSPHRASE_FINGERPRINT (optional) must be a 64-char
 *   lowercase hex SHA-256 digest and, when STELLAR_NETWORK is set, must match
 *   the fingerprint of that network's passphrase.
 *
 * Returns one error string per problem. Exported for unit testing.
 */
export function getNetworkIdentityErrors(env: Env = process.env): string[] {
  const errors: string[] = [];
  const networkRaw = env.STELLAR_NETWORK?.trim();
  const passphraseRaw = env.STELLAR_NETWORK_PASSPHRASE?.trim();
  const fingerprintRaw = env.DEPLOYMENT_NETWORK_PASSPHRASE_FINGERPRINT?.trim();

  let expectedPassphrase: string | undefined;
  if (networkRaw) {
    expectedPassphrase = passphraseForNetwork(networkRaw);
    if (!expectedPassphrase) {
      errors.push(
        `STELLAR_NETWORK "${networkRaw}" is not a recognized network (expected one of: ${Object.keys(
          NETWORK_PASSPHRASES,
        ).join(", ")})`,
      );
    }
  }

  if (passphraseRaw && expectedPassphrase && passphraseRaw !== expectedPassphrase) {
    errors.push(
      `STELLAR_NETWORK_PASSPHRASE does not match STELLAR_NETWORK "${networkRaw}" (expected "${expectedPassphrase}")`,
    );
  }

  if (fingerprintRaw) {
    if (!PASSPHRASE_FINGERPRINT_RE.test(fingerprintRaw)) {
      errors.push(
        `DEPLOYMENT_NETWORK_PASSPHRASE_FINGERPRINT must be a 64-char lowercase hex SHA-256 digest, got "${fingerprintRaw}"`,
      );
    } else if (expectedPassphrase) {
      const expectedFingerprint = sha256Hex(expectedPassphrase);
      if (fingerprintRaw !== expectedFingerprint) {
        errors.push(
          `DEPLOYMENT_NETWORK_PASSPHRASE_FINGERPRINT does not match STELLAR_NETWORK "${networkRaw}" (expected "${expectedFingerprint}")`,
        );
      }
    }
  }

  if (passphraseRaw && fingerprintRaw && PASSPHRASE_FINGERPRINT_RE.test(fingerprintRaw)) {
    const actualFingerprint = sha256Hex(passphraseRaw);
    if (actualFingerprint !== fingerprintRaw) {
      errors.push(
        `DEPLOYMENT_NETWORK_PASSPHRASE_FINGERPRINT does not match STELLAR_NETWORK_PASSPHRASE (expected "${actualFingerprint}")`,
      );
    }
  }

  return errors;
}

/** Computes the lowercase hex SHA-256 digest of a UTF-8 string. */
function sha256Hex(value: string): string {
  // Lazy require keeps this module usable in environments where node:crypto
  // is unavailable at import time (e.g. some bundlers).
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { createHash } = require("crypto") as typeof import("crypto");
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Returns the required keys that are missing or blank. Exported for unit testing. */
export function getMissingEnvVars(env: Env = process.env): string[] {
  return REQUIRED_ENV_VARS.filter((key) => !env[key] || env[key]!.trim() === "");
}

/**
 * Validate that every set contract address env var is a well-formed Soroban
 * contract ID (C-prefixed, 56 base32 chars). Returns one error string per
 * malformed value. Exported for unit testing.
 *
 * An empty/unset value is not flagged here — presence is checked separately
 * by {@link getMissingEnvVars}. This only fires when a value is present but
 * malformed, so a typo'd address fails fast at startup with a clear message.
 */
export function getMalformedContractAddresses(env: Env = process.env): string[] {
  const malformed: string[] = [];
  for (const key of CONTRACT_ADDRESS_VARS) {
    const value = env[key]?.trim();
    if (value && !SOROBAN_CONTRACT_ID_RE.test(value)) {
      malformed.push(
        `${key} is not a valid Soroban contract ID (expected C-prefixed 56-char base32, got "${value}")`,
      );
    }
  }
  return malformed;
}

/** Throws a single error listing every missing or malformed variable. Exported for unit testing. */
export function assertEnvVars(env: Env = process.env): void {
  const missing = getMissingEnvVars(env);
  const malformed = getMalformedContractAddresses(env);
  const networkErrors = getNetworkIdentityErrors(env);
  const problems = [
    ...missing.map((k) => `  • ${k} is missing or blank`),
    ...malformed.map((m) => `  • ${m}`),
    ...networkErrors.map((m) => `  • ${m}`),
  ];
  if (problems.length === 0) {
    console.log("[circleup-indexer] Environment validation passed ✓");
    return;
  }

  throw new Error(
    `[circleup-indexer] Environment variable configuration error:\n` +
      problems.join("\n") +
      `\n\nCopy indexer/.env.example to indexer/.env and fill in the correct values.`,
  );
}

/** Parses a positive-integer env var, falling back to `fallback` when unset. Exported for unit testing. */
export function parsePositiveIntEnv(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`[circleup-indexer] ${name} must be a positive integer, got: "${raw}"`);
  }
  return n;
}

/** Exported for unit testing. */
export function parseStartLedger(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return 0;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`[circleup-indexer] START_LEDGER must be a non-negative integer, got: "${raw}"`);
  }
  return n;
}

// ── DB connection retry bounds ────────────────────────────────────────────────
const DB_CONNECT_MAX_RETRIES_MAX = 50;
const DB_CONNECT_BASE_DELAY_MS_MAX = 60_000;

/** Exported for unit testing. */
export function parseDbConnectMaxRetries(raw: string | undefined): number {
  const n = parsePositiveIntEnv("DB_CONNECT_MAX_RETRIES", raw, 5);
  if (n > DB_CONNECT_MAX_RETRIES_MAX) {
    throw new Error(
      `[circleup-indexer] DB_CONNECT_MAX_RETRIES must be at most ${DB_CONNECT_MAX_RETRIES_MAX}, got: "${raw}"`,
    );
  }
  return n;
}

/** Exported for unit testing. */
export function parseDbConnectBaseDelayMs(raw: string | undefined): number {
  const n = parsePositiveIntEnv("DB_CONNECT_BASE_DELAY_MS", raw, 1_000);
  if (n > DB_CONNECT_BASE_DELAY_MS_MAX) {
    throw new Error(
      `[circleup-indexer] DB_CONNECT_BASE_DELAY_MS must be at most ${DB_CONNECT_BASE_DELAY_MS_MAX}, got: "${raw}"`,
    );
  }
  return n;
}

const MAX_EVENTS_LIMIT = 10_000;

/** Exported for unit testing. */
export function parseEventsLimit(raw: string | undefined): number {
  const n = parsePositiveIntEnv("EVENTS_LIMIT", raw, 100);
  if (n > MAX_EVENTS_LIMIT) {
    throw new Error(
      `[circleup-indexer] EVENTS_LIMIT must be at most ${MAX_EVENTS_LIMIT}, got: "${raw}"`,
    );
  }
  return n;
}

const POLL_INTERVAL_MS_MIN = 500;

/** Exported for unit testing. */
export function parsePollIntervalMs(raw: string | undefined): number {
  const n = parsePositiveIntEnv("POLL_INTERVAL_MS", raw, 5_000);
  if (n < POLL_INTERVAL_MS_MIN) {
    throw new Error(
      `[circleup-indexer] POLL_INTERVAL_MS must be at least ${POLL_INTERVAL_MS_MIN}ms to avoid rate-limiting, got: "${raw}"`,
    );
  }
  return n;
}

const RPC_RETRY_MAX_ATTEMPTS_MAX = 20;

/** Exported for unit testing. */
export function parseRpcRetryMaxAttempts(raw: string | undefined): number {
  const n = parsePositiveIntEnv("RPC_RETRY_MAX_ATTEMPTS", raw, 4);
  if (n > RPC_RETRY_MAX_ATTEMPTS_MAX) {
    throw new Error(
      `[circleup-indexer] RPC_RETRY_MAX_ATTEMPTS must be at most ${RPC_RETRY_MAX_ATTEMPTS_MAX}, got: "${raw}"`,
    );
  }
  return n;
}

const RPC_RETRY_BASE_DELAY_MS_MAX = 30_000;

/** Exported for unit testing. */
export function parseRpcRetryBaseDelayMs(raw: string | undefined): number {
  const n = parsePositiveIntEnv("RPC_RETRY_BASE_DELAY_MS", raw, 500);
  if (n > RPC_RETRY_BASE_DELAY_MS_MAX) {
    throw new Error(
      `[circleup-indexer] RPC_RETRY_BASE_DELAY_MS must be at most ${RPC_RETRY_BASE_DELAY_MS_MAX}, got: "${raw}"`,
    );
  }
  return n;
}

const POLL_BACKOFF_INITIAL_MS_MIN = 100;
const POLL_BACKOFF_INITIAL_MS_MAX = 60_000;
const POLL_BACKOFF_MAX_MS_MAX = 300_000;

/** Exported for unit testing. */
export function parsePollBackoffInitialMs(raw: string | undefined): number {
  const n = parsePositiveIntEnv("POLL_BACKOFF_INITIAL_MS", raw, 1_000);
  if (n < POLL_BACKOFF_INITIAL_MS_MIN) {
    throw new Error(
      `[circleup-indexer] POLL_BACKOFF_INITIAL_MS must be at least ${POLL_BACKOFF_INITIAL_MS_MIN}ms, got: "${raw}"`,
    );
  }
  if (n > POLL_BACKOFF_INITIAL_MS_MAX) {
    throw new Error(
      `[circleup-indexer] POLL_BACKOFF_INITIAL_MS must be at most ${POLL_BACKOFF_INITIAL_MS_MAX}ms, got: "${raw}"`,
    );
  }
  return n;
}

/** Exported for unit testing. */
export function parsePollBackoffMaxMs(raw: string | undefined): number {
  const n = parsePositiveIntEnv("POLL_BACKOFF_MAX_MS", raw, 60_000);
  if (n > POLL_BACKOFF_MAX_MS_MAX) {
    throw new Error(
      `[circleup-indexer] POLL_BACKOFF_MAX_MS must be at most ${POLL_BACKOFF_MAX_MS_MAX}ms, got: "${raw}"`,
    );
  }
  return n;
}

/**
 * Parse the backoff multiplier, which must be a finite number > 1.
 * Exported for unit testing.
 */
export function parsePollBackoffMultiplier(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return 2.0;
  const n = parseFloat(raw);
  if (!isFinite(n) || n <= 1) {
    throw new Error(
      `[circleup-indexer] POLL_BACKOFF_MULTIPLIER must be a finite number greater than 1, got: "${raw}"`,
    );
  }
  return n;
}

/**
 * Parse POLL_CYCLE_WARN_MS — zero disables the watchdog warning.
 * Range: [0, 300_000]. Default: 20_000 ms.
 * Exported for unit testing.
 */
export function parsePollCycleWarnMs(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return 20_000;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(
      `[circleup-indexer] POLL_CYCLE_WARN_MS must be a non-negative integer, got: "${raw}"`,
    );
  }
  if (n > 300_000) {
    throw new Error(
      `[circleup-indexer] POLL_CYCLE_WARN_MS must be at most 300000ms, got: "${raw}"`,
    );
  }
  return n;
}

/**
 * Parse POLL_RPC_TIMEOUT_MS — 0 disables the per-call timeout.
 * Range: [0, 120_000]. Default: 30_000 ms.
 * Exported for unit testing.
 */
export function parsePollRpcTimeoutMs(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return 30_000;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(
      `[circleup-indexer] POLL_RPC_TIMEOUT_MS must be a non-negative integer, got: "${raw}"`,
    );
  }
  if (n > 120_000) {
    throw new Error(
      `[circleup-indexer] POLL_RPC_TIMEOUT_MS must be at most 120000ms, got: "${raw}"`,
    );
  }
  return n;
}

/**
 * Parse DB_POOL_MAX — maximum Postgres connections. Range: [1, 100]. Default: 10.
 * Exported for unit testing.
 */
export function parseDbPoolMax(raw: string | undefined): number {
  const n = parsePositiveIntEnv("DB_POOL_MAX", raw, 10);
  if (n > 100) {
    throw new Error(
      `[circleup-indexer] DB_POOL_MAX must be at most 100, got: "${raw}"`,
    );
  }
  return n;
}

/**
 * Parse DB_ACQUIRE_TIMEOUT_MS. Range: [50, 30_000]. Default: 5_000 ms.
 * Exported for unit testing.
 */
export function parseDbAcquireTimeoutMs(raw: string | undefined): number {
  const n = parsePositiveIntEnv("DB_ACQUIRE_TIMEOUT_MS", raw, 5_000);
  if (n < 50) {
    throw new Error(
      `[circleup-indexer] DB_ACQUIRE_TIMEOUT_MS must be at least 50ms, got: "${raw}"`,
    );
  }
  if (n > 30_000) {
    throw new Error(
      `[circleup-indexer] DB_ACQUIRE_TIMEOUT_MS must be at most 30000ms, got: "${raw}"`,
    );
  }
  return n;
}

/**
 * Parse DB_STATEMENT_TIMEOUT_MS. Range: [0, 300_000]. Default: 30_000 ms.
 * 0 disables the per-statement timeout.
 * Exported for unit testing.
 */
export function parseDbStatementTimeoutMs(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return 30_000;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(
      `[circleup-indexer] DB_STATEMENT_TIMEOUT_MS must be a non-negative integer, got: "${raw}"`,
    );
  }
  if (n > 300_000) {
    throw new Error(
      `[circleup-indexer] DB_STATEMENT_TIMEOUT_MS must be at most 300000ms, got: "${raw}"`,
    );
  }
  return n;
}

assertEnvVars();

export const DATABASE_URL = process.env.DATABASE_URL!;
export const STELLAR_RPC_URL = process.env.STELLAR_RPC_URL!;
export const CIRCLE_FACTORY_ADDRESS = process.env.CIRCLE_FACTORY_ADDRESS!;
export const REPUTATION_ADDRESS = process.env.REPUTATION_ADDRESS!;
export const USDC_ADDRESS = process.env.USDC_ADDRESS!;
export const STELLAR_NETWORK = parseStellarNetwork(process.env.STELLAR_NETWORK);
export const DEPLOYMENT_IDENTITY = getDeploymentIdentity(process.env);

// Network identity shared with deployment output. Optional for backwards
// compatibility, but when present it is validated against the contract
// addresses above so a mismatched network can never reach the indexer.
export const STELLAR_NETWORK_PASSPHRASE =
  process.env.STELLAR_NETWORK_PASSPHRASE?.trim() || undefined;
export const DEPLOYMENT_NETWORK_PASSPHRASE_FINGERPRINT =
  process.env.DEPLOYMENT_NETWORK_PASSPHRASE_FINGERPRINT?.trim() || undefined;

export const PORT = parsePositiveIntEnv("PORT", process.env.PORT, 3001);
export const START_LEDGER = parseStartLedger(process.env.START_LEDGER);
export const POLL_INTERVAL_MS = parsePollIntervalMs(process.env.POLL_INTERVAL_MS);
export const EVENTS_LIMIT = parseEventsLimit(process.env.EVENTS_LIMIT);

export const SHUTDOWN_GRACE_PERIOD_MS = parsePositiveIntEnv(
  "SHUTDOWN_GRACE_PERIOD_MS",
  process.env.SHUTDOWN_GRACE_PERIOD_MS,
  30_000,
);

export const DB_CONNECT_MAX_RETRIES = parseDbConnectMaxRetries(
  process.env.DB_CONNECT_MAX_RETRIES,
);

export const DB_CONNECT_BASE_DELAY_MS = parseDbConnectBaseDelayMs(
  process.env.DB_CONNECT_BASE_DELAY_MS,
);

export const RPC_RETRY_MAX_ATTEMPTS = parseRpcRetryMaxAttempts(
  process.env.RPC_RETRY_MAX_ATTEMPTS,
);

export const RPC_RETRY_BASE_DELAY_MS = parseRpcRetryBaseDelayMs(
  process.env.RPC_RETRY_BASE_DELAY_MS,
);

export const POLL_BACKOFF_INITIAL_MS = parsePollBackoffInitialMs(
  process.env.POLL_BACKOFF_INITIAL_MS,
);

export const POLL_BACKOFF_MAX_MS = parsePollBackoffMaxMs(
  process.env.POLL_BACKOFF_MAX_MS,
);

export const POLL_BACKOFF_MULTIPLIER = parsePollBackoffMultiplier(
  process.env.POLL_BACKOFF_MULTIPLIER,
);

export const POLL_CYCLE_WARN_MS = parsePollCycleWarnMs(process.env.POLL_CYCLE_WARN_MS);
export const POLL_RPC_TIMEOUT_MS = parsePollRpcTimeoutMs(process.env.POLL_RPC_TIMEOUT_MS);

export const DB_POOL_MAX = parseDbPoolMax(process.env.DB_POOL_MAX);
export const DB_ACQUIRE_TIMEOUT_MS = parseDbAcquireTimeoutMs(process.env.DB_ACQUIRE_TIMEOUT_MS);
export const DB_STATEMENT_TIMEOUT_MS = parseDbStatementTimeoutMs(process.env.DB_STATEMENT_TIMEOUT_MS);

// Polls remain serial; no additional database workers are created.
export const BACKFILL_MAX_LEDGERS = boundedInteger("BACKFILL_MAX_LEDGERS", process.env.BACKFILL_MAX_LEDGERS, 100, 10000);
export const BACKFILL_MAX_EVENTS = boundedInteger("BACKFILL_MAX_EVENTS", process.env.BACKFILL_MAX_EVENTS, 10000, 100000);
export const BACKFILL_MAX_PAGES = boundedInteger("BACKFILL_MAX_PAGES", process.env.BACKFILL_MAX_PAGES, 100, 1000);

// Export config object for callers that prefer a single import
export const config = {
  DATABASE_URL,
  STELLAR_RPC_URL,
  CIRCLE_FACTORY_ADDRESS,
  REPUTATION_ADDRESS,
  USDC_ADDRESS,
  STELLAR_NETWORK,
  PORT,
  START_LEDGER,
  POLL_INTERVAL_MS,
  EVENTS_LIMIT,
  SHUTDOWN_GRACE_PERIOD_MS,
  DB_CONNECT_MAX_RETRIES,
  DB_CONNECT_BASE_DELAY_MS,
  RPC_RETRY_MAX_ATTEMPTS,
  RPC_RETRY_BASE_DELAY_MS,
  POLL_BACKOFF_INITIAL_MS,
  POLL_BACKOFF_MAX_MS,
  POLL_BACKOFF_MULTIPLIER,
  POLL_CYCLE_WARN_MS,
  POLL_RPC_TIMEOUT_MS,
  DB_POOL_MAX,
  DB_ACQUIRE_TIMEOUT_MS,
  DB_STATEMENT_TIMEOUT_MS,
  BACKFILL_MAX_LEDGERS,
  BACKFILL_MAX_EVENTS,
  BACKFILL_MAX_PAGES,
};

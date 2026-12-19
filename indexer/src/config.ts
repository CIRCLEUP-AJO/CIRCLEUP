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
import * as os from "os";
import * as crypto from "crypto";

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
  /** Stable, order-independent fingerprint of the identity. */
  fingerprint: string;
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
  identity: Omit<DeploymentIdentity, "fingerprint">,
): string {
  const canonical = [
    identity.network,
    identity.rpcUrl,
    identity.contracts.circleFactory,
    identity.contracts.reputation,
    identity.contracts.usdc,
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
 * Build the canonical deployment identity from an env map. Exported for unit
 * testing.
 */
export function getDeploymentIdentity(env: Env = process.env): DeploymentIdentity {
  const base = {
    network: parseStellarNetwork(env.STELLAR_NETWORK),
    rpcUrl: (env.STELLAR_RPC_URL ?? "").trim(),
    contracts: {
      circleFactory: (env.CIRCLE_FACTORY_ADDRESS ?? "").trim(),
      reputation: (env.REPUTATION_ADDRESS ?? "").trim(),
      usdc: (env.USDC_ADDRESS ?? "").trim(),
    },
  };
  return { ...base, fingerprint: computeDeploymentFingerprint(base) };
}

/** Soroban contract IDs are C-prefixed, 56-char base32 strings. */
const SOROBAN_CONTRACT_ID_RE = /^C[A-Z2-7]{55}$/;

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

/** Hex-encoded SHA-256 fingerprint of a network passphrase. */
const PASSPHRASE_FINGERPRINT_RE = /^[0-9a-f]{64}$/;

type Env = Record<string, string | undefined>;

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
// Hard upper bounds prevent a misconfigured env var from creating an
// indefinitely long startup stall.  The retry ceiling (50) gives plenty of
// headroom for slow container orchestration while still terminating within a
// reasonable time.  The delay ceiling (60 s) stops exponential backoff from
// producing absurdly long waits on a badly-set base delay.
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

// Soroban RPC's getEvents rejects a limit above 10,000, so bound it here with
// a clear message rather than letting a typo'd env var surface as an opaque
// RPC error on the first poll.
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

// ── Poll interval ─────────────────────────────────────────────────────────────
// A poll interval below 500 ms would hammer the Soroban RPC endpoint and
// almost certainly trigger rate-limiting before returning any useful data.
// 500 ms is deliberately conservative — real deployments should use the
// default 5 s or higher.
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

// ── Soroban RPC retry ─────────────────────────────────────────────────────────
// Maximum number of attempts for a single RPC call before it is declared
// failed.  4 attempts with a 500 ms base delay (doubling each time) give a
// worst-case retry budget of ~3.5 s per call before the poll cycle fails.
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

// Base delay for the first RPC retry interval (ms).  Each retry doubles this
// with full jitter, so the actual worst-case ceiling is capped by
// RPC_RETRY_MAX_ATTEMPTS rather than the delay alone.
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

// ── Poll-cycle backoff ────────────────────────────────────────────────────────
// When the entire poll cycle fails (not just a single RPC call) these three
// parameters control the exponential backoff between retries.  They mirror the
// RPC retry params in intent but operate at the higher polling-loop level.
const POLL_BACKOFF_INITIAL_MS_MIN = 100;
const POLL_BACKOFF_INITIAL_MS_MAX = 60_000;
const POLL_BACKOFF_MAX_MS_MAX = 300_000; // 5 minutes absolute ceiling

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
 * Values ≤ 1 would prevent backoff from growing (or shrink it), making the
 * "exponential" label misleading. Exported for unit testing.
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

// ── Deployment identity ───────────────────────────────────────────────────────
// An indexer database's circles and checkpoints are derived from a particular
// network, factory, reputation contract, and token configuration.  Persisting a
// non-secret identity alongside indexer state lets startup detect a mismatch
// (e.g. a restart pointed at a different network or factory) instead of
// silently continuing an old cursor against a different source.
//
// The identity intentionally excludes credentials and any secret material.
// STELLAR_NETWORK_PASSPHRASE is the canonical network discriminator; if it is
// unset we fall back to the well-known public network passphrase so existing
// single-network deployments keep working.
const DEFAULT_NETWORK_PASSPHRASE = "Public Global Stellar Network ; September 2015";

export interface DeploymentIdentity {
  networkPassphrase: string;
  circleFactoryAddress: string;
  reputationAddress: string;
  usdcAddress: string;
}

/**
 * Build the canonical, non-secret deployment identity from the given env.
 * Exported for unit testing.
 */
export function getDeploymentIdentity(env: Env = process.env): DeploymentIdentity {
  return {
    networkPassphrase:
      env.STELLAR_NETWORK_PASSPHRASE?.trim() || DEFAULT_NETWORK_PASSPHRASE,
    circleFactoryAddress: (env.CIRCLE_FACTORY_ADDRESS ?? "").trim(),
    reputationAddress: (env.REPUTATION_ADDRESS ?? "").trim(),
    usdcAddress: (env.USDC_ADDRESS ?? "").trim(),
  };
}

/**
 * Deterministic SHA-256 hash of the canonical deployment identity.  Used as
 * the stored identity fingerprint so a mismatch can be reported without
 * leaking configuration details.  Exported for unit testing.
 */
export function hashDeploymentIdentity(identity: DeploymentIdentity): string {
  const canonical = JSON.stringify([
    identity.networkPassphrase,
    identity.circleFactoryAddress,
    identity.reputationAddress,
    identity.usdcAddress,
  ]);
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

// ── Poller lease / ownership ──────────────────────────────────────────────────
// Multiple replicas pointed at one database may otherwise poll the same ranges
// concurrently.  A database-backed lease with expiry and clear ownership
// ensures at most one poller advances a given deployment cursor at a time.
const POLLER_LEASE_TTL_MS_MIN = 1_000;
const POLLER_LEASE_TTL_MS_MAX = 600_000; // 10 minutes

/** Exported for unit testing. */
export function parsePollerLeaseEnabled(raw: string | undefined): boolean {
  if (raw === undefined || raw.trim() === "") return true;
  const v = raw.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(v)) return true;
  if (["0", "false", "no", "off"].includes(v)) return false;
  throw new Error(
    `[circleup-indexer] POLLER_LEASE_ENABLED must be a boolean (true/false), got: "${raw}"`,
  );
}

/** Exported for unit testing. */
export function parsePollerLeaseTtlMs(raw: string | undefined): number {
  const n = parsePositiveIntEnv("POLLER_LEASE_TTL_MS", raw, 30_000);
  if (n < POLLER_LEASE_TTL_MS_MIN) {
    throw new Error(
      `[circleup-indexer] POLLER_LEASE_TTL_MS must be at least ${POLLER_LEASE_TTL_MS_MIN}ms, got: "${raw}"`,
    );
  }
  if (n > POLLER_LEASE_TTL_MS_MAX) {
    throw new Error(
      `[circleup-indexer] POLLER_LEASE_TTL_MS must be at most ${POLLER_LEASE_TTL_MS_MAX}ms, got: "${raw}"`,
    );
  }
  return n;
}

/**
 * Parse POLLER_LEASE_RENEW_MS.  Must be strictly less than the lease TTL so a
 * live owner always renews before its lease expires.  Exported for unit testing.
 */
export function parsePollerLeaseRenewMs(raw: string | undefined, ttlMs: number): number {
  const n = parsePositiveIntEnv("POLLER_LEASE_RENEW_MS", raw, Math.floor(ttlMs / 3));
  if (n >= ttlMs) {
    throw new Error(
      `[circleup-indexer] POLLER_LEASE_RENEW_MS must be less than POLLER_LEASE_TTL_MS (${ttlMs}ms), got: "${raw}"`,
    );
  }
  return n;
}

/** Default poller identity: hostname + pid.  Exported for unit testing. */
export function defaultPollerId(): string {
  return `${os.hostname()}-${process.pid}`;
}

/** Exported for unit testing. */
export function parsePollerId(raw: string | undefined): string {
  const value = raw?.trim();
  return value && value.length > 0 ? value : defaultPollerId();
}

// ── Finality assumption ───────────────────────────────────────────────────────
// Defines what `last_ledger` means for this deployment.  'latest_observed'
// treats received ledger events as durable input; 'finalized' requires the
// ledger to be at least FINALITY_CONFIRMATION_LEDGERS behind the latest
// observed ledger before the cursor advances.
export type FinalityMode = "latest_observed" | "finalized";

const FINALITY_CONFIRMATION_LEDGERS_MAX = 1_000;

/** Exported for unit testing. */
export function parseFinalityMode(raw: string | undefined): FinalityMode {
  if (raw === undefined || raw.trim() === "") return "latest_observed";
  const v = raw.trim().toLowerCase();
  if (v === "latest_observed" || v === "finalized") return v;
  throw new Error(
    `[circleup-indexer] FINALITY_MODE must be one of "latest_observed" | "finalized", got: "${raw}"`,
  );
}

/** Exported for unit testing. */
export function parseFinalityConfirmationLedgers(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return 0;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(
      `[circleup-indexer] FINALITY_CONFIRMATION_LEDGERS must be a non-negative integer, got: "${raw}"`,
    );
  }
  if (n > FINALITY_CONFIRMATION_LEDGERS_MAX) {
    throw new Error(
      `[circleup-indexer] FINALITY_CONFIRMATION_LEDGERS must be at most ${FINALITY_CONFIRMATION_LEDGERS_MAX}, got: "${raw}"`,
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
export const STELLAR_NETWORK = process.env.STELLAR_NETWORK?.trim() || undefined;
export const STELLAR_NETWORK_PASSPHRASE =
  process.env.STELLAR_NETWORK_PASSPHRASE?.trim() || undefined;
export const DEPLOYMENT_NETWORK_PASSPHRASE_FINGERPRINT =
  process.env.DEPLOYMENT_NETWORK_PASSPHRASE_FINGERPRINT?.trim() || undefined;

export const DEPLOYMENT_IDENTITY = getDeploymentIdentity();
export const DEPLOYMENT_IDENTITY_HASH = hashDeploymentIdentity(DEPLOYMENT_IDENTITY);

export const POLLER_LEASE_ENABLED = parsePollerLeaseEnabled(process.env.POLLER_LEASE_ENABLED);
export const POLLER_LEASE_TTL_MS = parsePollerLeaseTtlMs(process.env.POLLER_LEASE_TTL_MS);
export const POLLER_LEASE_RENEW_MS = parsePollerLeaseRenewMs(
  process.env.POLLER_LEASE_RENEW_MS,
  POLLER_LEASE_TTL_MS,
);
export const POLLER_ID = parsePollerId(process.env.POLLER_ID);

export const FINALITY_MODE = parseFinalityMode(process.env.FINALITY_MODE);
export const FINALITY_CONFIRMATION_LEDGERS = parseFinalityConfirmationLedgers(
  process.env.FINALITY_CONFIRMATION_LEDGERS,
);

export const PORT = parsePositiveIntEnv("PORT", process.env.PORT, 3001);
export const START_LEDGER = parseStartLedger(process.env.START_LEDGER);
export const POLL_INTERVAL_MS = parsePollIntervalMs(process.env.POLL_INTERVAL_MS);
export const EVENTS_LIMIT = parseEventsLimit(process.env.EVENTS_LIMIT);

// Maximum milliseconds to wait for in-flight work (poll cycle + HTTP drain +
// pool close) to finish before forcing a hard process.exit(1).  Keeping this
// bounded prevents a hung RPC call or a slow DB write from stalling a
// rolling deployment indefinitely.  Default: 30 s — long enough for a
// single Soroban RPC call with retries to complete.
export const SHUTDOWN_GRACE_PERIOD_MS = parsePositiveIntEnv(
  "SHUTDOWN_GRACE_PERIOD_MS",
  process.env.SHUTDOWN_GRACE_PERIOD_MS,
  30_000,
);

// ── DB pool startup retry ─────────────────────────────────────────────────────
// How many times connectWithRetry() will attempt to acquire the first
// Postgres connection before aborting boot.  Each retry uses exponential
// backoff starting at DB_CONNECT_BASE_DELAY_MS.
// Default: 5 attempts (delays: 1 s, 2 s, 4 s, 8 s → max ~15 s total wait).
export const DB_CONNECT_MAX_RETRIES = parseDbConnectMaxRetries(
  process.env.DB_CONNECT_MAX_RETRIES,
);

// Base delay in milliseconds for the first retry interval.  Each subsequent
// retry doubles this value (exponential backoff without jitter, since this
// is a single-instance startup probe rather than a distributed load-spread
// concern).  Default: 1000 ms.
export const DB_CONNECT_BASE_DELAY_MS = parseDbConnectBaseDelayMs(
  process.env.DB_CONNECT_BASE_DELAY_MS,
);

// ── DB pool sizing and backpressure ──────────────────────────────────────────
// These three parameters define the backpressure policy for the Postgres
// connection pool.  Together they ensure that:
//   - DB demand is bounded (DB_POOL_MAX caps active connections).
//   - Overload is explicit: a caller that cannot acquire a connection within
//     DB_ACQUIRE_TIMEOUT_MS receives a PoolSaturationError instead of
//     queuing indefinitely.
//   - Individual queries cannot stall the pool forever: DB_STATEMENT_TIMEOUT_MS
//     causes Postgres to cancel a query that exceeds its budget, releasing the
//     connection for the next waiter.

/**
 * Parse DB_POOL_MAX — maximum Postgres connections the pool may hold open.
 * Range: [1, 100].  Default: 10.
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
 * Parse DB_ACQUIRE_TIMEOUT_MS — maximum milliseconds a caller will wait for a
 * free connection before receiving a PoolSaturationError.
 * Range: [50, 30_000].  Default: 5_000 ms.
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
 * Parse DB_STATEMENT_TIMEOUT_MS — milliseconds before Postgres cancels a
 * running query.  Applied as SET statement_timeout on every connection
 * checkout so a hung query releases its connection within a bounded time.
 * Range: [0, 300_000].  0 disables the per-statement timeout.
 * Default: 30_000 ms.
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

export const DB_POOL_MAX = parseDbPoolMax(process.env.DB_POOL_MAX);
export const DB_ACQUIRE_TIMEOUT_MS = parseDbAcquireTimeoutMs(process.env.DB_ACQUIRE_TIMEOUT_MS);
export const DB_STATEMENT_TIMEOUT_MS = parseDbStatementTimeoutMs(process.env.DB_STATEMENT_TIMEOUT_MS);
// Maximum retry attempts for a single RPC call (getLatestLedger, getEvents).
// Default: 4 attempts. Upper bound: 20.
export const RPC_RETRY_MAX_ATTEMPTS = parseRpcRetryMaxAttempts(
  process.env.RPC_RETRY_MAX_ATTEMPTS,
);

// Base delay for the first RPC retry, in ms.  Subsequent retries double this
// with full jitter.  Default: 500 ms. Upper bound: 30000 ms.
export const RPC_RETRY_BASE_DELAY_MS = parseRpcRetryBaseDelayMs(
  process.env.RPC_RETRY_BASE_DELAY_MS,
);

// ── Poll-cycle backoff ────────────────────────────────────────────────────────
// Initial interval before the first retry when the entire poll cycle fails.
// Default: 1000 ms. Range: [100, 60000] ms.
export const POLL_BACKOFF_INITIAL_MS = parsePollBackoffInitialMs(
  process.env.POLL_BACKOFF_INITIAL_MS,
);

// Maximum interval the poll-cycle backoff will grow to.  Default: 60000 ms.
// Upper bound: 300000 ms (5 min).
export const POLL_BACKOFF_MAX_MS = parsePollBackoffMaxMs(
  process.env.POLL_BACKOFF_MAX_MS,
);

// Exponential growth factor for poll-cycle backoff.  Must be > 1.
// Default: 2.0 (doubles each failure).
export const POLL_BACKOFF_MULTIPLIER = parsePollBackoffMultiplier(
  process.env.POLL_BACKOFF_MULTIPLIER,
);

// Polls remain serial; no additional database workers are created.
export const BACKFILL_MAX_LEDGERS = boundedInteger("BACKFILL_MAX_LEDGERS", process.env.BACKFILL_MAX_LEDGERS, 100, 10000);
export const BACKFILL_MAX_EVENTS = boundedInteger("BACKFILL_MAX_EVENTS", process.env.BACKFILL_MAX_EVENTS, 10000, 100000);
export const BACKFILL_MAX_PAGES = boundedInteger("BACKFILL_MAX_PAGES", process.env.BACKFILL_MAX_PAGES, 100, 1000);

// ── Poll-cycle watchdog ───────────────────────────────────────────────────────
// POLL_CYCLE_WARN_MS: when a single poll cycle (RPC fetch + DB write) exceeds
// this duration a structured warning is emitted at the "warn" level so
// operators can observe and alert on slow or stuck cycles before they delay
// shutdown or cascade into the backoff state.
//
// A cycle that hangs without rejecting is the primary risk: exponential
// backoff only fires after a failure, so a cycle that just takes a very long
// time (e.g. an RPC call that never returns, or a DB write waiting on a lock)
// is invisible without a watchdog.
//
// Setting this below POLL_INTERVAL_MS would fire on nearly every healthy
// cycle; we default to 4× the default poll interval (20 s) which covers
// several RPC retries + a DB commit while still giving operators an early
// signal before the SHUTDOWN_GRACE_PERIOD_MS is reached.
//
// 0 disables the watchdog warning.  Range: [0, 300_000].  Default: 20_000 ms.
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

// ── RPC call timeout ──────────────────────────────────────────────────────────
// POLL_RPC_TIMEOUT_MS bounds each individual Soroban RPC call (getLatestLedger
// and each getEvents page) so a call that connects but never receives a
// response does not hold the poll cycle open indefinitely.
//
// This is applied as an AbortSignal.timeout() on the underlying fetch inside
// withRpcRetry.  It caps one attempt, not the total retry budget; each retry
// starts a fresh timeout.  Set to 0 to rely on the OS/network stack's own
// connection timeout instead.
//
// The value must be large enough to accommodate slow Soroban RPCs under load
// (observed p99 ~8 s) while still allowing a failed attempt to be retried
// within the poll interval.  Default: 30_000 ms (covers RPC_RETRY_MAX_ATTEMPTS
// retries of 4× before the poll cycle gives up).  Range: [0, 120_000].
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

export const POLL_CYCLE_WARN_MS = parsePollCycleWarnMs(process.env.POLL_CYCLE_WARN_MS);
export const POLL_RPC_TIMEOUT_MS = parsePollRpcTimeoutMs(process.env.POLL_RPC_TIMEOUT_MS);

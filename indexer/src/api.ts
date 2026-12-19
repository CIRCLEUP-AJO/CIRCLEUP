import * as path from "node:path";
import { requestTracing } from "./requestTracing";
/**
 * CircleUp REST API
 *
 * GET /circles                         → list circles (paginated, sortable, status-filterable)
 *                                        ?status=  Pending|Active|Completed|Cancelled|Closed
 *                                        ?sort=    created_ledger|updated_at|round_amount|member_count|status
 *                                        ?order=   asc|desc  (default: desc)
 *                                        ?page=    positive integer (default: 1)
 *                                        ?limit=   1–100 (default: 20)
 * GET /circles/summary                 → circle counts by status (Pending/Active/Completed/Cancelled/Closed)
 * GET /circles/:address                → circle detail + members + rounds
 * GET /circles/:address/members        → members with reputation, contribution counts, and current-round status
 * GET /circles/:address/rounds         → all rounds grouped by round_index: payouts + contributions + defaults
 * GET /circles/:address/activity       → chronological event feed (join, contribute, payout, default, lifecycle)
 *                                        ordered by ledger ASC, event_position ASC; paginated
 *                                        ?page=  positive integer (default: 1)
 *                                        ?limit= 1–100 (default: 50)
 * GET /members/:member/circles         → circles the member belongs to (paginated, optional ?status=)
 *                                        ?status=  Pending|Active|Completed|Cancelled|Closed
 *                                        ?page=    positive integer (default: 1)
 *                                        ?limit=   1–100 (default: 20)
 * GET /members/:member/contributions   → member contribution history (optional ?circle=)
 * GET /reputation/:member              → member reputation score
 * GET /circles/:address/export.csv     → CSV of public member, contribution, default and payout
 *                                        records (bounded, deterministic, formula-safe)
 * GET /circles/:address/reconciliation → read-only comparison of indexed member order, status,
 *                                        current round and payouts with the contract's views
 * GET /indexer/state                   → indexer audit: last ledger + event counts + entity totals
 * GET /indexer/schema                  → schema versioning and migration status diagnostics
 * GET /indexer/deprecations            → active API deprecations (route, since, sunset, replacement)
 * GET /indexer/failures                → quarantined event-handler failures (skipped events)
 *                                        ?ledger=     restrict to one ledger
 *                                        ?eventId=    look up one RPC event id
 *                                        ?category=   decoder failure category
 *                                        ?replayStatus= pending|replayed|failed|skipped
 *                                        ?limit=      1–100 (default: 20)
 * POST /indexer/failures/:eventId/replay → mark a quarantined event for replay
 *                                        (bounded, idempotent; never advances the
 *                                        projection twice)
 * GET /health                          → health check (db + RPC status)
 *
 * DB helpers used: query<T> (many rows), queryOne<T> (0‥1 rows → T|null),
 * queryExact<T> (exactly 1 row or throws). The queryOne/queryExact helpers
 * replace the fragile `const [row] = await query(...)` destructuring pattern
 * that silently produced undefined when no row existed (see pool.ts).
 *
 * ── API deprecation & versioning policy (issue #149) ────────────────────────
 *
 * The routes above are the complete public HTTP surface of the indexer. They
 * are consumed by the app in this repository, by sdk/src (which mirrors the
 * response shapes in sdk/src/types.ts and sdk/src/indexerSchema.ts), and by
 * external tools. The contract below is what those consumers may rely on.
 *
 * PUBLIC SURFACE INVENTORY (source of truth — update this block whenever a
 * route, query parameter, response field, status enum value or numeric
 * encoding changes):
 *
 *   Route                                  Params / filters                         Response fields
 *   GET /openapi/v1.json                   —                                        OpenAPI document
 *   GET /health                            ?probe=liveness|readiness                health report
 *   GET /health/live, /livez               —                                        liveness
 *   GET /health/ready, /readyz             —                                        readiness
 *   GET /metrics                           ?format=json|prometheus                  metrics
 *   GET /circles                           ?status ?sort ?order ?page ?limit        circles[], pagination
 *   GET /circles/summary                   —                                        total, byStatus
 *   GET /circles/:address                  —                                        circle, members, latestLedger
 *   GET /circles/:address/members          —                                        members[], totals, roundDeadlineLedgers
 *   GET /circles/:address/rounds           —                                        rounds, currentRound, openRounds, pendingDefaults
 *   GET /circles/:address/history          ?page ?limit                             events[], pagination
 *   GET /circles/:address/activity         ?page ?limit ?cursor                     events[], pagination
 *   GET /circles/:address/audit            ?page ?limit                             events[], pagination
 *   GET /circles/:address/export.csv       —                                        text/csv
 *   GET /circles/:address/reconciliation   —                                        reconciliation report
 *   GET /members/:member/circles           ?status ?page ?limit                     circles[], pagination
 *   GET /members/:member/contributions     ?circle ?page ?limit ?cursor             contributions[], totalAmount, pagination
 *   GET /reputation/:member                ?circle ?page ?limit                     score, contributions, defaults, pagination
 *   GET /indexer/state                     —                                        lastLedger, eventCounts, entityCounts
 *   GET /indexer/health                    —                                        status, running, events, pollCycles
 *   GET /indexer/failures                  ?ledger ?eventId ?limit                  failures[], count, limit
 *   GET /indexer/schema                    —                                        migration status
 *
 *   Status enums: circle status is Pending|Active|Completed|Cancelled|Closed
 *   (Closed is indexer-only). Round status is completed|current|cancelled|open.
 *   Numeric encoding: see docs/INDEXER_NUMERIC_WIRE_FORMAT.md — base-unit
 *   amounts are decimal strings, persisted BIGINT columns are decimal strings,
 *   computed counts/ledgers are JSON safe integers.
 *
 * DEPRECATION SIGNAL
 *   A route, query parameter or response field entering its migration window
 *   is flagged with markDeprecated(res, { since, sunset, replacement }), which
 *   sets the standard `Deprecation` and `Sunset` response headers and adds a
 *   `deprecated` marker to the JSON body. The wire shape of the deprecated
 *   field itself is unchanged during the window, so existing consumers keep
 *   working while new consumers can migrate.
 *
 * SUPPORT WINDOW
 *   A deprecated field or endpoint remains supported for at least two minor
 *   releases or 90 days, whichever is longer, before it may be removed. The
 *   `Sunset` header carries the earliest removal date.
 *
 * VERSIONING
 *   The current unversioned routes are the v1 surface and stay compatible.
 *   Additive changes (new optional fields, new query params, new routes) do
 *   not need a version bump. A `/v2` prefix is reserved for non-additive
 *   changes only — removing or renaming a field, changing a status enum, or
 *   changing a numeric encoding — and must ship alongside the deprecated v1
 *   form for the full support window.
 */

import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { query, queryOne, queryExact, withTransaction, PoolSaturationError } from "./db/pool";
import { rpc, USDC, getIndexerMetrics, isIndexerRunning } from "./indexer";
import { STELLAR_RPC_URL } from "./config";
import {
  CSV_EXPORT_MAX_ROWS,
  CsvExportTooLargeError,
  buildCircleActivityCsv,
  exportFilename,
  resolveNetworkName,
  type ExportContributionRow,
  type ExportDefaultRow,
  type ExportMemberRow,
  type ExportPayoutRow,
} from "./csvExport";
import {
  createDbCircleSource,
  createRpcChainReader,
  isValidCircleAddress,
  reconcileCircle,
} from "./circleReconciliation";
import { groupCircleRounds } from "./groupRounds";
import { runAllHealthChecks, checkLiveness, checkReadiness } from "./health";
import {
  FAILURE_CATEGORIES,
  REPLAY_STATUSES,
  isUndefinedTable,
  listOpenEventFailures,
  markFailureForReplay,
  type FailureCategory,
  type ReplayStatus,
} from "./eventFailures";
import { redactAddress } from "./redact";
import { logApiCorsRejected, logApiRequest, logApiRequestError } from "./logger";
import type { MigrationHealth } from "./db/migrate";
import { encodeHistoryCursor, parseHistoryCursor } from "./historyCursor";
import { API_DEPRECATIONS, deprecationHeaders, findDeprecation } from "./apiDeprecation";

// ── Address validation ────────────────────────────────────────────────────────
//
// Stellar has two address namespaces:
//   G-prefix (56 base32 chars) — ed25519 public key (wallet / member address)
//   C-prefix (56 base32 chars) — Soroban contract ID (circle / factory / token)
//
// These regexes are intentionally inlined here so the indexer has no
// dependency on the app package's address module.
const STELLAR_PUBLIC_KEY_RE = /^G[A-Z2-7]{55}$/;
const SOROBAN_CONTRACT_ID_RE = /^C[A-Z2-7]{55}$/;

/** Returns true for a valid Stellar ed25519 public key (G-prefix, 56 chars). */
function isStellarPublicKey(addr: string): boolean {
  return STELLAR_PUBLIC_KEY_RE.test(addr);
}

/** Returns true for a valid Soroban contract ID (C-prefix, 56 chars). */
function isSorobanContractId(addr: string): boolean {
  return SOROBAN_CONTRACT_ID_RE.test(addr);
}

/**
 * Returns true for any valid canonical Stellar address — either a public key
 * or a Soroban contract ID.  Route params that may legitimately be either type
 * (e.g. `:member`, `:address`) should be validated with this function.
 */
function isCanonicalStellarAddress(addr: string): boolean {
  return isStellarPublicKey(addr) || isSorobanContractId(addr);
}

// ── CORS ─────────────────────────────────────────────────────────────────────
//
// ALLOWED_ORIGINS is a comma-separated allow-list, e.g.
// "https://app.circleup.xyz,https://staging.circleup.xyz". Only entries that
// are well-formed http(s) origins (scheme + host [+ port], no path/query) are
// honoured — malformed entries are dropped (dev) or, in production, treated
// as a configuration error (see buildCorsOptions below).
function isValidOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    // An Origin header is scheme + host [+ port] only — reject anything that
    // also carries a path, query string, or fragment.
    return `${parsed.protocol}//${parsed.host}` === origin;
  } catch {
    return false;
  }
}

function parseAllowedOrigins(raw: string | undefined): { origins: string[]; invalid: string[] } {
  const entries = (raw || "").split(",").map((o) => o.trim()).filter(Boolean);
  const origins: string[] = [];
  const invalid: string[] = [];
  for (const entry of entries) {
    (isValidOrigin(entry) ? origins : invalid).push(entry);
  }
  return { origins, invalid };
}

/**
 * Build the CORS options for the API.
 *
 * When `allowedOrigins` is omitted, the list is parsed from ALLOWED_ORIGINS.
 * An empty or entirely-invalid list falls back to allowing every origin in
 * development (with a warning) but throws in production — a service running
 * with `NODE_ENV=production` must never silently start wide open.
 *
 * Credentials are always disabled: the API is read-only and unauthenticated
 * (no cookies or HTTP auth are ever expected), so there is no case where a
 * cross-origin request needs `Access-Control-Allow-Credentials`.
 */
export function buildCorsOptions(
  allowedOrigins?: string[],
  { nodeEnv = process.env.NODE_ENV }: { nodeEnv?: string } = {},
): cors.CorsOptions {
  const isProduction = nodeEnv === "production";
  let origins: string[];

  if (allowedOrigins !== undefined) {
    origins = allowedOrigins;
  } else {
    const parsed = parseAllowedOrigins(process.env.ALLOWED_ORIGINS);
    if (parsed.invalid.length > 0) {
      const message =
        `[api] ALLOWED_ORIGINS contains invalid entries: ${parsed.invalid.join(", ")}. ` +
        `Each origin must be an absolute http(s) URL with no path, e.g. "https://app.circleup.xyz".`;
      if (isProduction) throw new Error(message);
      console.warn(`${message} Ignoring the invalid entries.`);
    }
    origins = parsed.origins;
  }

  if (origins.length === 0) {
    if (isProduction) {
      throw new Error(
        "[api] ALLOWED_ORIGINS must be set to a comma-separated list of allowed origins " +
          "when NODE_ENV=production. Refusing to start with CORS open to all origins.",
      );
    }
    console.warn(
      "[api] ALLOWED_ORIGINS is not set — allowing all origins. " +
        "Set ALLOWED_ORIGINS to a comma-separated list in production.",
    );
    return { origin: true, credentials: false };
  }

  return {
    origin(origin, callback) {
      // requests with no Origin header (curl, server-to-server, health checks)
      if (!origin || origins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    credentials: false,
  };
}

// ── Proxy trust (client identity for rate limiting) ──────────────────────────
//
// express-rate-limit keys requests by req.ip. Behind a reverse proxy (nginx,
// an ALB, Cloudflare) the real client address only appears in
// X-Forwarded-For, so Express must be told how many proxy hops to trust —
// left unset, every client is bucketed under the proxy's own IP (one shared
// limit for the whole service); trusted blindly (`trust proxy: true`), a
// client can forge X-Forwarded-For to reset its own limit on every request.
//
// TRUST_PROXY_HOPS: number of hops between the client and this process.
//   0 (default) — trust nothing; req.ip is the direct socket address. Correct
//                 for local dev and any deployment exposed directly.
//   N            — trust the Nth hop from the edge (e.g. 1 behind a single
//                  load balancer / reverse proxy).
function parseTrustProxyHops(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return 0;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(
      `[api] TRUST_PROXY_HOPS must be a non-negative integer, got: "${raw}"`,
    );
  }
  return n;
}

export const TRUST_PROXY_HOPS = parseTrustProxyHops(process.env.TRUST_PROXY_HOPS);

// ── Rate limiting ────────────────────────────────────────────────────────────
//
// List, detail, health, and history routes have different cost and abuse
// profiles, so each route class gets its own bucket instead of one global
// limit: a burst against the expensive list/history endpoints can no longer
// starve health checks or cheap detail reads, and vice versa. Every class
// shares RATE_LIMIT_WINDOW_MS but has its own max, independently tunable via
// env so operators can raise/lower a single class without touching the rest.
//
// Response body is the same generic message for every class and every 429 —
// it never reveals which limit was hit, its configured value, or anything
// else about the service's internals. standardHeaders (RateLimit-*,
// Retry-After) is enabled because those headers are the intended, documented
// way for a well-behaved client to back off; that is not an internal detail.

const RATE_LIMIT_WINDOW_MS = parseInt(
  process.env.RATE_LIMIT_WINDOW_MS || "60000",
  10,
);

/** Paginated, sortable, joined list — the most expensive read the API offers. */
const RATE_LIMIT_LIST_MAX = parseInt(process.env.RATE_LIMIT_LIST_MAX || "30", 10);
/** Single-entity / small-aggregate reads (circle detail, members, rounds, reputation, summary, indexer state). */
const RATE_LIMIT_DETAIL_MAX = parseInt(process.env.RATE_LIMIT_DETAIL_MAX || "100", 10);
/** Member contribution history — paginated and joined, walkable across many pages by an attacker. */
const RATE_LIMIT_HISTORY_MAX = parseInt(process.env.RATE_LIMIT_HISTORY_MAX || "30", 10);
/** Health checks are polled frequently by uptime monitors/load balancers and must stay reachable under load elsewhere. */
const RATE_LIMIT_HEALTH_MAX = parseInt(process.env.RATE_LIMIT_HEALTH_MAX || "300", 10);

function createRateLimiter(max: number) {
  return rateLimit({
    windowMs: RATE_LIMIT_WINDOW_MS,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests, please try again later" },
  });
}

const listRateLimiter = createRateLimiter(RATE_LIMIT_LIST_MAX);
const detailRateLimiter = createRateLimiter(RATE_LIMIT_DETAIL_MAX);
const historyRateLimiter = createRateLimiter(RATE_LIMIT_HISTORY_MAX);
const healthRateLimiter = createRateLimiter(RATE_LIMIT_HEALTH_MAX);

// ── Error helpers ────────────────────────────────────────────────────────────

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  return "Unknown error";
}

function sendError(res: Response, status: number, message: string, details?: unknown) {
  res.status(status).json({
    error: {
      message,
      details: details ?? null,
    },
  });
}

/**
 * Handle a thrown error from a database operation or API handler, converting
 * it to an appropriate HTTP response. PoolSaturationError returns 503 (Service
 * Unavailable) to signal backpressure; other errors return 500.
 */
function handleRequestError(res: Response, err: unknown, defaultMessage: string): void {
  if (err instanceof PoolSaturationError) {
    sendError(res, 503, "Service unavailable: database connection pool is saturated", {
      poolMax: err.poolMax,
      timeoutMs: err.timeoutMs,
    });
    return;
  }
  sendError(res, 500, defaultMessage, getErrorMessage(err));
}

// ── Deprecation signalling (issue #149) ─────────────────────────────────────
//
// See the policy block at the top of this file. markDeprecated() is the only
// supported way to announce a deprecation: it sets the standard `Deprecation`
// and `Sunset` headers (RFC 8594 / draft-dalal-deprecation-header) and records
// the marker on res.locals so the route can include it in its JSON body
// without changing the shape of the deprecated field itself.

export interface DeprecationInfo {
  /** Version or date the deprecation was announced, e.g. "1.4.0" or "2024-01-01". */
  since: string;
  /** Earliest date the field/endpoint may be removed, e.g. "2024-04-01". */
  sunset: string;
  /** Optional pointer to the replacement field, endpoint or doc. */
  replacement?: string;
}

/**
 * Flag the current response as deprecated. Call before sending the body; the
 * route then includes `deprecated: res.locals.deprecation` in its JSON payload
 * (or omits it when no deprecation is active).
 */
export function markDeprecated(res: Response, info: DeprecationInfo): void {
  res.setHeader("Deprecation", `version="${info.since}"`);
  res.setHeader("Sunset", info.sunset);
  if (info.replacement) {
    res.setHeader("Link", `<${info.replacement}>; rel="successor-version"`);
  }
  res.locals.deprecation = info;
}

// ── Pagination / query-param constants ───────────────────────────────────────

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

const SORTABLE_FIELDS = [
  "created_ledger",
  "updated_at",
  "round_amount",
  "member_count",
  "status",
] as const;
type SortableField = (typeof SORTABLE_FIELDS)[number];

// "Closed" is not a contract-enum variant — the contract records it as a
// boolean flag (DataKey::Closed), but the indexer projects it as a status
// string when it receives a circle/closed event.  Including it here lets
// callers filter GET /circles?status=Closed to retrieve fully-settled circles
// without a full scan and client-side filter.
const CIRCLE_STATUSES = ["Pending", "Active", "Completed", "Cancelled", "Closed"] as const;
type CircleStatus = (typeof CIRCLE_STATUSES)[number];

const HEALTH_CHECK_TIMEOUT_MS = 5_000;
void HEALTH_CHECK_TIMEOUT_MS; // retained for reference; checks now live in health.ts

// ── Numeric wire format (issue #897) ────────────────────────────────────────
//
// Every numeric response field has exactly one JSON representation; the
// per-field table lives in docs/INDEXER_NUMERIC_WIRE_FORMAT.md and is
// enforced by sdk/src/indexerSchema.ts:
//
//   • Base-unit amounts (NUMERIC: round_amount, collateral, amount, penalty,
//     totals) → decimal integer strings, never JSON numbers. pg already
//     returns NUMERIC as a string; never pass one through Number().
//   • Persisted BIGINT columns (row `ledger`, `created_ledger`,
//     `round_deadline_ledgers`) → decimal strings, exactly as pg returns them.
//   • Values the handler computes or converts (counts, page metadata,
//     latestLedger / lastLedger, deadline ledgers, activity `ledger`) → JSON
//     safe integers via toSafeInteger, which refuses to round silently.

/**
 * Convert a pg BIGINT / COUNT value to a JSON number, throwing instead of
 * silently rounding when it is outside Number's safe-integer range.
 */
export function toSafeInteger(value: string | number | bigint, field: string): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(n)) {
    throw new RangeError(`${field} is outside the JSON safe-integer range and cannot be serialised as a number`);
  }
  return n;
}

type ParseResult<T> = T | { error: string };

function isParseError<T>(result: ParseResult<T>): result is { error: string } {
  return typeof result === "object" && result !== null && "error" in result;
}

function parsePage(value: unknown): ParseResult<number> {
  if (value === undefined) return DEFAULT_PAGE;
  const n = Number(value);
  if (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(n) || n < 1 || n > Math.floor(Number.MAX_SAFE_INTEGER / MAX_LIMIT)) {
    return { error: "page must be a positive integer" };
  }
  return n;
}

function parseLimit(value: unknown): ParseResult<number> {
  if (value === undefined) return DEFAULT_LIMIT;
  const n = Number(value);
  if (typeof value !== "string" || !/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(n) || n < 1 || n > MAX_LIMIT) {
    return { error: `limit must be an integer between 1 and ${MAX_LIMIT}` };
  }
  return n;
}

function parseSort(value: unknown): ParseResult<SortableField> {
  if (value === undefined) return "created_ledger";
  if (
    typeof value === "string" &&
    (SORTABLE_FIELDS as readonly string[]).includes(value)
  ) {
    return value as SortableField;
  }
  return { error: `sort must be one of: ${SORTABLE_FIELDS.join(", ")}` };
}

function parseOrder(value: unknown): ParseResult<"asc" | "desc"> {
  if (value === undefined) return "desc";
  if (value === "asc" || value === "desc") return value;
  return { error: "order must be 'asc' or 'desc'" };
}

function parseStatus(value: unknown): ParseResult<CircleStatus | undefined> {
  if (value === undefined) return undefined;
  if (
    typeof value === "string" &&
    (CIRCLE_STATUSES as readonly string[]).includes(value)
  ) {
    return value as CircleStatus;
  }
  return { error: `status must be one of: ${CIRCLE_STATUSES.join(", ")}` };
}

// Stellar address: G-address (account) or C-address (contract), 56 base32 chars.
const STELLAR_ADDRESS_RE = /^[GC][A-Z2-7]{55}$/;

function isStellarAddress(value: string): boolean {
  return STELLAR_ADDRESS_RE.test(value);
}

function parseAddress(value: string | undefined, label: string): ParseResult<string> {
  if (!value || value.trim() === "") {
    return { error: `${label} is required` };
  }
  const trimmed = value.trim();
  if (!isStellarAddress(trimmed)) {
    return { error: `${label} must be a valid Stellar address (G… or C…, 56 characters)` };
  }
  return trimmed;
}

function parseCircleFilter(value: unknown): ParseResult<string | undefined> {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.trim() === "") {
    return { error: "circle must be a non-empty string" };
  }
  const trimmed = value.trim();
  if (!isStellarAddress(trimmed)) {
    return { error: "circle must be a valid Stellar address (G… or C…, 56 characters)" };
  }
  return trimmed;
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms);
    }),
  ]);
}

interface ComponentHealth {
  status: "ok" | "error";
  latencyMs?: number;
  error?: string;
}

async function checkComponentHealth(
  check: () => Promise<unknown>,
): Promise<ComponentHealth> {
  const start = Date.now();
  try {
    await withTimeout(check(), HEALTH_CHECK_TIMEOUT_MS);
    return { status: "ok", latencyMs: Date.now() - start };
  } catch (err) {
    return {
      status: "error",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

interface CircleRow {
  address: string;
  creator: string;
  round_amount: string;
  member_count: number;
  status: string;
  current_round: number;
  total_rounds: number;
  created_ledger: string;
  /** BIGINT — pg returns it as a decimal string. */
  round_deadline_ledgers: string | null;
  updated_at: string;
}

interface CircleMemberRow {
  circle_address: string;
  member_address: string;
  payout_order: number;
  join_order: number | null;
  collateral: string;
  defaults: number;
  joined_at: string | null;
  reputation_score: number | null;
}

interface CircleMemberWithContributionsRow extends CircleMemberRow {
  total_contributions: string;
  has_contributed_current_round: boolean;
}

interface CircleMemberTotalsRow {
  member_count: string;
  total_collateral: string;
  total_contributions: string;
}

interface ContributionRow {
  circle_address: string;
  member_address: string;
  round_index: number;
  amount: string;
  tx_hash: string;
  ledger: string;
  created_at: string;
}

interface PayoutRow {
  circle_address: string;
  recipient: string;
  round_index: number;
  amount: string;
  tx_hash: string;
  ledger: string;
  created_at: string;
}

interface DefaultRow {
  circle_address: string;
  member_address: string;
  round_index: number;
  penalty: string;
  tx_hash: string;
  ledger: string;
  created_at: string;
}

interface ReputationRow {
  member_address: string;
  score: number;
  updated_at: string;
}

interface ReputationContributionSummaryRow {
  circle_address: string;
  contributions: string;
  total_rounds: number;
}

interface ReputationDefaultSummaryRow {
  circle_address: string;
  count: string;
}

interface IndexerStateRow {
  last_ledger: string;
}

interface IndexerStateAuditRow {
  last_ledger: string;
  updated_at: string;
}

interface EventTypeCountRow {
  event_type: string | null;
  count: string;
}

interface EntityCountsSingleRow {
  circles: string;
  members: string;
  contributions: string;
  payouts: string;
  defaults: string;
}

interface CircleStatusCountRow {
  status: string;
  count: string;
}

// ── Route-level benchmark instrumentation (issue #1101) ─────────────────────
//
// The API performance baselines (see docs/API_PERFORMANCE_BASELINES.md and
// scripts/api-benchmark.ts) need two numbers per benchmarked route: request
// duration and the number of database queries the handler issued.
//
// Both are collected through an *optional* hook supplied to createApp(). When
// no hook is supplied — the normal production path — nothing is recorded and
// the only added cost is a single null check per request and per query. The
// benchmark harness passes a hook, so it can measure without any production
// code path being enabled by an environment variable or header.
//
// The hook is invoked once per request, after the response has been sent, with
// the route pattern (e.g. "/circles/:address/rounds"), the HTTP status code,
// the wall-clock duration in milliseconds, and the number of DB queries the
// handler issued while serving that request.

export interface RouteBenchmarkSample {
  /** Express route pattern, e.g. "/circles/:address/rounds". */
  route: string;
  /** HTTP method, e.g. "GET". */
  method: string;
  /** Final response status code. */
  statusCode: number;
  /** Wall-clock request duration in milliseconds (monotonic, sub-ms precision). */
  durationMs: number;
  /** Number of database queries issued while serving this request. */
  queryCount: number;
}

export type RouteBenchmarkHook = (sample: RouteBenchmarkSample) => void;

/**
 * Per-request query counter. Created only when a benchmark hook is installed;
 * otherwise the request carries no counter and the DB helpers below skip the
 * increment entirely.
 */
interface RequestQueryCounter {
  count: number;
}

const QUERY_COUNTER_KEY = "__circleupQueryCounter";

function getQueryCounter(res: Response): RequestQueryCounter | undefined {
  return (res.locals as Record<string, unknown>)[QUERY_COUNTER_KEY] as
    | RequestQueryCounter
    | undefined;
}

/**
 * Count one database query against the in-flight request, when instrumentation
 * is active. Exported so the benchmark harness (and tests) can assert on the
 * same accounting the handlers use.
 */
export function noteDbQuery(res: Response): void {
  const counter = getQueryCounter(res);
  if (counter) counter.count += 1;
}

export function createApp(options: {
  cachedMigrationHealth?: MigrationHealth | null;
  /** Returns true once the coordinated shutdown sequence has begun. */
  isShuttingDown?: () => boolean;
  /**
   * Optional benchmark hook (issue #1101). When provided, every request is
   * timed and its database query count is recorded, then reported to this
   * callback after the response finishes. Omit it in production: no timing,
   * no counting, no allocation.
   */
  onRouteBenchmark?: RouteBenchmarkHook;
} = {}) {
  const app = express();
  app.set("trust proxy", TRUST_PROXY_HOPS);
  app.use(requestTracing);
  app.use(cors({ ...buildCorsOptions(), exposedHeaders: ["X-Request-ID", "Deprecation", "Sunset", "Link"] }));
  app.use(express.json());

  // ── Shutdown gate ──────────────────────────────────────────────────────────
  //
  // The entrypoint owns the HTTP server and calls server.close() (stop
  // accepting new connections) followed by closeAllConnections() once the
  // bounded drain deadline elapses.  This middleware makes the transition
  // observable to handlers: once shutdown has begun, new requests are refused
  // with 503 + Connection: close so clients retry elsewhere instead of
  // starting work that would race the pool being closed.  Requests already
  // in flight are unaffected — they finish normally (or are cut off by
  // closeAllConnections at the deadline).
  //
  // Handlers in this module are all request-scoped: none of them schedule
  // timers, spawn background tasks, or hold a connection past the response,
  // so no additional cleanup is required here beyond refusing new work.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (options.isShuttingDown?.()) {
      res.setHeader("Connection", "close");
      res.setHeader("Retry-After", "1");
      sendError(res, 503, "Server is shutting down");
      return;
    }
    next();
  });

  // Issue 1101: optional per-request benchmark instrumentation. Installed only
  // when a hook is supplied, so production requests pay nothing beyond the
  // branch below.
  if (options.onRouteBenchmark) {
    const onRouteBenchmark = options.onRouteBenchmark;
    app.use((req: Request, res: Response, next: NextFunction) => {
      const startedAt = process.hrtime.bigint();
      (res.locals as Record<string, unknown>)[QUERY_COUNTER_KEY] = { count: 0 } satisfies RequestQueryCounter;
      res.on("finish", () => {
        const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
        const counter = getQueryCounter(res);
        // req.route is only populated once a route matched; fall back to the
        // raw path so unmatched requests are still attributable.
        const route =
          typeof req.route?.path === "string"
            ? `${req.baseUrl ?? ""}${req.route.path}`
            : req.path || "unmatched";
        onRouteBenchmark({
          route,
          method: req.method,
          statusCode: res.statusCode,
          durationMs,
          queryCount: counter?.count ?? 0,
        });
      });
      next();
    });
  }

  // Issue 97: Instrument HTTP requests with bounded route and status-code classes
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = Date.now();
    res.on("finish", () => {
      const durationMs = Date.now() - start;
      const path = req.path || "";
      let routeClass: RouteClass = "other";
      if (path.startsWith("/health") || path === "/livez" || path === "/readyz") {
        routeClass = "health";
      } else if (path === "/metrics") {
        routeClass = "metrics";
      } else if (
        path.endsWith("/export.csv") ||
        path.endsWith("/rounds") ||
        path.endsWith("/activity") ||
        path.endsWith("/members") ||
        path.includes("/contributions")
      ) {
        routeClass = "history";
      } else if (
        path === "/circles/summary" ||
        path.startsWith("/reputation/") ||
        /^\/circles\/[^/]+$/.test(path)
      ) {
        routeClass = "detail";
      } else if (
        path === "/circles" ||
        path

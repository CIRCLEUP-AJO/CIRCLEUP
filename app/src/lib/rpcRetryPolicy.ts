/**
 * Provider-aware rate and retry policy for indexer RPC polling.
 *
 * Issue #926: a single generic delay either overloads a struggling endpoint or
 * delays recovery unnecessarily. This module classifies every error into an
 * explicit retry category and derives a bounded wait from provider hints (a
 * Retry-After header or a JSON body field) while enforcing configured minimum
 * and maximum waits. Permanent errors surface immediately — they are never
 * retried, so users see feedback right away.
 *
 * ## Retry categories
 *
 * | Category        | Retryable | Default strategy                        |
 * |-----------------|-----------|------------------------------------------|
 * | rate_limited    | yes       | honour provider hint, then exponential   |
 * | timeout         | yes       | exponential + full jitter                |
 * | connection      | yes       | exponential + full jitter                |
 * | unavailable     | yes       | exponential + full jitter                |
 * | invalid_request | no        | surfaces immediately                     |
 * | auth_failure    | no        | surfaces immediately                     |
 * | unknown         | no        | surfaces immediately (safe default)      |
 *
 * ## Provider retry hints
 *
 * When a 429 response arrives the policy checks, in order:
 *   1. `Retry-After` HTTP header (integer seconds or HTTP-date string)
 *   2. `retryAfter` / `retry_after` field in a parsed JSON body
 *
 * The hint is clamped to [minWaitMs, maxWaitMs] so a misbehaving provider
 * cannot force an indefinitely long wait nor induce a thundering herd.
 *
 * ## Logging
 *
 * Every retry decision is logged via a structured `RpcRetryEvent` whose fields
 * are limited to safe, non-sensitive values: category, attempt number, computed
 * wait, and the label the caller supplied. Raw response bodies, headers, error
 * messages, and credentials are never included.
 */

// ─── Retry categories ─────────────────────────────────────────────────────────

/**
 * Coarse classification of an RPC error that determines retry behaviour.
 *
 * `rate_limited`    — HTTP 429 or provider message indicating throttling.
 *                     Retried; provider hint is honoured when present.
 * `timeout`         — The request exceeded its deadline (ETIMEDOUT, HTTP 504).
 *                     Retried with jittered exponential backoff.
 * `connection`      — Network-level failure: ECONNRESET, ECONNREFUSED, etc.
 *                     Retried with jittered exponential backoff.
 * `unavailable`     — HTTP 502 or 503 indicating transient server unavailability.
 *                     Retried with jittered exponential backoff.
 * `invalid_request` — HTTP 400 or provider decoding/validation error.
 *                     Never retried — the request itself is malformed.
 * `auth_failure`    — HTTP 401/403 or provider authentication error.
 *                     Never retried — credentials or permissions are wrong.
 * `unknown`         — Anything that does not match the above patterns.
 *                     Never retried by default; surfaces immediately.
 */
export type RpcErrorCategory =
  | "rate_limited"
  | "timeout"
  | "connection"
  | "unavailable"
  | "invalid_request"
  | "auth_failure"
  | "unknown";

// ─── Policy configuration ─────────────────────────────────────────────────────

/**
 * Bounds and attempt limits for the retry policy.
 * All durations are in milliseconds unless noted otherwise.
 */
export interface RpcRetryPolicyConfig {
  /**
   * Maximum number of attempts (first try + retries).
   * Must be ≥ 1. Values < 1 are clamped to 1.
   * Default: 4
   */
  maxAttempts?: number;
  /**
   * Base delay for exponential backoff on the first retry.
   * Default: 500 ms
   */
  baseDelayMs?: number;
  /**
   * Minimum wait between any two attempts, regardless of provider hint.
   * Default: 200 ms
   */
  minWaitMs?: number;
  /**
   * Maximum wait between any two attempts, regardless of provider hint.
   * Default: 30 000 ms (30 s)
   */
  maxWaitMs?: number;
}

const DEFAULT_MAX_ATTEMPTS  = 4;
const DEFAULT_BASE_DELAY_MS = 500;
const DEFAULT_MIN_WAIT_MS   = 200;
const DEFAULT_MAX_WAIT_MS   = 30_000;

// ─── Structured log event ─────────────────────────────────────────────────────

/**
 * Structured log entry emitted for every retry decision.
 *
 * Fields are limited to safe, non-sensitive values — no raw error messages,
 * response bodies, headers, or any value that could carry credentials.
 *
 * Consumers may forward these to a structured log aggregator, metrics backend,
 * or leave them on `console.warn` (the default sink used by `logRetry`).
 */
export interface RpcRetryEvent {
  /** Short label the caller supplied to identify the RPC call. */
  readonly label: string;
  /** Error category determined by `classifyRpcError`. */
  readonly category: RpcErrorCategory;
  /** Current attempt number (1-indexed). */
  readonly attempt: number;
  /** Maximum attempts configured for this call. */
  readonly maxAttempts: number;
  /**
   * Computed wait in milliseconds before the next attempt.
   * Absent on permanent failures (they are not retried).
   */
  readonly waitMs?: number;
  /**
   * `true` when the wait was derived from a provider Retry-After hint rather
   * than pure exponential backoff.
   */
  readonly hintUsed: boolean;
}

// ─── Error classification ─────────────────────────────────────────────────────

/**
 * Minimal interface for an error that may carry an HTTP status code.
 * Both `number` and `string` status values are accepted (some RPC clients use
 * strings; Soroban SDK throws objects with numeric `.status`).
 */
export interface RpcErrorLike {
  message?: string;
  status?: number | string;
  code?: string | number;
}

/**
 * Classify an RPC error into a retry category.
 *
 * The classification is deterministic (no I/O, no randomness) so it is easy
 * to test exhaustively. Priority order:
 *
 *   1. Numeric HTTP status code
 *   2. Node.js error code
 *   3. Message string patterns
 *
 * @param err  Any value thrown by an RPC call. `null`/`undefined` → `"unknown"`.
 */
export function classifyRpcError(err: unknown): RpcErrorCategory {
  if (err == null) return "unknown";

  const e = err as RpcErrorLike;
  const status = typeof e.status !== "undefined" ? Number(e.status) : NaN;
  const code   = typeof e.code === "string" ? e.code.toUpperCase() : "";
  const msg    = typeof e.message === "string" ? e.message.toLowerCase() : "";

  // ── HTTP status codes ──────────────────────────────────────────────────────

  if (!isNaN(status)) {
    if (status === 429)                    return "rate_limited";
    if (status === 401 || status === 403)  return "auth_failure";
    if (status === 400)                    return "invalid_request";
    if (status === 502 || status === 503)  return "unavailable";
    if (status === 504)                    return "timeout";
    // 5xx not already handled → treat as unavailable (server-side transient)
    if (status >= 500)                     return "unavailable";
    // 4xx not already handled → permanent client error
    if (status >= 400)                     return "invalid_request";
  }

  // ── Node.js / fetch error codes ────────────────────────────────────────────

  if (code === "ETIMEDOUT" || code === "ESOCKETTIMEDOUT") return "timeout";
  if (
    code === "ECONNRESET"   ||
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND"    ||
    code === "EAI_AGAIN"    ||
    code === "EPIPE"        ||
    code === "EHOSTUNREACH"
  ) {
    return "connection";
  }

  // ── Message string patterns ────────────────────────────────────────────────

  if (
    msg.includes("rate limit") ||
    msg.includes("too many requests") ||
    msg.includes("429") ||
    msg.includes("throttl")
  ) {
    return "rate_limited";
  }

  if (
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("gateway timeout")
  ) {
    return "timeout";
  }

  if (
    msg.includes("econnreset")  ||
    msg.includes("socket hang up") ||
    msg.includes("connection refused") ||
    msg.includes("network")     ||
    msg.includes("failed to fetch") ||
    msg.includes("fetch failed")
  ) {
    return "connection";
  }

  if (
    msg.includes("service unavailable") ||
    msg.includes("bad gateway") ||
    msg.includes("temporarily unavailable")
  ) {
    return "unavailable";
  }

  if (
    msg.includes("unauthorized") ||
    msg.includes("forbidden")    ||
    msg.includes("not authorized") ||
    msg.includes("authentication")
  ) {
    return "auth_failure";
  }

  if (
    msg.includes("bad request")     ||
    msg.includes("invalid request") ||
    msg.includes("malformed")       ||
    msg.includes("decode error")    ||
    msg.includes("parse error")
  ) {
    return "invalid_request";
  }

  return "unknown";
}

/**
 * Returns `true` when the error category should be retried.
 *
 * Permanent categories (`invalid_request`, `auth_failure`, `unknown`) return
 * `false` immediately so the caller surfaces them without burning retry budget.
 */
export function isRetryableCategory(category: RpcErrorCategory): boolean {
  switch (category) {
    case "rate_limited":
    case "timeout":
    case "connection":
    case "unavailable":
      return true;
    case "invalid_request":
    case "auth_failure":
    case "unknown":
    default:
      return false;
  }
}

// ─── Provider retry hints ─────────────────────────────────────────────────────

/**
 * Extract a provider retry hint from a Response object (or any value that
 * exposes a `headers` property with a `get` method).
 *
 * Checks, in order:
 *   1. `Retry-After` header — an integer number of seconds, or an HTTP-date
 *      string (RFC 7231 §7.1.3).
 *   2. `retryAfter` / `retry_after` fields in a JSON response body (if the
 *      body has already been parsed and attached as `parsedBody`).
 *
 * Returns the hint in **milliseconds**, clamped to `[minWaitMs, maxWaitMs]`.
 * Returns `null` when no actionable hint is present.
 *
 * @param response     The HTTP Response (or response-like) object.
 * @param parsedBody   Optional pre-parsed JSON body — avoids a second `.json()`
 *                     call when the caller already consumed the body stream.
 * @param minWaitMs    Minimum returned value (default: DEFAULT_MIN_WAIT_MS).
 * @param maxWaitMs    Maximum returned value (default: DEFAULT_MAX_WAIT_MS).
 */
export function extractProviderRetryHint(
  response: { headers?: { get?: (name: string) => string | null } } | null | undefined,
  parsedBody?: Record<string, unknown> | null,
  minWaitMs = DEFAULT_MIN_WAIT_MS,
  maxWaitMs = DEFAULT_MAX_WAIT_MS,
): number | null {
  // ── Retry-After header ─────────────────────────────────────────────────────
  const headerValue = response?.headers?.get?.("Retry-After") ?? null;
  if (headerValue !== null && headerValue.trim() !== "") {
    const hintMs = parseRetryAfterHeader(headerValue.trim());
    if (hintMs !== null) {
      return clamp(hintMs, minWaitMs, maxWaitMs);
    }
  }

  // ── JSON body fields ───────────────────────────────────────────────────────
  if (parsedBody != null) {
    const bodyHintSec =
      toPositiveNumber(parsedBody["retryAfter"]) ??
      toPositiveNumber(parsedBody["retry_after"]);
    if (bodyHintSec !== null) {
      return clamp(bodyHintSec * 1000, minWaitMs, maxWaitMs);
    }
  }

  return null;
}

/**
 * Parse a `Retry-After` header value into milliseconds.
 *
 * Accepts:
 *   - A non-negative integer string (seconds): `"30"` → 30 000 ms
 *   - An HTTP-date string: `"Wed, 21 Oct 2015 07:28:00 GMT"` → ms until that instant
 *
 * Returns `null` when the value is not parseable or refers to the past.
 */
function parseRetryAfterHeader(value: string): number | null {
  // Integer seconds
  if (/^\d+$/.test(value)) {
    const secs = parseInt(value, 10);
    return secs >= 0 ? secs * 1000 : null;
  }

  // HTTP-date string
  const ts = Date.parse(value);
  if (!isNaN(ts)) {
    const msUntil = ts - Date.now();
    return msUntil > 0 ? msUntil : null;
  }

  return null;
}

/** Convert `v` to a positive finite number, or return `null`. */
function toPositiveNumber(v: unknown): number | null {
  if (typeof v === "number" && isFinite(v) && v > 0) return v;
  if (typeof v === "string") {
    const n = Number(v);
    if (isFinite(n) && n > 0) return n;
  }
  return null;
}

/** Clamp `v` to [min, max]. */
function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), max);
}

// ─── Wait computation ─────────────────────────────────────────────────────────

/**
 * Compute the wait in milliseconds before the next retry attempt.
 *
 * Strategy:
 *   1. If `providerHintMs` is provided (and non-null), clamp it to bounds and
 *      add a small uniform jitter (up to 10 % of the hint) to spread retries
 *      from concurrent clients.
 *   2. Otherwise use full jitter exponential backoff:
 *      `random(0, min(maxWaitMs, baseDelayMs * 2^(attempt - 1)))`.
 *
 * Full jitter is used (not "equal jitter") so that at high concurrency the
 * retry distribution is as spread as possible, minimising thundering herds.
 *
 * @param attempt        1-indexed attempt number that just failed.
 * @param config         Policy configuration bounds.
 * @param providerHintMs Optional provider retry hint in ms (already extracted).
 * @param random         Injected RNG for deterministic tests (default: Math.random).
 */
export function computeWaitMs(
  attempt: number,
  config: Required<RpcRetryPolicyConfig>,
  providerHintMs: number | null,
  random: () => number = Math.random,
): number {
  if (providerHintMs !== null) {
    const clamped = clamp(providerHintMs, config.minWaitMs, config.maxWaitMs);
    // Add up to 10 % jitter so concurrent clients don't all retry at the same instant.
    const jitter = Math.floor(random() * clamped * 0.1);
    return clamp(clamped + jitter, config.minWaitMs, config.maxWaitMs);
  }

  // Full-jitter exponential backoff
  const ceiling = Math.min(config.maxWaitMs, config.baseDelayMs * 2 ** (attempt - 1));
  const wait = Math.floor(random() * ceiling);
  return clamp(wait, 0, config.maxWaitMs);
}

// ─── Structured logging ───────────────────────────────────────────────────────

/**
 * Log a retry decision as a structured event.
 *
 * Fields are limited to non-sensitive values (category, attempt numbers, wait).
 * Raw error messages, response bodies, and any value that could carry
 * credentials are never included.
 *
 * Injected `sink` defaults to `console.warn` for log-aggregator visibility.
 * Tests pass a no-op or capture function to avoid console noise.
 */
export function logRetry(
  event: RpcRetryEvent,
  sink: (event: RpcRetryEvent) => void = defaultLogSink,
): void {
  try {
    sink(event);
  } catch {
    // A broken log sink must never affect the retry path.
  }
}

function defaultLogSink(event: RpcRetryEvent): void {
  // eslint-disable-next-line no-console
  console.warn("[rpcRetryPolicy]", JSON.stringify(event));
}

// ─── Core retry runner ────────────────────────────────────────────────────────

/**
 * Run an async RPC call with the provider-aware retry policy.
 *
 * @param label      Short human-readable name for the call (logged but never
 *                   used as a key or echoed into error messages).
 * @param fn         The RPC call. It may return a `{ response?, body? }` hint
 *                   object alongside the result to let the policy inspect
 *                   provider headers, or simply throw on failure.
 * @param config     Policy configuration.
 * @param opts.signal      Optional AbortSignal — fires immediately when the
 *                         caller aborts; never retried.
 * @param opts.sleep       Injected sleep function for deterministic tests.
 * @param opts.random      Injected RNG for deterministic tests.
 * @param opts.logSink     Injected log sink for deterministic tests.
 * @param opts.getHint     Callback to extract a provider retry hint from the
 *                         most recent error (called only for `rate_limited`).
 *                         Returns milliseconds or null.
 *
 * Throws the last error when attempts are exhausted or when a permanent error
 * is encountered on any attempt.
 */
export async function withProviderAwareRetry<T>(
  label: string,
  fn: () => Promise<T>,
  config: RpcRetryPolicyConfig = {},
  opts: {
    signal?: AbortSignal;
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
    random?: () => number;
    logSink?: (event: RpcRetryEvent) => void;
    getHint?: (err: unknown) => number | null;
  } = {},
): Promise<T> {
  const resolved: Required<RpcRetryPolicyConfig> = {
    maxAttempts:  Math.max(1, config.maxAttempts  ?? DEFAULT_MAX_ATTEMPTS),
    baseDelayMs:  config.baseDelayMs ?? DEFAULT_BASE_DELAY_MS,
    minWaitMs:    config.minWaitMs   ?? DEFAULT_MIN_WAIT_MS,
    maxWaitMs:    config.maxWaitMs   ?? DEFAULT_MAX_WAIT_MS,
  };

  const sleep  = opts.sleep  ?? defaultSleep;
  const random = opts.random ?? Math.random;
  const logSink = opts.logSink;

  let lastErr: unknown;

  for (let attempt = 1; attempt <= resolved.maxAttempts; attempt++) {
    // Abort gate: check before every attempt so a signal that fires during a
    // backoff window is never followed by another RPC call.
    opts.signal?.throwIfAborted();

    try {
      return await fn();
    } catch (err) {
      lastErr = err;

      // Abort reasons propagate immediately — they are not RPC failures.
      if (opts.signal?.aborted) throw err;

      const category = classifyRpcError(err);
      const retryable = isRetryableCategory(category);

      if (!retryable || attempt === resolved.maxAttempts) {
        // Permanent failure or budget exhausted: surface immediately.
        const event: RpcRetryEvent = {
          label,
          category,
          attempt,
          maxAttempts: resolved.maxAttempts,
          hintUsed: false,
        };
        logRetry(event, logSink ?? defaultLogSink);
        break;
      }

      // Compute wait
      const providerHintMs = category === "rate_limited"
        ? (opts.getHint?.(err) ?? null)
        : null;

      const waitMs = computeWaitMs(attempt, resolved, providerHintMs, random);

      const event: RpcRetryEvent = {
        label,
        category,
        attempt,
        maxAttempts: resolved.maxAttempts,
        waitMs,
        hintUsed: providerHintMs !== null,
      };
      logRetry(event, logSink ?? defaultLogSink);

      await sleep(waitMs, opts.signal);
    }
  }

  throw lastErr;
}

// ─── Default sleep ────────────────────────────────────────────────────────────

/**
 * Default sleep that respects an AbortSignal.
 * Rejects with the signal's abort reason when the signal fires before the
 * timeout expires, so the retry loop exits promptly on cancellation.
 */
export function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const id = setTimeout(resolve, ms);
    if (!signal) return;
    const onAbort = () => {
      clearTimeout(id);
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    // Clean up the abort listener once the timer fires.
    const cleanId = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    clearTimeout(id);
    const onAbortClean = () => {
      clearTimeout(cleanId);
      reject(signal.reason);
    };
    signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbortClean, { once: true });
  });
}

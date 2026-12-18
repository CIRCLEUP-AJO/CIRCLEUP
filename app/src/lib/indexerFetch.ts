/**
 * Read-only indexer transport with provider-aware retry policy (issue #926).
 *
 * The response exposes X-Request-ID for diagnostics.
 * Retry behaviour is governed by `rpcRetryPolicy` — connection blips, rate
 * limits, and service unavailability are retried with bounded exponential
 * backoff; timeout and permanent errors surface immediately.
 */

import {
  classifyRpcError,
  isRetryableCategory,
  extractProviderRetryHint,
  computeWaitMs,
  logRetry,
  defaultSleep,
  type RpcRetryPolicyConfig,
  type RpcRetryEvent,
} from "./rpcRetryPolicy";

/** Deadline for a single server-rendered indexer request. */
export const INDEXER_TIMEOUT_MS = 5_000;

/**
 * Default retry policy for indexer reads.
 *
 * Up to 3 attempts (first try + 2 retries) with a 400 ms base delay,
 * a 200 ms minimum wait, and a 15 s maximum wait. These defaults are
 * conservative enough to survive provider-side transient blips without
 * delaying SSR renders past a user-visible threshold.
 */
export const INDEXER_RETRY_POLICY: Required<RpcRetryPolicyConfig> = {
  maxAttempts:  3,
  baseDelayMs:  400,
  minWaitMs:    200,
  maxWaitMs:    15_000,
};

/** Error category for a request that exceeded its deadline. */
export class IndexerTimeoutError extends Error {
  readonly category = "timeout" as const;
  constructor(message = "Indexer request timed out") {
    super(message);
    this.name = "IndexerTimeoutError";
  }
}

/** Error category for a network-level failure (connection refused, reset, etc.). */
export class IndexerNetworkError extends Error {
  readonly category = "network" as const;
  constructor(message = "Indexer network error", options?: { cause?: unknown }) {
    super(message, options);
    this.name = "IndexerNetworkError";
  }
}

function isAbortError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    (err as { name?: unknown }).name === "AbortError"
  );
}

function isTimeoutError(err: unknown): boolean {
  return (
    err instanceof IndexerTimeoutError ||
    (typeof err === "object" &&
      err !== null &&
      "name" in err &&
      (err as { name?: unknown }).name === "TimeoutError")
  );
}

/**
 * In-flight request deduplication. Parallel Suspense consumers that request the
 * same read share one bounded request (and therefore one bounded retry budget)
 * rather than multiplying retries.
 */
const inflight = new Map<string, Promise<Response>>();

function requestKey(input: string | URL, init: RequestInit): string {
  const method = (init.method ?? "GET").toUpperCase();
  const url = typeof input === "string" ? input : input.toString();
  return `${method} ${url}`;
}

function buildHeaders(init: RequestInit): Headers {
  const headers = new Headers(init.headers);
  headers.set("X-Request-ID", globalThis.crypto.randomUUID());
  return headers;
}

/**
 * Perform a single fetch attempt, normalising errors into typed classes.
 * Returns the raw `Response` on success (including non-2xx — callers check
 * the status themselves so rate-limit hints can be extracted from the response
 * before the error is thrown).
 */
async function performFetch(
  input: string | URL,
  init: RequestInit,
  signal: AbortSignal,
): Promise<Response> {
  try {
    return await fetch(input, { ...init, headers: buildHeaders(init), signal });
  } catch (err) {
    if (isTimeoutError(err) || (signal.aborted && signal.reason instanceof IndexerTimeoutError)) {
      throw new IndexerTimeoutError();
    }
    if (isAbortError(err)) {
      // External cancellation (e.g. request aborted by the runtime).
      throw err;
    }
    throw new IndexerNetworkError("Indexer network error", { cause: err });
  }
}

/**
 * Build an error-like value for the retry classifier from an HTTP Response
 * that carries a non-2xx status code.  Only the status is included — the
 * response body and headers are never placed into an error message.
 */
function responseToErrorLike(response: Response): { status: number; message: string } {
  return { status: response.status, message: `HTTP ${response.status}` };
}

/**
 * Perform a bounded read against the indexer with provider-aware retries.
 *
 * - Applies an explicit per-attempt deadline via `AbortSignal.timeout`.
 * - Classifies response status codes and error types with `classifyRpcError`.
 * - Retries retryable failures (connection, rate-limit, unavailable, timeout)
 *   up to `INDEXER_RETRY_POLICY.maxAttempts` with bounded jittered backoff.
 * - Honours provider Retry-After hints for HTTP 429 responses.
 * - Surfaces permanent failures (400, 401, 403, unknown) on the first attempt.
 * - Deduplicates concurrent identical reads so retries do not multiply.
 * - Never logs raw response bodies, headers, or error messages.
 *
 * @param input    URL or string to fetch.
 * @param init     Standard fetch options (method must be GET or HEAD).
 * @param _policy  Retry policy override — injected in tests to remove I/O waits.
 * @param _sleep   Sleep override — injected in tests for deterministic timing.
 * @param _logSink Log sink override — injected in tests to suppress console output.
 */
export function indexerFetch(
  input: string | URL,
  init: RequestInit = {},
  _policy: Required<RpcRetryPolicyConfig> = INDEXER_RETRY_POLICY,
  _sleep: (ms: number, signal?: AbortSignal) => Promise<void> = defaultSleep,
  _logSink?: (event: RpcRetryEvent) => void,
): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  if (!["GET", "HEAD"].includes(method)) {
    throw new TypeError("indexerFetch only supports reads");
  }

  const key = requestKey(input, init);
  const existing = inflight.get(key);
  if (existing) {
    return existing;
  }

  const run = async (): Promise<Response> => {
    let lastError: unknown;
    const maxAttempts = method === "GET" ? _policy.maxAttempts : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const signal = AbortSignal.timeout(INDEXER_TIMEOUT_MS);

      let response: Response | undefined;
      try {
        response = await performFetch(input, init, signal);
      } catch (err) {
        lastError = err;

        // Abort errors (external cancellation or timeout) propagate immediately.
        if (isAbortError(err) || isTimeoutError(err)) {
          throw err;
        }

        const category = classifyRpcError(err);
        const retryable = isRetryableCategory(category);

        if (!retryable || attempt >= maxAttempts) {
          const event: RpcRetryEvent = {
            label: "indexerFetch",
            category,
            attempt,
            maxAttempts,
            hintUsed: false,
          };
          logRetry(event, _logSink);
          throw err;
        }

        const waitMs = computeWaitMs(attempt, _policy, null);
        const event: RpcRetryEvent = {
          label: "indexerFetch",
          category,
          attempt,
          maxAttempts,
          waitMs,
          hintUsed: false,
        };
        logRetry(event, _logSink);
        await _sleep(waitMs);
        continue;
      }

      // We have a Response. Check the status.
      if (response.ok) {
        return response;
      }

      // Non-2xx: classify and decide whether to retry.
      const errLike = responseToErrorLike(response);
      const category = classifyRpcError(errLike);
      const retryable = isRetryableCategory(category);

      if (!retryable || attempt >= maxAttempts) {
        const event: RpcRetryEvent = {
          label: "indexerFetch",
          category,
          attempt,
          maxAttempts,
          hintUsed: false,
        };
        logRetry(event, _logSink);
        // Return the response so callers can inspect status/body themselves.
        return response;
      }

      // Retryable non-2xx (e.g. 429, 503): extract provider hint if available.
      let providerHintMs: number | null = null;
      if (category === "rate_limited") {
        providerHintMs = extractProviderRetryHint(
          response,
          null,
          _policy.minWaitMs,
          _policy.maxWaitMs,
        );
      }

      const waitMs = computeWaitMs(attempt, _policy, providerHintMs);
      const event: RpcRetryEvent = {
        label: "indexerFetch",
        category,
        attempt,
        maxAttempts,
        waitMs,
        hintUsed: providerHintMs !== null,
      };
      logRetry(event, _logSink);
      lastError = new IndexerNetworkError(`HTTP ${response.status}`);
      await _sleep(waitMs);
    }

    throw lastError instanceof Error ? lastError : new IndexerNetworkError();
  };

  const promise = run().finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, promise);
  return promise;
}
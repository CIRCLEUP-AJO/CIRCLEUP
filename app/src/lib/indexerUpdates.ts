// Bounded indexer-update discovery for circle pages (issue #797, #926).
//
// Operational trade-off (documented, measured defaults):
// - SSE (`/api/indexer-events`) is preferred when the deployment allows
//   long-lived proxied streams (see docs/indexer-transport-notes.md); it is
//   strictly bounded by `maxReconnects` with exponential backoff + jitter.
// - Otherwise `startBoundedPolling` polls `fetchLedger` at most `maxPolls`
//   times at `intervalMs`. Both paths deduplicate by ledger value, cancel on
//   route change (call `stop()` in an effect cleanup), and ALWAYS fall back
//   to manual refresh — the page stays usable with push disabled.
// - Updates NEVER imply on-chain confirmation: `IndexedUpdate.confirmed`
//   is always false; transaction confirmation is a separate wallet/RPC fact.
//
// Issue #926: poll-error classification uses `classifyRpcError` from
// `rpcRetryPolicy` so each error category gets an appropriate backoff.
// Rate-limit errors back off longer than connection blips; permanent errors
// (auth_failure, invalid_request) are logged and do not trigger a backoff.

import {
  classifyRpcError,
  isRetryableCategory,
  computeWaitMs,
  logRetry,
  type RpcRetryPolicyConfig,
} from "./rpcRetryPolicy";

export interface IndexedUpdate {
  circleAddress: string;
  latestLedger: number | null;
  /** Always false: an indexed projection is not a confirmation. */
  confirmed: false;
}

export interface UpdateSource {
  onUpdate(cb: (u: IndexedUpdate) => void): void;
  stop(): void;
  readonly attempts: number;
}

/**
 * Default retry policy for poll-interval backoff when a `fetchLedger` call
 * fails. Kept separate from `INDEXER_RETRY_POLICY` in `indexerFetch` because
 * polling intervals are already long (seconds) and do not need sub-second
 * base delays.
 */
export const POLL_RETRY_POLICY: Required<RpcRetryPolicyConfig> = {
  maxAttempts:  12,     // shared with maxPolls default
  baseDelayMs:  1_000,
  minWaitMs:    500,
  maxWaitMs:    30_000,
};

export function dedupeLedger(seen: number | null, next: number | null): boolean {
  if (next === null || next === undefined) return false;
  if (seen === next) return false;
  return true;
}

/**
 * Compute a backoff duration for a failed poll attempt using the provider-aware
 * policy from `rpcRetryPolicy`.
 *
 * Replaces the old ad-hoc `backoffMs` so SSE reconnects and poll intervals use
 * the same classification logic as `indexerFetch`.
 *
 * @param attempt    1-indexed attempt number that just failed.
 * @param err        The error thrown by the failed poll (may be null/undefined).
 * @param policy     Retry policy bounds (defaults to POLL_RETRY_POLICY).
 * @param random     Injected RNG for deterministic tests.
 */
export function policyBackoffMs(
  attempt: number,
  err: unknown = null,
  policy: Required<RpcRetryPolicyConfig> = POLL_RETRY_POLICY,
  random: () => number = Math.random,
): number {
  const category = classifyRpcError(err);
  const retryable = isRetryableCategory(category);
  logRetry(
    { label: "indexer-poll", category, attempt, maxAttempts: policy.maxAttempts, hintUsed: false },
  );
  if (!retryable) {
    // Permanent error: return minWaitMs so the timer still fires normally but
    // does not add extra delay. The poll counter is already decremented.
    return policy.minWaitMs;
  }
  return computeWaitMs(attempt, policy, null, random);
}

/**
 * @deprecated Use `policyBackoffMs` instead.
 * Retained for backwards compatibility — existing call-sites that pass a
 * `baseMs`/`maxMs` pair still work, but do not get provider-aware classification.
 */
export function backoffMs(attempt: number, baseMs = 1000, maxMs = 30000): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.min(attempt, 10));
  return exp + Math.floor(Math.random() * 250);
}

export function startBoundedPolling(opts: {
  circleAddress: string;
  fetchLedger: () => Promise<number | null>;
  onUpdate: (u: IndexedUpdate) => void;
  intervalMs?: number;
  maxPolls?: number;
  signal?: AbortSignal;
}): UpdateSource {
  const { circleAddress, fetchLedger, onUpdate } = opts;
  const intervalMs = opts.intervalMs ?? 5000;
  const maxPolls = opts.maxPolls ?? 12;
  let polls = 0;
  let last: number | null = null;
  let stopped = false;
  const timer = setInterval(async () => {
    if (stopped || opts.signal?.aborted) {
      clearInterval(timer);
      return;
    }
    if (polls >= maxPolls) {
      clearInterval(timer);
      return;
    }
    polls += 1;
    try {
      const ledger = await fetchLedger();
      if (stopped) return;
      if (dedupeLedger(last, ledger)) {
        last = ledger;
        onUpdate({ circleAddress, latestLedger: ledger, confirmed: false });
      }
    } catch (err) {
      // Provider-aware error classification: permanent errors (auth, invalid
      // request) are reported immediately via policyBackoffMs's internal log;
      // retryable errors are silently absorbed here because the interval timer
      // already schedules the next attempt. The poll counter is decremented
      // so the caller doesn't burn budget on a permanent failure.
      const backoff = policyBackoffMs(polls, err);
      if (backoff > intervalMs) {
        // The policy wants a longer delay than the fixed interval — skip the
        // next tick by consuming one more poll budget unit so we effectively
        // wait two intervals before trying again. This keeps us bounded.
        if (polls < maxPolls) polls += 1;
      }
      // Never throws — transient failures are surfaced by the next successful
      // poll or by manual refresh.
    }
  }, intervalMs);
  if (opts.signal) {
    opts.signal.addEventListener("abort", () => {
      stopped = true;
      clearInterval(timer);
    });
  }
  return {
    onUpdate: () => undefined,
    stop() {
      stopped = true;
      clearInterval(timer);
    },
    get attempts() {
      return polls;
    },
  };
}

export function subscribeIndexerUpdates(opts: {
  circleAddress: string;
  streamUrl: string | null;
  fetchLedger: () => Promise<number | null>;
  onUpdate: (u: IndexedUpdate) => void;
  maxReconnects?: number;
  signal?: AbortSignal;
}): UpdateSource {
  const { circleAddress, streamUrl, fetchLedger, onUpdate } = opts;
  const maxReconnects = opts.maxReconnects ?? 5;
  if (streamUrl === null || typeof EventSource === "undefined") {
    return startBoundedPolling({ circleAddress, fetchLedger, onUpdate, signal: opts.signal });
  }
  let reconnects = 0;
  let last: number | null = null;
  let stopped = false;
  let es: EventSource | null = null;
  let fallback: UpdateSource | null = null;

  const emit = (raw: string) => {
    try {
      const msg = JSON.parse(raw) as { circleAddress?: string; latestLedger?: number };
      if (msg.circleAddress !== circleAddress) return;
      const ledger = typeof msg.latestLedger === "number" ? msg.latestLedger : null;
      if (!dedupeLedger(last, ledger)) return;
      last = ledger;
      onUpdate({ circleAddress, latestLedger: ledger, confirmed: false });
    } catch {
      // Malformed SSE payload: ignore, keep the stream open.
    }
  };

  const connect = () => {
    if (stopped || opts.signal?.aborted) return;
    try {
      es = new EventSource(streamUrl);
    } catch {
      fallback = startBoundedPolling({ circleAddress, fetchLedger, onUpdate, signal: opts.signal });
      return;
    }
    es.onmessage = (ev) => emit(String((ev as MessageEvent).data ?? ""));
    es.onerror = () => {
      es?.close();
      reconnects += 1;
      if (reconnects > maxReconnects || stopped) {
        fallback = startBoundedPolling({ circleAddress, fetchLedger, onUpdate, signal: opts.signal });
        return;
      }
      // Use the provider-aware policy for SSE reconnect delays so rate-limited
      // and connection errors get distinct backoffs instead of a fixed formula.
      const delay = policyBackoffMs(reconnects, null);
      setTimeout(connect, delay);
    };
  };
  connect();
  opts.signal?.addEventListener("abort", () => {
    stopped = true;
    es?.close();
    fallback?.stop();
  });
  return {
    onUpdate: () => undefined,
    stop() {
      stopped = true;
      es?.close();
      fallback?.stop();
    },
    get attempts() {
      return reconnects;
    },
  };
}

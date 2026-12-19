/**
 * Tests for the provider-aware RPC retry policy (issue #926).
 *
 * Coverage:
 *   - classifyRpcError: all categories from HTTP status, Node.js code, message string
 *   - isRetryableCategory: retryable vs permanent
 *   - extractProviderRetryHint: Retry-After header (integer, HTTP-date), JSON body
 *   - computeWaitMs: provider hint clamping & jitter, full-jitter backoff bounds
 *   - withProviderAwareRetry:
 *       - immediate success (no sleep)
 *       - transient error → retries → succeeds (recovery reset)
 *       - permanent error surfaces on attempt 1 (never retried)
 *       - rate_limited with provider hint uses hint-derived wait
 *       - attempt limit enforced
 *       - abort signal exits immediately
 *       - no credentials / sensitive values in log events
 */

import { describe, it, expect, vi } from "vitest";
import {
  classifyRpcError,
  isRetryableCategory,
  extractProviderRetryHint,
  computeWaitMs,
  withProviderAwareRetry,
  type RpcRetryEvent,
  type RpcRetryPolicyConfig,
} from "./rpcRetryPolicy";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** No-op sleep — makes tests synchronous. */
const noSleep = async (_ms: number): Promise<void> => {};

/** Deterministic RNG returning a fixed value. */
const fixedRandom = (v: number) => () => v;

// ─── classifyRpcError ─────────────────────────────────────────────────────────

describe("classifyRpcError", () => {
  it("returns 'unknown' for null", () => {
    expect(classifyRpcError(null)).toBe("unknown");
  });

  it("returns 'unknown' for undefined", () => {
    expect(classifyRpcError(undefined)).toBe("unknown");
  });

  // HTTP status codes
  it("classifies HTTP 429 as rate_limited", () => {
    expect(classifyRpcError({ status: 429, message: "Too Many Requests" })).toBe("rate_limited");
  });

  it("classifies HTTP 401 as auth_failure", () => {
    expect(classifyRpcError({ status: 401, message: "Unauthorized" })).toBe("auth_failure");
  });

  it("classifies HTTP 403 as auth_failure", () => {
    expect(classifyRpcError({ status: 403, message: "Forbidden" })).toBe("auth_failure");
  });

  it("classifies HTTP 400 as invalid_request", () => {
    expect(classifyRpcError({ status: 400, message: "Bad Request" })).toBe("invalid_request");
  });

  it("classifies HTTP 502 as unavailable", () => {
    expect(classifyRpcError({ status: 502, message: "Bad Gateway" })).toBe("unavailable");
  });

  it("classifies HTTP 503 as unavailable", () => {
    expect(classifyRpcError({ status: 503, message: "Service Unavailable" })).toBe("unavailable");
  });

  it("classifies HTTP 504 as timeout", () => {
    expect(classifyRpcError({ status: 504, message: "Gateway Timeout" })).toBe("timeout");
  });

  it("classifies HTTP 500 as unavailable (generic 5xx)", () => {
    expect(classifyRpcError({ status: 500, message: "Internal Server Error" })).toBe("unavailable");
  });

  it("classifies HTTP 422 as invalid_request (4xx not already handled)", () => {
    expect(classifyRpcError({ status: 422, message: "Unprocessable Entity" })).toBe("invalid_request");
  });

  // Node.js error codes
  it("classifies ETIMEDOUT as timeout", () => {
    expect(classifyRpcError({ code: "ETIMEDOUT", message: "operation timed out" })).toBe("timeout");
  });

  it("classifies ECONNRESET as connection", () => {
    expect(classifyRpcError({ code: "ECONNRESET", message: "socket hang up" })).toBe("connection");
  });

  it("classifies ECONNREFUSED as connection", () => {
    expect(classifyRpcError({ code: "ECONNREFUSED", message: "connection refused" })).toBe("connection");
  });

  it("classifies ENOTFOUND as connection", () => {
    expect(classifyRpcError({ code: "ENOTFOUND", message: "DNS lookup failed" })).toBe("connection");
  });

  it("classifies EAI_AGAIN as connection", () => {
    expect(classifyRpcError({ code: "EAI_AGAIN", message: "DNS temporary failure" })).toBe("connection");
  });

  it("classifies EPIPE as connection", () => {
    expect(classifyRpcError({ code: "EPIPE", message: "broken pipe" })).toBe("connection");
  });

  it("classifies EHOSTUNREACH as connection", () => {
    expect(classifyRpcError({ code: "EHOSTUNREACH", message: "host unreachable" })).toBe("connection");
  });

  // Message string patterns
  it("classifies 'rate limit exceeded' message as rate_limited", () => {
    expect(classifyRpcError(new Error("rate limit exceeded"))).toBe("rate_limited");
  });

  it("classifies 'too many requests' message as rate_limited", () => {
    expect(classifyRpcError(new Error("too many requests"))).toBe("rate_limited");
  });

  it("classifies 'throttled' message as rate_limited", () => {
    expect(classifyRpcError(new Error("request was throttled by provider"))).toBe("rate_limited");
  });

  it("classifies 'request timeout' message as timeout", () => {
    expect(classifyRpcError(new Error("request timeout"))).toBe("timeout");
  });

  it("classifies 'timed out' message as timeout", () => {
    expect(classifyRpcError(new Error("the request timed out"))).toBe("timeout");
  });

  it("classifies 'failed to fetch' message as connection", () => {
    expect(classifyRpcError(new Error("failed to fetch"))).toBe("connection");
  });

  it("classifies 'network' message as connection", () => {
    expect(classifyRpcError(new Error("network error"))).toBe("connection");
  });

  it("classifies 'service unavailable' message as unavailable", () => {
    expect(classifyRpcError(new Error("service unavailable"))).toBe("unavailable");
  });

  it("classifies 'bad gateway' message as unavailable", () => {
    expect(classifyRpcError(new Error("bad gateway encountered"))).toBe("unavailable");
  });

  it("classifies 'unauthorized' message as auth_failure", () => {
    expect(classifyRpcError(new Error("unauthorized"))).toBe("auth_failure");
  });

  it("classifies 'authentication' message as auth_failure", () => {
    expect(classifyRpcError(new Error("authentication required"))).toBe("auth_failure");
  });

  it("classifies 'malformed' message as invalid_request", () => {
    expect(classifyRpcError(new Error("malformed request body"))).toBe("invalid_request");
  });

  it("classifies 'decode error' message as invalid_request", () => {
    expect(classifyRpcError(new Error("decode error at offset 12"))).toBe("invalid_request");
  });

  it("returns 'unknown' for HostError (non-transient contract error)", () => {
    expect(classifyRpcError(new Error("HostError: Value(UnexpectedType)"))).toBe("unknown");
  });

  it("returns 'unknown' for a plain string thrown as an error", () => {
    expect(classifyRpcError("something broke")).toBe("unknown");
  });
});

// ─── isRetryableCategory ──────────────────────────────────────────────────────

describe("isRetryableCategory", () => {
  it("rate_limited is retryable", () => {
    expect(isRetryableCategory("rate_limited")).toBe(true);
  });

  it("timeout is retryable", () => {
    expect(isRetryableCategory("timeout")).toBe(true);
  });

  it("connection is retryable", () => {
    expect(isRetryableCategory("connection")).toBe(true);
  });

  it("unavailable is retryable", () => {
    expect(isRetryableCategory("unavailable")).toBe(true);
  });

  it("invalid_request is NOT retryable", () => {
    expect(isRetryableCategory("invalid_request")).toBe(false);
  });

  it("auth_failure is NOT retryable", () => {
    expect(isRetryableCategory("auth_failure")).toBe(false);
  });

  it("unknown is NOT retryable", () => {
    expect(isRetryableCategory("unknown")).toBe(false);
  });
});

// ─── extractProviderRetryHint ─────────────────────────────────────────────────

describe("extractProviderRetryHint", () => {
  function makeResponse(retryAfter: string | null): { headers: { get: (n: string) => string | null } } {
    return {
      headers: {
        get: (name: string) =>
          name.toLowerCase() === "retry-after" ? retryAfter : null,
      },
    };
  }

  it("returns null when response is null", () => {
    expect(extractProviderRetryHint(null)).toBeNull();
  });

  it("extracts integer Retry-After header as milliseconds", () => {
    expect(extractProviderRetryHint(makeResponse("30"))).toBe(30_000);
  });

  it("extracts Retry-After: 0 as minWaitMs (clamped)", () => {
    // 0 seconds → 0 ms, clamped up to minWaitMs default (200)
    expect(extractProviderRetryHint(makeResponse("0"))).toBe(200);
  });

  it("clamps Retry-After above maxWaitMs to maxWaitMs", () => {
    // 999 seconds → 999 000 ms → clamped to 30 000
    expect(extractProviderRetryHint(makeResponse("999"))).toBe(30_000);
  });

  it("extracts HTTP-date Retry-After header", () => {
    // 10 seconds in the future
    const future = new Date(Date.now() + 10_000).toUTCString();
    const hint = extractProviderRetryHint(makeResponse(future));
    expect(hint).toBeGreaterThanOrEqual(200);
    expect(hint).toBeLessThanOrEqual(30_000);
  });

  it("returns null for a past HTTP-date Retry-After header", () => {
    const past = new Date(Date.now() - 5_000).toUTCString();
    expect(extractProviderRetryHint(makeResponse(past))).toBeNull();
  });

  it("returns null for an empty Retry-After header", () => {
    expect(extractProviderRetryHint(makeResponse(""))).toBeNull();
  });

  it("returns null for a non-parseable Retry-After header", () => {
    expect(extractProviderRetryHint(makeResponse("bananas"))).toBeNull();
  });

  it("extracts retryAfter from JSON body when no header present", () => {
    const response = makeResponse(null);
    const body = { retryAfter: 5 };
    expect(extractProviderRetryHint(response, body)).toBe(5_000);
  });

  it("extracts retry_after (snake_case) from JSON body", () => {
    const response = makeResponse(null);
    const body = { retry_after: "10" };
    expect(extractProviderRetryHint(response, body)).toBe(10_000);
  });

  it("header takes precedence over body field", () => {
    const response = makeResponse("2");     // 2 seconds → 2 000 ms
    const body = { retryAfter: 60 };       // 60 seconds → 60 000 ms, clamped to 30 000
    expect(extractProviderRetryHint(response, body)).toBe(2_000);
  });

  it("respects custom min/max bounds", () => {
    const response = makeResponse("1");    // 1 second → 1 000 ms
    // With min=2000 it should clamp up
    expect(extractProviderRetryHint(response, null, 2_000, 10_000)).toBe(2_000);
  });

  it("ignores negative retryAfter body field", () => {
    const response = makeResponse(null);
    const body = { retryAfter: -5 };
    expect(extractProviderRetryHint(response, body)).toBeNull();
  });
});

// ─── computeWaitMs ────────────────────────────────────────────────────────────

describe("computeWaitMs", () => {
  const cfg = {
    maxAttempts: 4,
    baseDelayMs: 500,
    minWaitMs:   200,
    maxWaitMs:   30_000,
  };

  it("uses provider hint when present (clamped to bounds)", () => {
    // hint = 2 000 ms, random = 0 → jitter = 0, result = 2 000
    const wait = computeWaitMs(1, cfg, 2_000, fixedRandom(0));
    expect(wait).toBeGreaterThanOrEqual(2_000);
    expect(wait).toBeLessThanOrEqual(2_200); // up to 10 % jitter
  });

  it("clamps provider hint below minWaitMs up to minWaitMs", () => {
    const wait = computeWaitMs(1, cfg, 50, fixedRandom(0));
    expect(wait).toBe(cfg.minWaitMs);
  });

  it("clamps provider hint above maxWaitMs to maxWaitMs", () => {
    const wait = computeWaitMs(1, cfg, 999_999, fixedRandom(0));
    expect(wait).toBe(cfg.maxWaitMs);
  });

  it("without hint: attempt 1 delay is in [0, baseDelayMs]", () => {
    for (let i = 0; i < 20; i++) {
      const wait = computeWaitMs(1, cfg, null);
      expect(wait).toBeGreaterThanOrEqual(0);
      expect(wait).toBeLessThanOrEqual(cfg.baseDelayMs);
    }
  });

  it("without hint: attempt 2 delay is in [0, baseDelayMs * 2]", () => {
    for (let i = 0; i < 20; i++) {
      const wait = computeWaitMs(2, cfg, null);
      expect(wait).toBeGreaterThanOrEqual(0);
      expect(wait).toBeLessThanOrEqual(cfg.baseDelayMs * 2);
    }
  });

  it("without hint: delay is bounded by maxWaitMs at high attempt numbers", () => {
    for (let i = 0; i < 20; i++) {
      const wait = computeWaitMs(100, cfg, null);
      expect(wait).toBeLessThanOrEqual(cfg.maxWaitMs);
    }
  });

  it("fixed random=0 produces wait of 0 for backoff (full jitter lower bound)", () => {
    const wait = computeWaitMs(1, cfg, null, fixedRandom(0));
    expect(wait).toBe(0);
  });

  it("fixed random=1 produces wait near ceiling for backoff", () => {
    const wait = computeWaitMs(1, cfg, null, fixedRandom(0.9999));
    expect(wait).toBeGreaterThanOrEqual(cfg.baseDelayMs - 1);
    expect(wait).toBeLessThanOrEqual(cfg.baseDelayMs);
  });
});

// ─── withProviderAwareRetry ───────────────────────────────────────────────────

describe("withProviderAwareRetry", () => {
  const noLog = (_event: RpcRetryEvent) => {};
  const cfg: RpcRetryPolicyConfig = { maxAttempts: 4, baseDelayMs: 100, minWaitMs: 10, maxWaitMs: 500 };

  it("returns the result immediately on first-attempt success (no sleep, no log)", async () => {
    const sleeps: number[] = [];
    const logs: RpcRetryEvent[] = [];
    const result = await withProviderAwareRetry(
      "test",
      async () => "ok",
      cfg,
      { sleep: async (ms) => { sleeps.push(ms); }, logSink: (e) => logs.push(e) },
    );
    expect(result).toBe("ok");
    expect(sleeps).toHaveLength(0);
    expect(logs).toHaveLength(0);
  });

  it("retries a connection error and succeeds on second attempt", async () => {
    let calls = 0;
    const result = await withProviderAwareRetry(
      "fetch-ledger",
      async () => {
        calls++;
        if (calls < 2) throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
        return "recovered";
      },
      cfg,
      { sleep: noSleep, logSink: noLog },
    );
    expect(result).toBe("recovered");
    expect(calls).toBe(2);
  });

  it("retries a timeout error up to maxAttempts, then throws", async () => {
    let calls = 0;
    await expect(
      withProviderAwareRetry(
        "poll",
        async () => {
          calls++;
          throw Object.assign(new Error("timed out"), { code: "ETIMEDOUT" });
        },
        cfg,
        { sleep: noSleep, logSink: noLog },
      ),
    ).rejects.toThrow("timed out");
    expect(calls).toBe(cfg.maxAttempts);
  });

  it("surfaces a permanent (invalid_request) error on attempt 1 — never retried", async () => {
    let calls = 0;
    await expect(
      withProviderAwareRetry(
        "decode",
        async () => {
          calls++;
          throw Object.assign(new Error("bad request: malformed body"), { status: 400 });
        },
        cfg,
        { sleep: noSleep, logSink: noLog },
      ),
    ).rejects.toThrow("malformed body");
    expect(calls).toBe(1);
  });

  it("surfaces an auth_failure error on attempt 1 — never retried", async () => {
    let calls = 0;
    await expect(
      withProviderAwareRetry(
        "auth",
        async () => {
          calls++;
          throw Object.assign(new Error("Unauthorized"), { status: 401 });
        },
        cfg,
        { sleep: noSleep, logSink: noLog },
      ),
    ).rejects.toThrow("Unauthorized");
    expect(calls).toBe(1);
  });

  it("uses provider hint wait for rate_limited errors", async () => {
    const sleeps: number[] = [];
    let calls = 0;
    await withProviderAwareRetry(
      "rate-test",
      async () => {
        calls++;
        if (calls < 2) throw Object.assign(new Error("rate limit"), { status: 429 });
        return "ok";
      },
      { maxAttempts: 3, baseDelayMs: 500, minWaitMs: 10, maxWaitMs: 60_000 },
      {
        sleep: async (ms) => { sleeps.push(ms); },
        logSink: noLog,
        getHint: () => 3_000, // fake provider says wait 3 s
        random: fixedRandom(0),
      },
    );
    expect(calls).toBe(2);
    expect(sleeps).toHaveLength(1);
    // Hint of 3 000 ms, jitter = 0 (random=0), result = 3 000
    expect(sleeps[0]).toBe(3_000);
  });

  it("falls back to exponential backoff when no hint provided for rate_limited", async () => {
    const sleeps: number[] = [];
    let calls = 0;
    await withProviderAwareRetry(
      "rate-no-hint",
      async () => {
        calls++;
        if (calls < 2) throw Object.assign(new Error("too many requests"), { status: 429 });
        return "ok";
      },
      { maxAttempts: 3, baseDelayMs: 200, minWaitMs: 10, maxWaitMs: 10_000 },
      {
        sleep: async (ms) => { sleeps.push(ms); },
        logSink: noLog,
        getHint: () => null, // no hint
        random: fixedRandom(0.5),
      },
    );
    expect(sleeps).toHaveLength(1);
    // With random=0.5 and baseDelay=200, attempt 1 ceiling=200, wait = floor(0.5*200)=100
    expect(sleeps[0]).toBe(100);
  });

  it("logs structured events for each retry decision — no sensitive values", async () => {
    const logs: RpcRetryEvent[] = [];
    let calls = 0;
    await withProviderAwareRetry(
      "sensitive-label",
      async () => {
        calls++;
        if (calls < 3) throw Object.assign(new Error("ECONNRESET"), { code: "ECONNRESET" });
        return "done";
      },
      cfg,
      { sleep: noSleep, logSink: (e) => logs.push(e) },
    );
    expect(logs).toHaveLength(2); // two retries before success on attempt 3
    for (const log of logs) {
      expect(log.label).toBe("sensitive-label");
      expect(log.category).toBe("connection");
      expect(log.maxAttempts).toBe(cfg.maxAttempts);
      // Verify no raw message, header, or credential in log
      expect(JSON.stringify(log)).not.toContain("ECONNRESET");
      expect(JSON.stringify(log)).not.toContain("socket");
    }
  });

  it("hintUsed is true when provider hint was used for rate_limited", async () => {
    const logs: RpcRetryEvent[] = [];
    let calls = 0;
    await withProviderAwareRetry(
      "hint-log",
      async () => {
        calls++;
        if (calls < 2) throw Object.assign(new Error("rate limit"), { status: 429 });
        return "ok";
      },
      cfg,
      {
        sleep: noSleep,
        logSink: (e) => logs.push(e),
        getHint: () => 1_000,
        random: fixedRandom(0),
      },
    );
    expect(logs[0].hintUsed).toBe(true);
  });

  it("hintUsed is false when no hint was available", async () => {
    const logs: RpcRetryEvent[] = [];
    let calls = 0;
    await withProviderAwareRetry(
      "no-hint-log",
      async () => {
        calls++;
        if (calls < 2) throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
        return "ok";
      },
      cfg,
      { sleep: noSleep, logSink: (e) => logs.push(e), random: fixedRandom(0) },
    );
    expect(logs[0].hintUsed).toBe(false);
  });

  it("maxAttempts:1 means no retries — fails immediately on transient error", async () => {
    let calls = 0;
    await expect(
      withProviderAwareRetry(
        "no-retry",
        async () => {
          calls++;
          throw Object.assign(new Error("ECONNRESET"), { code: "ECONNRESET" });
        },
        { maxAttempts: 1 },
        { sleep: noSleep, logSink: noLog },
      ),
    ).rejects.toThrow();
    expect(calls).toBe(1);
  });

  it("abort signal fires before retry — exits immediately without another call", async () => {
    const controller = new AbortController();
    let calls = 0;
    const promise = withProviderAwareRetry(
      "abort-test",
      async () => {
        calls++;
        // Abort on the first failure, before the retry would be scheduled
        controller.abort(new DOMException("user cancelled", "AbortError"));
        throw Object.assign(new Error("ECONNRESET"), { code: "ECONNRESET" });
      },
      cfg,
      { sleep: noSleep, logSink: noLog, signal: controller.signal },
    );
    await expect(promise).rejects.toThrow();
    expect(calls).toBe(1);
  });

  it("recovery resets cleanly across independent calls", async () => {
    // First call: needs 3 attempts to succeed
    let c1 = 0;
    const r1 = await withProviderAwareRetry(
      "call-1",
      async () => {
        c1++;
        if (c1 < 3) throw Object.assign(new Error("ECONNRESET"), { code: "ECONNRESET" });
        return "r1";
      },
      { ...cfg, maxAttempts: 5 },
      { sleep: noSleep, logSink: noLog },
    );
    expect(r1).toBe("r1");
    expect(c1).toBe(3);

    // Second call: starts fresh — attempt counter is not shared
    let c2 = 0;
    const r2 = await withProviderAwareRetry(
      "call-2",
      async () => {
        c2++;
        if (c2 < 2) throw Object.assign(new Error("ECONNRESET"), { code: "ECONNRESET" });
        return "r2";
      },
      { ...cfg, maxAttempts: 5 },
      { sleep: noSleep, logSink: noLog },
    );
    expect(r2).toBe("r2");
    expect(c2).toBe(2); // fresh start, not 2 + previous c1
  });

  it("waitMs in log event is within configured bounds for backoff", async () => {
    const logs: RpcRetryEvent[] = [];
    let calls = 0;
    await withProviderAwareRetry(
      "bounds-check",
      async () => {
        calls++;
        if (calls < 3) throw Object.assign(new Error("ECONNRESET"), { code: "ECONNRESET" });
        return "ok";
      },
      { maxAttempts: 5, baseDelayMs: 300, minWaitMs: 0, maxWaitMs: 2_000 },
      { sleep: noSleep, logSink: (e) => logs.push(e) },
    );
    for (const log of logs) {
      if (log.waitMs !== undefined) {
        expect(log.waitMs).toBeGreaterThanOrEqual(0);
        expect(log.waitMs).toBeLessThanOrEqual(2_000);
      }
    }
  });
});

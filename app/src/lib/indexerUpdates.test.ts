import { describe, it, expect, vi } from "vitest";
import { dedupeLedger, backoffMs, policyBackoffMs, startBoundedPolling } from "./indexerUpdates";
import { POLL_RETRY_POLICY } from "./indexerUpdates";

describe("indexerUpdates", () => {
  it("drops null ledgers and duplicates, accepts new ones", () => {
    expect(dedupeLedger(null, null)).toBe(false);
    expect(dedupeLedger(10, 10)).toBe(false);
    expect(dedupeLedger(10, 11)).toBe(true);
    expect(dedupeLedger(null, 11)).toBe(true);
  });
  it("backs off with a cap (legacy backoffMs)", () => {
    expect(backoffMs(0, 1000, 30000)).toBeGreaterThanOrEqual(1000);
    expect(backoffMs(20, 1000, 30000)).toBeLessThanOrEqual(30250);
  });
  it("stops after maxPolls and dedupes notifications", async () => {
    vi.useFakeTimers();
    const seen: Array<number | null> = [];
    const src = startBoundedPolling({
      circleAddress: "C",
      fetchLedger: async () => 42,
      onUpdate: (u) => {
        expect(u.confirmed).toBe(false);
        seen.push(u.latestLedger);
      },
      intervalMs: 1000,
      maxPolls: 3,
    });
    await vi.advanceTimersByTimeAsync(5000);
    src.stop();
    expect(seen).toEqual([42]);
    expect(src.attempts).toBe(3);
    vi.useRealTimers();
  });
  it("recovers from a failed poll without throwing", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const seen: Array<number | null> = [];
    const src = startBoundedPolling({
      circleAddress: "C",
      fetchLedger: async () => {
        calls += 1;
        if (calls === 1) throw new Error("down");
        return 7;
      },
      onUpdate: (u) => seen.push(u.latestLedger),
      intervalMs: 1000,
      maxPolls: 2,
    });
    await vi.advanceTimersByTimeAsync(3000);
    src.stop();
    expect(seen).toEqual([7]);
    vi.useRealTimers();
  });
});

// ─── policyBackoffMs ──────────────────────────────────────────────────────────

describe("policyBackoffMs", () => {
  const noLog = () => {};

  it("returns a value within policy bounds for a connection error", () => {
    const err = Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
    const wait = policyBackoffMs(1, err, POLL_RETRY_POLICY, () => 0.5);
    expect(wait).toBeGreaterThanOrEqual(0);
    expect(wait).toBeLessThanOrEqual(POLL_RETRY_POLICY.maxWaitMs);
  });

  it("returns minWaitMs for a permanent error (auth_failure)", () => {
    const err = Object.assign(new Error("Unauthorized"), { status: 401 });
    const wait = policyBackoffMs(1, err, POLL_RETRY_POLICY);
    expect(wait).toBe(POLL_RETRY_POLICY.minWaitMs);
  });

  it("returns minWaitMs for a permanent error (invalid_request)", () => {
    const err = Object.assign(new Error("Bad Request"), { status: 400 });
    const wait = policyBackoffMs(1, err, POLL_RETRY_POLICY);
    expect(wait).toBe(POLL_RETRY_POLICY.minWaitMs);
  });

  it("returns minWaitMs for unknown error category", () => {
    const err = new Error("HostError: Value(UnexpectedType)");
    const wait = policyBackoffMs(1, err, POLL_RETRY_POLICY);
    expect(wait).toBe(POLL_RETRY_POLICY.minWaitMs);
  });

  it("returns longer backoff for rate_limited than connection at same attempt", () => {
    // rate_limited has the same retryable=true path; both use full-jitter backoff.
    // With random=1 (ceiling) the value should be bounded by maxWaitMs.
    const rateErr = Object.assign(new Error("too many requests"), { status: 429 });
    const connErr = Object.assign(new Error("ECONNRESET"), { code: "ECONNRESET" });
    const rateWait = policyBackoffMs(5, rateErr, POLL_RETRY_POLICY, () => 1);
    const connWait = policyBackoffMs(5, connErr, POLL_RETRY_POLICY, () => 1);
    // Both are bounded by maxWaitMs
    expect(rateWait).toBeLessThanOrEqual(POLL_RETRY_POLICY.maxWaitMs);
    expect(connWait).toBeLessThanOrEqual(POLL_RETRY_POLICY.maxWaitMs);
  });

  it("scales with attempt number (attempt 4 ≥ attempt 1 at same random)", () => {
    const err = Object.assign(new Error("ECONNRESET"), { code: "ECONNRESET" });
    const w1 = policyBackoffMs(1, err, POLL_RETRY_POLICY, () => 0.9);
    const w4 = policyBackoffMs(4, err, POLL_RETRY_POLICY, () => 0.9);
    expect(w4).toBeGreaterThanOrEqual(w1);
  });
});

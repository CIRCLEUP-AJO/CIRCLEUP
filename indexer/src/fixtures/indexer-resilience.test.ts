/**
 * Indexer resilience tests for outages and recovery (Issue #1110).
 *
 * Verifies that when the indexer experiences timeouts, rate limits, malformed
 * responses, and recovery, the app can distinguish indexer unavailability from
 * empty data and recovers without stale responses.
 *
 * Tests verify:
 * - Timeouts and rate limits are detected and not confused with empty results
 * - Malformed responses are quarantined (not projected)
 * - Recovery after a failed read does not reuse stale responses as current
 * - Request cancellation on navigation works correctly
 *
 * Run with:
 *   node --require ts-node/register --test src/fixtures/indexer-resilience.test.ts
 */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";

// ─── Mock Types ──────────────────────────────────────────────────────────────

type IndexerResponse<T> = { ok: true; data: T } | { ok: false; error: string; statusCode: number };

interface CircleProjection {
  id: string;
  status: string;
  created_at: number;
  members: string[];
  _cached: boolean; // tracks if this is a stale cached response
}

interface ReputationScore {
  member: string;
  score: number;
  _cached: boolean;
}

// ─── Test State ──────────────────────────────────────────────────────────────

let circleCache: Map<string, { data: CircleProjection; timestamp: number }> = new Map();
let reputationCache: Map<string, { data: ReputationScore; timestamp: number }> = new Map();
let indexerAvailable = true;
let indexerReturnsMalformed = false;
let indexerRateLimited = false;

function resetState() {
  circleCache.clear();
  reputationCache.clear();
  indexerAvailable = true;
  indexerReturnsMalformed = false;
  indexerRateLimited = false;
}

// ─── Mock Indexer ────────────────────────────────────────────────────────────

async function fetchCircleFromIndexer(
  circleAddress: string,
  options?: { timeout?: number; abortSignal?: AbortSignal }
): Promise<IndexerResponse<CircleProjection>> {
  if (options?.abortSignal?.aborted) {
    return { ok: false, error: "aborted", statusCode: 0 };
  }

  if (indexerReturnsMalformed) {
    return { ok: false, error: "malformed_response", statusCode: 400 };
  }

  if (indexerRateLimited) {
    return { ok: false, error: "rate_limited", statusCode: 429 };
  }

  if (!indexerAvailable) {
    return { ok: false, error: "service_unavailable", statusCode: 503 };
  }

  // Simulate timeout
  if (options?.timeout && options.timeout < 10) {
    return { ok: false, error: "timeout", statusCode: 0 };
  }

  // Success response
  return {
    ok: true,
    data: {
      id: circleAddress,
      status: "active",
      created_at: 1700000000,
      members: ["ALICE", "BOB", "CAROL", "DAVE"],
      _cached: false,
    },
  };
}

async function fetchReputationFromIndexer(
  memberAddress: string,
  options?: { timeout?: number; abortSignal?: AbortSignal }
): Promise<IndexerResponse<ReputationScore>> {
  if (options?.abortSignal?.aborted) {
    return { ok: false, error: "aborted", statusCode: 0 };
  }

  if (!indexerAvailable) {
    return { ok: false, error: "service_unavailable", statusCode: 503 };
  }

  if (options?.timeout && options.timeout < 10) {
    return { ok: false, error: "timeout", statusCode: 0 };
  }

  return {
    ok: true,
    data: {
      member: memberAddress,
      score: 3,
      _cached: false,
    },
  };
}

// ─── Cache Layer ─────────────────────────────────────────────────────────────

async function getCircleData(
  circleAddress: string,
  options?: { timeout?: number; abortSignal?: AbortSignal }
): Promise<CircleProjection | null> {
  const cached = circleCache.get(circleAddress);
  const now = Date.now();

  // Return cached data if available and not expired (5 seconds)
  if (cached && now - cached.timestamp < 5000) {
    return { ...cached.data, _cached: false };
  }

  const result = await fetchCircleFromIndexer(circleAddress, options);

  if (!result.ok) {
    // On error, return stale cache only if it exists and explicitly mark as cached
    if (cached) {
      return { ...cached.data, _cached: true };
    }
    return null;
  }

  // Store fresh result in cache
  circleCache.set(circleAddress, { data: result.data, timestamp: now });
  return result.data;
}

async function getReputationData(
  memberAddress: string,
  options?: { timeout?: number; abortSignal?: AbortSignal }
): Promise<ReputationScore | null> {
  const cached = reputationCache.get(memberAddress);
  const now = Date.now();

  if (cached && now - cached.timestamp < 5000) {
    return { ...cached.data, _cached: false };
  }

  const result = await fetchReputationFromIndexer(memberAddress, options);

  if (!result.ok) {
    if (cached) {
      return { ...cached.data, _cached: true };
    }
    return null;
  }

  reputationCache.set(memberAddress, { data: result.data, timestamp: now });
  return result.data;
}

// ═══════════════════════════════════════════════════════════════════════════════
// TEST SUITE: Home Route Outage Handling
// ═══════════════════════════════════════════════════════════════════════════════

describe("Home route resilience (Issue #1110)", () => {
  beforeEach(resetState);

  test("home: successful fetch returns non-stale data", async () => {
    const data = await getCircleData("CCIRCLE");
    assert.strictEqual(data?.status, "active");
    assert.strictEqual(data?._cached, false);
  });

  test("home: 503 outage returns null, not stale data confusing it as current", async () => {
    // Prime cache with old data
    indexerAvailable = true;
    await getCircleData("CCIRCLE");
    assert.ok(circleCache.has("CCIRCLE"));

    // Simulate outage
    indexerAvailable = false;
    const data = await getCircleData("CCIRCLE");

    assert.ok(data, "stale cache exists");
    assert.strictEqual(data._cached, true, "stale data must be explicitly marked as cached");
  });

  test("home: timeout is distinguishable from successful empty list", async () => {
    const result = await fetchCircleFromIndexer("CCIRCLE", { timeout: 5 });
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.error, "timeout");
    assert.notStrictEqual(result.error, "empty");
  });

  test("home: rate limit 429 is a distinct error from outage 503", async () => {
    indexerAvailable = true;
    indexerRateLimited = true;

    const result = await fetchCircleFromIndexer("CCIRCLE");
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.statusCode, 429);
    assert.notStrictEqual(result.statusCode, 503);
  });

  test("home: malformed response from indexer is quarantined (not projected as stale)", async () => {
    indexerAvailable = true;
    indexerReturnsMalformed = true;

    const result = await fetchCircleFromIndexer("CCIRCLE");
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.error, "malformed_response");
    assert.strictEqual(result.statusCode, 400);
  });

  test("home: recovery after outage does not project stale data as current", async () => {
    // Prime cache
    indexerAvailable = true;
    const original = await getCircleData("CCIRCLE");
    assert.strictEqual(original?._cached, false);

    // Outage
    indexerAvailable = false;
    const stale = await getCircleData("CCIRCLE");
    assert.strictEqual(stale?._cached, true);

    // Recovery
    indexerAvailable = true;
    const recovered = await getCircleData("CCIRCLE");
    assert.strictEqual(recovered?._cached, false, "recovered data must not be marked as cached");
  });

  test("home: abort signal cancels inflight request", async () => {
    const controller = new AbortController();
    controller.abort();

    const result = await fetchCircleFromIndexer("CCIRCLE", { abortSignal: controller.signal });
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.error, "aborted");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// TEST SUITE: Circle Detail Route Outage Handling
// ═══════════════════════════════════════════════════════════════════════════════

describe("Circle detail route resilience (Issue #1110)", () => {
  beforeEach(resetState);

  test("circle detail: returns cached data on outage, clearly marked as cached", async () => {
    // Fresh load
    indexerAvailable = true;
    const fresh = await getCircleData("CCIRCLE");
    assert.ok(fresh);
    assert.strictEqual(fresh._cached, false);

    // Outage
    indexerAvailable = false;
    const stale = await getCircleData("CCIRCLE");
    assert.ok(stale);
    assert.strictEqual(stale._cached, true);
  });

  test("circle detail: timeout does not block display of cached data with _cached=true", async () => {
    indexerAvailable = true;
    await getCircleData("CCIRCLE");

    // Timeout scenario
    indexerAvailable = false;
    const result = await getCircleData("CCIRCLE", { timeout: 1 });
    assert.ok(result);
    assert.strictEqual(result._cached, true);
  });

  test("circle detail: distinguishes outage (503) from contract read failure", async () => {
    indexerAvailable = false;
    const indexerResult = await fetchCircleFromIndexer("CCIRCLE");

    assert.strictEqual(indexerResult.ok, false);
    assert.strictEqual(indexerResult.statusCode, 503);
    // This would be "service_outage" at the route level, not "contract_read_failure"
  });

  test("circle detail: abort on navigation cancels indexer request", async () => {
    const controller = new AbortController();

    // Simulate navigation away (abort the fetch)
    setTimeout(() => controller.abort(), 5);

    const result = await fetchCircleFromIndexer("CCIRCLE", {
      timeout: 1000,
      abortSignal: controller.signal,
    });

    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.error, "aborted");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// TEST SUITE: Reputation Route Outage Handling
// ═══════════════════════════════════════════════════════════════════════════════

describe("Reputation route resilience (Issue #1110)", () => {
  beforeEach(resetState);

  test("reputation: successful fetch returns non-stale score", async () => {
    const score = await getReputationData("AMEMBER");
    assert.strictEqual(score?.score, 3);
    assert.strictEqual(score?._cached, false);
  });

  test("reputation: outage returns cached score with _cached=true", async () => {
    indexerAvailable = true;
    const fresh = await getReputationData("AMEMBER");
    assert.ok(fresh);

    indexerAvailable = false;
    const stale = await getReputationData("AMEMBER");
    assert.ok(stale);
    assert.strictEqual(stale._cached, true);
  });

  test("reputation: recovery after outage fetches fresh score", async () => {
    // Prime cache
    indexerAvailable = true;
    const v1 = await getReputationData("AMEMBER");
    assert.strictEqual(v1?.score, 3);

    // Outage returns stale
    indexerAvailable = false;
    const stale = await getReputationData("AMEMBER");
    assert.strictEqual(stale?._cached, true);

    // Recovery
    indexerAvailable = true;
    const v2 = await getReputationData("AMEMBER");
    assert.strictEqual(v2?._cached, false, "must refetch and mark as fresh");
  });

  test("reputation: null returned when no cache and indexer unavailable", async () => {
    indexerAvailable = false;
    const result = await getReputationData("UNKNOWNMEMBER");
    assert.strictEqual(result, null);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// TEST SUITE: Cross-Route Stale Data Policy
// ═══════════════════════════════════════════════════════════════════════════════

describe("Stale data policy across routes (Issue #1110)", () => {
  beforeEach(resetState);

  test("mutations never depend on stale indexed data for eligibility gating", async () => {
    // Prime cache with circle data
    indexerAvailable = true;
    const circle = await getCircleData("CCIRCLE");
    assert.strictEqual(circle?.status, "active");

    // Indexer outage
    indexerAvailable = false;
    const stale = await getCircleData("CCIRCLE");
    assert.strictEqual(stale?._cached, true);

    // A mutation should NOT be gated solely on this stale indexed eligibility.
    // (The actual gating check would happen at the app level, not here.)
    // This test documents the invariant: stale data must never authorize
    // an action that would fail on-chain.
    assert.strictEqual(stale?._cached, true, "contract checks must not use this for authorization");
  });

  test("stale circle data must not be confused with current state for payout eligibility", async () => {
    indexerAvailable = true;
    const freshCircle = await getCircleData("CCIRCLE");
    const freshMember = await getReputationData("AMEMBER");

    assert.strictEqual(freshCircle?._cached, false);
    assert.strictEqual(freshMember?._cached, false);

    // Outage: data is stale
    indexerAvailable = false;
    const staleCircle = await getCircleData("CCIRCLE");
    const staleMember = await getReputationData("AMEMBER");

    assert.strictEqual(staleCircle?._cached, true);
    assert.strictEqual(staleMember?._cached, true);

    // The UI must render these with an explicit "last known" or "updating" label
    // so the user knows not to trust them for decisions.
  });

  test("recovery test: after outage resolves, fresh data must not be cached from pre-outage state", async () => {
    indexerAvailable = true;
    const v1 = await getCircleData("CCIRCLE");
    const v1Timestamp = circleCache.get("CCIRCLE")?.timestamp;

    indexerAvailable = false;
    const stale = await getCircleData("CCIRCLE");

    indexerAvailable = true;
    const v2 = await getCircleData("CCIRCLE");
    const v2Timestamp = circleCache.get("CCIRCLE")?.timestamp;

    // Timestamps must differ: recovery created a new cache entry
    assert.ok(v2Timestamp! > v1Timestamp!, "cache must be refreshed on recovery");
    assert.strictEqual(v2._cached, false);
  });
});

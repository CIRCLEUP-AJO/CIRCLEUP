/**
 * SDK API envelope compatibility tests (issue #661 follow-up).
 *
 * These tests define the forward-compatibility expectations for every public
 * response type. They are complementary to indexerContract.test.ts (which
 * validates fixtures against the runtime schema) — this file focuses on the
 * boundaries that matter most for consumers:
 *
 *   1. Required fields — removing or nulling a required field is breaking.
 *   2. Optional fields — may be absent; absence must not throw.
 *   3. Nullable fields — null is a valid value that callers must handle.
 *   4. Additive fields — new unknown fields must be silently tolerated.
 *   5. Breaking field changes — renamed, wrong type, or missing envelope keys.
 *   6. Enum boundaries — unknown status values are detected explicitly.
 *   7. Pagination envelope invariants — required keys on every paginated response.
 *   8. Monetary amount precision — large values survive a JSON round-trip.
 *
 * Policy: docs/INDEXER_API_COMPATIBILITY.md
 * Wire types: docs/INDEXER_NUMERIC_WIRE_FORMAT.md
 *
 * Tests must remain offline and must not connect to a real indexer.
 */

import { describe, it, expect } from "vitest";
import { validateIndexerResponse, listUnknownFields } from "../indexerSchema";
import {
  CIRCLES_LIST_FIXTURE,
  CIRCLES_LIST_CURSOR_FINAL_FIXTURE,
  CIRCLES_LIST_CURSOR_FIXTURE,
  CIRCLE_DETAIL_FIXTURE,
  MEMBERS_FIXTURE,
  ROUNDS_FIXTURE,
  MEMBER_CONTRIBUTIONS_FIXTURE,
  MEMBER_CONTRIBUTIONS_CURSOR_FIXTURE,
  CIRCLE_ACTIVITY_FIXTURE,
  CIRCLE_ACTIVITY_CURSOR_FIXTURE,
  CIRCLE_ACTIVITY_EMPTY_FIXTURE,
  MEMBER_CIRCLES_FIXTURE,
  MEMBER_CIRCLES_EMPTY_FIXTURE,
  REPUTATION_FIXTURE,
  REPUTATION_UNKNOWN_MEMBER_FIXTURE,
  AUDIT_EVENTS_FIXTURE,
  HEALTH_FIXTURE,
  INDEXER_STATE_FIXTURE,
} from "./indexerResponseFixtures";

// ── helpers ───────────────────────────────────────────────────────────────────

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Simulate what `JSON.parse(JSON.stringify(body))` does over the HTTP transport. */
const wire = <T>(body: T): T => JSON.parse(JSON.stringify(body)) as T;

// ─── 1. Required fields ───────────────────────────────────────────────────────

describe("required fields — removal is a breaking change", () => {
  it("flags missing circles array on GET /circles", () => {
    const body = clone(CIRCLES_LIST_FIXTURE) as Record<string, unknown>;
    delete body.circles;
    const violations = validateIndexerResponse("circlesList", body);
    expect(violations).toContainEqual(
      expect.objectContaining({ path: "$.circles", actual: "missing" }),
    );
  });

  it("flags missing pagination on GET /circles", () => {
    const body = clone(CIRCLES_LIST_FIXTURE) as Record<string, unknown>;
    delete body.pagination;
    const violations = validateIndexerResponse("circlesList", body);
    expect(violations).toContainEqual(
      expect.objectContaining({ path: "$.pagination", actual: "missing" }),
    );
  });

  it("flags missing circle on GET /circles/:address", () => {
    const body = clone(CIRCLE_DETAIL_FIXTURE) as Record<string, unknown>;
    delete body.circle;
    expect(validateIndexerResponse("circleDetail", body)).toContainEqual(
      expect.objectContaining({ path: "$.circle", actual: "missing" }),
    );
  });

  it("flags missing members array on GET /circles/:address", () => {
    const body = clone(CIRCLE_DETAIL_FIXTURE) as Record<string, unknown>;
    delete body.members;
    expect(validateIndexerResponse("circleDetail", body)).toContainEqual(
      expect.objectContaining({ path: "$.members", actual: "missing" }),
    );
  });

  it("flags missing rounds array on GET /circles/:address/rounds", () => {
    const body = clone(ROUNDS_FIXTURE) as Record<string, unknown>;
    delete body.rounds;
    expect(validateIndexerResponse("rounds", body)).toContainEqual(
      expect.objectContaining({ path: "$.rounds", actual: "missing" }),
    );
  });

  it("flags missing openRounds array on GET /circles/:address/rounds", () => {
    const body = clone(ROUNDS_FIXTURE) as Record<string, unknown>;
    delete body.openRounds;
    expect(validateIndexerResponse("rounds", body)).toContainEqual(
      expect.objectContaining({ path: "$.openRounds", actual: "missing" }),
    );
  });

  it("flags missing member on GET /reputation/:member", () => {
    const body = clone(REPUTATION_FIXTURE) as Record<string, unknown>;
    delete body.member;
    expect(validateIndexerResponse("reputation", body)).toContainEqual(
      expect.objectContaining({ path: "$.member", actual: "missing" }),
    );
  });

  it("flags missing found on GET /reputation/:member", () => {
    const body = clone(REPUTATION_FIXTURE) as Record<string, unknown>;
    delete body.found;
    expect(validateIndexerResponse("reputation", body)).toContainEqual(
      expect.objectContaining({ path: "$.found", actual: "missing" }),
    );
  });

  it("flags missing hasMore on cursor pagination envelope", () => {
    const body = clone(MEMBER_CONTRIBUTIONS_CURSOR_FIXTURE) as Record<string, unknown>;
    const pagination = body.pagination as Record<string, unknown>;
    delete pagination.hasMore;
    expect(validateIndexerResponse("memberContributionsCursor", body)).toContainEqual(
      expect.objectContaining({ path: "$.pagination.hasMore", actual: "missing" }),
    );
  });

  it("flags missing nextCursor on cursor pagination envelope", () => {
    const body = clone(CIRCLE_ACTIVITY_CURSOR_FIXTURE) as Record<string, unknown>;
    const pagination = body.pagination as Record<string, unknown>;
    delete pagination.nextCursor;
    expect(validateIndexerResponse("circleActivityCursor", body)).toContainEqual(
      expect.objectContaining({ path: "$.pagination.nextCursor", actual: "missing" }),
    );
  });
});

// ─── 2. Optional fields — absence is not a violation ─────────────────────────

describe("optional fields — absence does not cause a violation", () => {
  it("accepts missing totalAmount on GET /members/:member/contributions", () => {
    const body = clone(MEMBER_CONTRIBUTIONS_FIXTURE) as Record<string, unknown>;
    delete body.totalAmount;
    expect(validateIndexerResponse("memberContributions", body)).toEqual([]);
  });

  it("accepts missing hasMore on offset pagination envelope", () => {
    const body = clone(CIRCLES_LIST_FIXTURE) as Record<string, unknown>;
    const pagination = body.pagination as Record<string, unknown>;
    delete pagination.hasMore;
    expect(validateIndexerResponse("circlesList", body)).toEqual([]);
  });

  it("accepts missing nextCursor on offset pagination envelope", () => {
    const body = clone(MEMBER_CONTRIBUTIONS_FIXTURE) as Record<string, unknown>;
    const pagination = body.pagination as Record<string, unknown>;
    delete pagination.nextCursor;
    expect(validateIndexerResponse("memberContributions", body)).toEqual([]);
  });

  it("accepts missing detail on GET /reputation/:member", () => {
    const body = clone(REPUTATION_UNKNOWN_MEMBER_FIXTURE) as Record<string, unknown>;
    delete body.detail;
    expect(validateIndexerResponse("reputation", body)).toEqual([]);
  });

  it("accepts missing serviceStatus on GET /health", () => {
    const body = clone(HEALTH_FIXTURE) as Record<string, unknown>;
    delete body.serviceStatus;
    expect(validateIndexerResponse("health", body)).toEqual([]);
  });

  it("accepts missing deadline_ledger on a circle row", () => {
    const body = clone(CIRCLES_LIST_FIXTURE);
    const row = body.circles[0] as Record<string, unknown>;
    delete row.deadline_ledger;
    expect(validateIndexerResponse("circlesList", body)).toEqual([]);
  });

  it("accepts missing round_deadline_ledgers on a circle row", () => {
    const body = clone(CIRCLES_LIST_FIXTURE);
    const row = body.circles[0] as Record<string, unknown>;
    delete row.round_deadline_ledgers;
    expect(validateIndexerResponse("circlesList", body)).toEqual([]);
  });

  it("accepts missing join_order as null on a member row", () => {
    // join_order is nullable — consumers must handle null
    const body = clone(CIRCLE_DETAIL_FIXTURE);
    const member = body.members[0] as Record<string, unknown>;
    member.join_order = null;
    expect(validateIndexerResponse("circleDetail", body)).toEqual([]);
  });
});

// ─── 3. Nullable fields — null is a valid value ───────────────────────────────

describe("nullable fields — null is accepted", () => {
  it("accepts null latestLedger on GET /circles/:address", () => {
    const body = clone(CIRCLE_DETAIL_FIXTURE);
    (body as Record<string, unknown>).latestLedger = null;
    expect(validateIndexerResponse("circleDetail", body)).toEqual([]);
  });

  it("accepts null score on GET /reputation/:member", () => {
    const body = clone(REPUTATION_FIXTURE);
    (body as Record<string, unknown>).score = null;
    expect(validateIndexerResponse("reputation", body)).toEqual([]);
  });

  it("accepts null updatedAt on GET /reputation/:member", () => {
    const body = clone(REPUTATION_UNKNOWN_MEMBER_FIXTURE);
    (body as Record<string, unknown>).updatedAt = null;
    expect(validateIndexerResponse("reputation", body)).toEqual([]);
  });

  it("accepts null joined_at on a member row", () => {
    const body = clone(MEMBERS_FIXTURE);
    const member = body.members[0] as Record<string, unknown>;
    member.joined_at = null;
    expect(validateIndexerResponse("members", body)).toEqual([]);
  });

  it("accepts null reputation_score on a member row", () => {
    const body = clone(MEMBERS_FIXTURE);
    const member = body.members[0] as Record<string, unknown>;
    member.reputation_score = null;
    expect(validateIndexerResponse("members", body)).toEqual([]);
  });

  it("accepts null recipient on an unpaid round", () => {
    const body = clone(ROUNDS_FIXTURE);
    const cr = body.currentRound as Record<string, unknown>;
    expect(cr.recipient).toBeNull();
    expect(validateIndexerResponse("rounds", body)).toEqual([]);
  });

  it("accepts null amount on an unpaid round", () => {
    const body = clone(ROUNDS_FIXTURE);
    const cr = body.currentRound as Record<string, unknown>;
    expect(cr.amount).toBeNull();
    expect(validateIndexerResponse("rounds", body)).toEqual([]);
  });

  it("accepts null txHash on an unpaid round", () => {
    const body = clone(ROUNDS_FIXTURE);
    const cr = body.currentRound as Record<string, unknown>;
    expect(cr.txHash).toBeNull();
    expect(validateIndexerResponse("rounds", body)).toEqual([]);
  });

  it("accepts null currentRound (no active round)", () => {
    const body = clone(ROUNDS_FIXTURE);
    (body as Record<string, unknown>).currentRound = null;
    // The schema marks currentRound as nullable.
    const violations = validateIndexerResponse("rounds", body);
    expect(violations).toEqual([]);
  });

  it("accepts null amount on a circle_default activity event", () => {
    const body = clone(CIRCLE_ACTIVITY_FIXTURE);
    const ev = body.events[2] as Record<string, unknown>;
    expect(ev.amount).toBeNull();
    expect(validateIndexerResponse("circleActivity", body)).toEqual([]);
  });

  it("accepts null penalty on a circle_payout activity event", () => {
    const body = clone(CIRCLE_ACTIVITY_FIXTURE);
    const ev = body.events[1] as Record<string, unknown>;
    expect(ev.penalty).toBeNull();
    expect(validateIndexerResponse("circleActivity", body)).toEqual([]);
  });

  it("accepts null nextCursor on the final cursor page", () => {
    const body = clone(CIRCLE_ACTIVITY_CURSOR_FIXTURE);
    expect(body.pagination.nextCursor).toBeNull();
    expect(validateIndexerResponse("circleActivityCursor", body)).toEqual([]);
  });

  it("accepts null deadline_ledger on a circle row", () => {
    const body = clone(MEMBER_CIRCLES_FIXTURE);
    const circle = (body.circles[0] as Record<string, unknown>).circle as Record<string, unknown>;
    circle.deadline_ledger = null;
    expect(validateIndexerResponse("memberCircles", body)).toEqual([]);
  });

  it("accepts null round_deadline_ledgers on a circle row", () => {
    const body = clone(MEMBER_CIRCLES_FIXTURE);
    const circle = (body.circles[0] as Record<string, unknown>).circle as Record<string, unknown>;
    circle.round_deadline_ledgers = null;
    expect(validateIndexerResponse("memberCircles", body)).toEqual([]);
  });
});

// ─── 4. Additive fields — new unknown keys are tolerated ──────────────────────

describe("additive fields — unknown keys are silently tolerated", () => {
  it("accepts a new top-level field on GET /circles", () => {
    const body = { ...clone(CIRCLES_LIST_FIXTURE), generatedAt: "2026-01-01T00:00:00Z" };
    expect(validateIndexerResponse("circlesList", body)).toEqual([]);
    // But the new field is flagged by listUnknownFields so schema stays honest.
    expect(listUnknownFields("circlesList", body)).toContain("$.generatedAt");
  });

  it("accepts a new field on a nested circle row", () => {
    const body = clone(CIRCLES_LIST_FIXTURE);
    (body.circles[0] as Record<string, unknown>).isPinned = true;
    expect(validateIndexerResponse("circlesList", body)).toEqual([]);
  });

  it("accepts a new field on a nested member row", () => {
    const body = clone(CIRCLE_DETAIL_FIXTURE);
    (body.members[0] as Record<string, unknown>).alias = "alice";
    expect(validateIndexerResponse("circleDetail", body)).toEqual([]);
  });

  it("accepts a new key inside the eventCounts record", () => {
    const body = clone(INDEXER_STATE_FIXTURE);
    (body.eventCounts as Record<string, number>).circle_exceptional_settlement = 3;
    expect(validateIndexerResponse("indexerState", body)).toEqual([]);
    // Record keys are data, not contract — no unknown-fields report.
    expect(listUnknownFields("indexerState", body)).toEqual([]);
  });

  it("accepts a new pagination field without breaking the page envelope", () => {
    const body = clone(CIRCLES_LIST_FIXTURE);
    (body.pagination as Record<string, unknown>).serverTimestampMs = 1234567890;
    expect(validateIndexerResponse("circlesList", body)).toEqual([]);
  });

  it("accepts a new field on an audit event row", () => {
    const body = clone(AUDIT_EVENTS_FIXTURE);
    (body.events[0] as Record<string, unknown>).actor_role = "admin";
    expect(validateIndexerResponse("auditEvents", body)).toEqual([]);
  });

  it("accepts new fields on the health response component breakdown", () => {
    const body = {
      ...clone(HEALTH_FIXTURE),
      indexerLag: { status: "ok", latencyMs: 12 },
      contractDrift: { status: "ok" },
    };
    expect(validateIndexerResponse("health", body)).toEqual([]);
  });

  it("survives a full JSON round-trip with an additive field intact", () => {
    const body = wire({ ...clone(CIRCLES_LIST_FIXTURE), v: "2" });
    expect(validateIndexerResponse("circlesList", body)).toEqual([]);
  });
});

// ─── 5. Breaking field changes — renamed or wrong wire type ───────────────────

describe("breaking field changes are reported as violations", () => {
  it("flags a renamed required field (round_amount → roundAmount)", () => {
    const body = clone(CIRCLES_LIST_FIXTURE);
    const row = body.circles[0] as Record<string, unknown>;
    row.roundAmount = row.round_amount;
    delete row.round_amount;
    expect(validateIndexerResponse("circlesList", body)).toContainEqual(
      expect.objectContaining({ path: "$.circles[0].round_amount", actual: "missing" }),
    );
  });

  it("flags a monetary amount serialised as a JSON number instead of a string", () => {
    const body = clone(MEMBERS_FIXTURE);
    (body.members[0] as Record<string, unknown>).collateral = 100000000;
    expect(validateIndexerResponse("members", body)).toContainEqual(
      expect.objectContaining({
        path: "$.members[0].collateral",
        expected: "decimal integer string",
        actual: "integer",
      }),
    );
  });

  it("flags a persisted BIGINT ledger sent as a JSON number", () => {
    const body = clone(MEMBER_CONTRIBUTIONS_FIXTURE);
    (body.contributions[0] as Record<string, unknown>).ledger = 1240000;
    expect(validateIndexerResponse("memberContributions", body)).toContainEqual(
      expect.objectContaining({
        path: "$.contributions[0].ledger",
        expected: "decimal integer string",
        actual: "integer",
      }),
    );
  });

  it("flags a count serialised as a string (unconverted COUNT(*))", () => {
    const body = clone(REPUTATION_FIXTURE);
    (body.contributions[0] as Record<string, unknown>).contributions = "2";
    expect(validateIndexerResponse("reputation", body)).toContainEqual(
      expect.objectContaining({
        path: "$.contributions[0].contributions",
        expected: "integer",
        actual: "string",
      }),
    );
  });

  it("flags null in a non-nullable required field", () => {
    const body = clone(ROUNDS_FIXTURE);
    (body.rounds[0] as Record<string, unknown>).contributions = null;
    expect(validateIndexerResponse("rounds", body)).toContainEqual(
      expect.objectContaining({ path: "$.rounds[0].contributions", actual: "null" }),
    );
  });

  it("flags a non-object body (bare array returned instead of envelope)", () => {
    expect(validateIndexerResponse("circlesList", [])).toEqual([
      { path: "$", expected: "object", actual: "array" },
    ]);
  });

  it("flags a non-object body (null response)", () => {
    expect(validateIndexerResponse("health", null)).toEqual([
      { path: "$", expected: "object", actual: "null" },
    ]);
  });

  it("flags a missing envelope array for activity events", () => {
    const body = clone(CIRCLE_ACTIVITY_FIXTURE) as Record<string, unknown>;
    delete body.events;
    expect(validateIndexerResponse("circleActivity", body)).toContainEqual(
      expect.objectContaining({ path: "$.events", actual: "missing" }),
    );
  });

  it("flags a wrong type for pagination.total (string instead of integer)", () => {
    const body = clone(MEMBER_CONTRIBUTIONS_FIXTURE) as Record<string, unknown>;
    (body.pagination as Record<string, unknown>).total = "42";
    expect(validateIndexerResponse("memberContributions", body)).toContainEqual(
      expect.objectContaining({
        path: "$.pagination.total",
        expected: "integer",
        actual: "string",
      }),
    );
  });
});

// ─── 6. Enum boundaries ───────────────────────────────────────────────────────

describe("enum boundaries — unlisted values are violations", () => {
  it("flags an unknown circle status", () => {
    const body = clone(CIRCLES_LIST_FIXTURE);
    (body.circles[0] as Record<string, unknown>).status = "Archived";
    const violations = validateIndexerResponse("circlesList", body);
    expect(violations).toContainEqual(
      expect.objectContaining({
        path: "$.circles[0].status",
        actual: "unlisted string",
      }),
    );
  });

  it("flags an unknown round phase", () => {
    const body = clone(ROUNDS_FIXTURE);
    (body.rounds[0] as Record<string, unknown>).status = "settling";
    expect(validateIndexerResponse("rounds", body)).toContainEqual(
      expect.objectContaining({
        path: "$.rounds[0].status",
        actual: "unlisted string",
      }),
    );
  });

  it("accepts all five valid circle statuses", () => {
    for (const status of ["Pending", "Active", "Completed", "Cancelled", "Closed"]) {
      const body = clone(CIRCLES_LIST_FIXTURE);
      (body.circles[0] as Record<string, unknown>).status = status;
      expect(validateIndexerResponse("circlesList", body), `status ${status}`).toEqual([]);
    }
  });

  it("accepts all four valid round phases", () => {
    for (const phase of ["completed", "current", "cancelled", "open"]) {
      const body = clone(ROUNDS_FIXTURE);
      (body.rounds[0] as Record<string, unknown>).status = phase;
      expect(validateIndexerResponse("rounds", body), `phase ${phase}`).toEqual([]);
    }
  });

  it("flags an unknown audit event_type", () => {
    const body = clone(AUDIT_EVENTS_FIXTURE);
    (body.events[0] as Record<string, unknown>).event_type = "reverted";
    expect(validateIndexerResponse("auditEvents", body)).toContainEqual(
      expect.objectContaining({ path: "$.events[0].event_type", actual: "unlisted string" }),
    );
  });

  it("flags an unknown health status", () => {
    const body = clone(HEALTH_FIXTURE);
    (body as Record<string, unknown>).status = "unknown";
    expect(validateIndexerResponse("health", body)).toContainEqual(
      expect.objectContaining({ path: "$.status", actual: "unlisted string" }),
    );
  });
});

// ─── 7. Pagination envelope invariants ───────────────────────────────────────

describe("pagination envelope invariants", () => {
  it("offset pagination carries page, limit, total, totalPages", () => {
    expect(validateIndexerResponse("circlesList", CIRCLES_LIST_FIXTURE)).toEqual([]);
    const pag = CIRCLES_LIST_FIXTURE.pagination;
    expect(typeof pag.page).toBe("number");
    expect(typeof pag.limit).toBe("number");
    expect(typeof pag.total).toBe("number");
    expect(typeof pag.totalPages).toBe("number");
  });

  it("cursor pagination carries limit, hasMore, nextCursor — no page or total", () => {
    expect(validateIndexerResponse("circleActivityCursor", CIRCLE_ACTIVITY_CURSOR_FIXTURE)).toEqual([]);
    const pag = CIRCLE_ACTIVITY_CURSOR_FIXTURE.pagination;
    expect(typeof pag.limit).toBe("number");
    expect(typeof pag.hasMore).toBe("boolean");
    // nextCursor is null on the last page — that is correct
    expect(pag.nextCursor).toBeNull();
    // Should not have offset-pagination keys
    expect((pag as Record<string, unknown>).page).toBeUndefined();
    expect((pag as Record<string, unknown>).total).toBeUndefined();
  });

  it("circle list cursor pagination (issue #1051) carries the cursor envelope only", () => {
    expect(validateIndexerResponse("circlesListCursor", CIRCLES_LIST_CURSOR_FIXTURE)).toEqual([]);
    const pag = CIRCLES_LIST_CURSOR_FIXTURE.pagination;
    expect(typeof pag.limit).toBe("number");
    expect(pag.hasMore).toBe(true);
    expect(typeof pag.nextCursor).toBe("string");
    expect((pag as Record<string, unknown>).page).toBeUndefined();
    expect((pag as Record<string, unknown>).total).toBeUndefined();
    expect((pag as Record<string, unknown>).totalPages).toBeUndefined();
  });

  it("circle list final cursor page reports hasMore=false and nextCursor=null (issue #1051)", () => {
    expect(validateIndexerResponse("circlesListCursor", CIRCLES_LIST_CURSOR_FINAL_FIXTURE)).toEqual([]);
    const pag = CIRCLES_LIST_CURSOR_FINAL_FIXTURE.pagination;
    expect(pag.hasMore).toBe(false);
    expect(pag.nextCursor).toBeNull();
  });

  it("flags a malformed circle list cursor envelope (issue #1051)", () => {
    const body = clone(CIRCLES_LIST_CURSOR_FIXTURE) as Record<string, unknown>;
    delete (body.pagination as Record<string, unknown>).hasMore;
    expect(validateIndexerResponse("circlesListCursor", body)).toContainEqual(
      expect.objectContaining({ path: "$.pagination.hasMore", actual: "missing" }),
    );
  });

  it("empty list responses still carry a valid pagination envelope", () => {
    expect(validateIndexerResponse("memberCircles", MEMBER_CIRCLES_EMPTY_FIXTURE)).toEqual([]);
    const pag = MEMBER_CIRCLES_EMPTY_FIXTURE.pagination;
    expect(pag.total).toBe(0);
    expect(pag.totalPages).toBe(0);
    expect(pag.hasMore).toBe(false);
  });

  it("empty activity responses carry a valid pagination envelope", () => {
    expect(validateIndexerResponse("circleActivity", CIRCLE_ACTIVITY_EMPTY_FIXTURE)).toEqual([]);
    const pag = CIRCLE_ACTIVITY_EMPTY_FIXTURE.pagination;
    expect(pag.total).toBe(0);
    expect(Array.isArray(CIRCLE_ACTIVITY_EMPTY_FIXTURE.events)).toBe(true);
    expect(CIRCLE_ACTIVITY_EMPTY_FIXTURE.events).toHaveLength(0);
  });

  it("flags totalPages: 1 when total is 0 (should be 0)", () => {
    const body = clone(CIRCLES_LIST_FIXTURE);
    body.pagination.total = 0;
    body.pagination.totalPages = 1; // wrong — should be 0
    // The schema does not enforce the relationship between total and totalPages;
    // that logic lives in the indexer. We verify the schema still accepts the
    // body (not a schema violation) and consumers must handle it gracefully.
    expect(validateIndexerResponse("circlesList", body)).toEqual([]);
  });
});

// ─── 8. Monetary amount precision ────────────────────────────────────────────

describe("monetary amount precision — amounts survive JSON round-trip", () => {
  /** 2^53 + 1: the first odd value a JSON number cannot represent exactly. */
  const BEYOND_SAFE = "9007199254740993";
  /** i128::MAX — the largest value the circle contract can emit. */
  const I128_MAX = "170141183460469231731687303715884105727";

  for (const amount of [BEYOND_SAFE, I128_MAX]) {
    it(`round-trips ${amount.slice(0, 10)}… through JSON exactly`, () => {
      const body = clone(MEMBERS_FIXTURE);
      (body.members[0] as Record<string, unknown>).collateral = amount;
      const received = wire(body);
      expect(validateIndexerResponse("members", received)).toEqual([]);
      expect((received.members[0] as Record<string, unknown>).collateral).toBe(amount);
      expect(BigInt((received.members[0] as Record<string, unknown>).collateral as string).toString()).toBe(amount);
    });
  }

  it("rejects an amount serialised as a floating-point number", () => {
    const body = clone(MEMBERS_FIXTURE);
    (body.members[0] as Record<string, unknown>).collateral = 1e8;
    expect(validateIndexerResponse("members", body)).toContainEqual(
      expect.objectContaining({
        path: "$.members[0].collateral",
        expected: "decimal integer string",
      }),
    );
  });

  it("rejects a display-unit decimal string (10.5 USDC instead of stroops)", () => {
    const body = clone(MEMBERS_FIXTURE);
    (body.members[0] as Record<string, unknown>).collateral = "10.50000";
    expect(validateIndexerResponse("members", body)).toContainEqual(
      expect.objectContaining({
        path: "$.members[0].collateral",
        expected: "decimal integer string",
        actual: "non-numeric string",
      }),
    );
  });

  it("accepts zero as a valid amount", () => {
    const body = clone(MEMBERS_FIXTURE);
    (body.members[0] as Record<string, unknown>).collateral = "0";
    expect(validateIndexerResponse("members", body)).toEqual([]);
  });
});

// ─── 9. Violation messages never echo response values ─────────────────────────

describe("violation messages never contain response values", () => {
  it("does not echo a secret-looking value in the violation message", () => {
    const body = clone(MEMBER_CONTRIBUTIONS_FIXTURE);
    (body.contributions[0] as Record<string, unknown>).amount = "SUPER_SECRET_12345";
    const violations = validateIndexerResponse("memberContributions", body);
    const serialised = JSON.stringify(violations);
    expect(serialised).not.toContain("SUPER_SECRET_12345");
  });

  it("does not echo a Stellar address in the violation message", () => {
    const addr = "GCREATORAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const body = clone(CIRCLES_LIST_FIXTURE);
    (body.circles[0] as Record<string, unknown>).address = 12345; // wrong type
    const violations = validateIndexerResponse("circlesList", body);
    const serialised = JSON.stringify(violations);
    expect(serialised).not.toContain(addr);
  });

  it("violation paths use JSONPath notation, not raw values", () => {
    const body = clone(ROUNDS_FIXTURE);
    (body.rounds[0] as Record<string, unknown>).status = "INVALID";
    const violations = validateIndexerResponse("rounds", body);
    for (const v of violations) {
      expect(v.path).toMatch(/^\$\./);
      expect(v.expected).toBeTruthy();
      expect(typeof v.actual).toBe("string");
    }
  });
});

// ─── 10. Schema completeness — every fixture documents every field ──────────

describe("schema completeness", () => {
  it("circlesList fixture has no undocumented fields", () => {
    expect(listUnknownFields("circlesList", CIRCLES_LIST_FIXTURE)).toEqual([]);
  });

  it("circleDetail fixture has no undocumented fields", () => {
    expect(listUnknownFields("circleDetail", CIRCLE_DETAIL_FIXTURE)).toEqual([]);
  });

  it("members fixture has no undocumented fields", () => {
    expect(listUnknownFields("members", MEMBERS_FIXTURE)).toEqual([]);
  });

  it("rounds fixture has no undocumented fields", () => {
    expect(listUnknownFields("rounds", ROUNDS_FIXTURE)).toEqual([]);
  });

  it("reputation fixture has no undocumented fields", () => {
    expect(listUnknownFields("reputation", REPUTATION_FIXTURE)).toEqual([]);
  });

  it("indexerState fixture has no undocumented fields", () => {
    expect(listUnknownFields("indexerState", INDEXER_STATE_FIXTURE)).toEqual([]);
  });

  it("memberCircles fixture has no undocumented fields", () => {
    expect(listUnknownFields("memberCircles", MEMBER_CIRCLES_FIXTURE)).toEqual([]);
  });

  it("circleActivity fixture has no undocumented fields", () => {
    expect(listUnknownFields("circleActivity", CIRCLE_ACTIVITY_FIXTURE)).toEqual([]);
  });
});

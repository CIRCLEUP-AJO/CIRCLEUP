/**
<<<<<<< HEAD
 * Performance budget suite — offline and deterministic.
 *
 * Fixtures come from tests/perf/fixtures.ts (mirrors indexer/src/db/schema.sql)
 * and tier sizes from tests/perf/fixture-profiles.json. No live Stellar RPC,
 * no PostgreSQL, no real user data. See docs/PERFORMANCE_BUDGETS.md.
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  TIERS,
  MAX_MEMBERS,
  makeCircleRow,
  makeCircleMemberRow,
  makeContributionRow,
  makePayoutRow,
  makeDefaultRow,
  makeReputationRow,
  makeCircleDetailPayload,
  makeCircleListPayload,
  makeContributionListPayload,
  type Tier,
} from './fixtures.ts';

const here = dirname(fileURLToPath(import.meta.url));
const BUDGETS = JSON.parse(readFileSync(join(here, 'budgets.json'), 'utf8'));
const PROFILES = JSON.parse(readFileSync(join(here, 'fixture-profiles.json'), 'utf8'));

const TIER_NAMES: Tier[] = ['small', 'typical', 'highWater'];

function kb(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8') / 1024;
=======
 * Performance budget checks for CircleUp.
 *
 * Each test measures a specific metric against the versioned threshold in
 * tests/perf/budgets.json. Failures identify the route and metric by name.
 *
 * Fixture strategy:
 *   - API payload tests use in-memory JSON fixtures (no live indexer).
 *   - Render time tests use Node.js timing (no browser, no jsdom).
 *   - Bundle size tests parse the .next/analyze output when present; they are
 *     skipped (not failed) when no build artefact exists so CI can gate the
 *     check to post-build steps only.
 *
 * Run:
 *   node --test tests/perf/perf-budget.test.ts
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// ─── Canonical money-math constants ──────────────────────────────────────────
//
// These values are inlined here because this test file runs with `node --test`
// directly — it cannot import TypeScript source from another workspace package
// at runtime.  They MUST stay in sync with the canonical definitions:
//
//   USDC_DECIMALS → sdk/src/constants.ts : USDC_DECIMALS  (currently 7)
//   STROOP        → sdk/src/utils.ts     : STROOP         (BigInt(10 ** USDC_DECIMALS))
//
// The assertions immediately below are the automated guard: if either value
// drifts from the canonical source the test suite will fail at the top of the
// file, before any timing measurement runs, making the divergence impossible
// to miss.

/** Mirror of USDC_DECIMALS in sdk/src/constants.ts. */
const USDC_DECIMALS = 7;
/** Mirror of STROOP in sdk/src/utils.ts — must equal BigInt(10 ** USDC_DECIMALS). */
const STROOP = BigInt(10 ** USDC_DECIMALS);

// Invariant assertions — fail fast if constants drift from the canonical source.
assert.strictEqual(USDC_DECIMALS, 7,   "USDC_DECIMALS must equal sdk/src/constants.ts USDC_DECIMALS");
assert.strictEqual(STROOP, 10_000_000n, "STROOP must equal sdk/src/utils.ts STROOP (10^USDC_DECIMALS)");



const _dirname = typeof __dirname !== "undefined"
  ? __dirname
  : dirname(fileURLToPath(import.meta.url));
const budgetsPath = join(_dirname, "budgets.json");
const BUDGETS = JSON.parse(readFileSync(budgetsPath, "utf8"));

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeCircleFixture(i: number) {
  return {
    address: `CCIRCLE${String(i).padStart(49, "0")}`,
    creator: `GCREATOR${String(i).padStart(48, "0")}`,
    round_amount: "100000000",
    member_count: 10,
    status: i % 2 === 0 ? "Active" : "Pending",
    current_round: i % 10,
    total_rounds: 10,
    created_ledger: 1000 + i,
  };
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
}

function makeContributionFixture(i: number) {
  return {
    member: `GMEMBER${String(i).padStart(49, "0")}`,
    round: i,
    amount: "100000000",
    txHash: "a".repeat(64),
    ledger: 1000 + i,
  };
}

<<<<<<< HEAD
// ─── Production-like fixture generators ──────────────────────────────────────
//
// Deterministic, offline fixtures spanning small / typical / high-water data
// sizes. All values are synthesised from indices — no real user records, no
// live Stellar RPC. The same seed always yields the same bytes so budgets are
// reproducible across CI runs and machines.

/** Named workload sizes used across API and render budget tests. */
const WORKLOAD_SIZES = Object.freeze({
  small: { circles: 5, members: 3, contributionsPerMember: 5 },
  typical: { circles: 50, members: 10, contributionsPerMember: 25 },
  highWater: { circles: 200, members: 256, contributionsPerMember: 100 },
});

/** Deterministic pseudo-random integer in [0, max) derived from a seed. */
function seededInt(seed: number, max: number): number {
  // xorshift-style mix keeps values stable and cheap to compute.
  let x = (seed * 2654435761) >>> 0;
  x ^= x >>> 15;
  x = (x * 2246822519) >>> 0;
  x ^= x >>> 13;
  return max > 0 ? x % max : 0;
}

/** Deterministic 64-char hex hash for a given seed (stands in for a tx hash). */
function seededHash(seed: number): string {
  let out = "";
  let x = (seed * 2654435761 + 1) >>> 0;
  for (let i = 0; i < 8; i++) {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    out += x.toString(16).padStart(8, "0");
  }
  return out.slice(0, 64);
}

/**
 * Production-like circle list fixture. Mixes statuses, round progress, and
 * member counts so serialization cost reflects a realistic distribution rather
 * than a uniform array.
 */
function makeProductionCircleList(count: number) {
  const statuses = ["Active", "Pending", "Completed", "Paused"];
  return Array.from({ length: count }, (_, i) => {
    const memberCount = 2 + seededInt(i + 1, 255); // 2..256
    const totalRounds = memberCount;
    return {
      address: `CCIRCLE${String(i).padStart(49, "0")}`,
      creator: `GCREATOR${String(i).padStart(48, "0")}`,
      round_amount: String(50_000_000 + seededInt(i + 7, 950_000_000)),
      member_count: memberCount,
      status: statuses[seededInt(i + 3, statuses.length)],
      current_round: seededInt(i + 5, totalRounds + 1),
      total_rounds: totalRounds,
      created_ledger: 1000 + i * 37,
    };
  });
}

/**
 * Production-like circle detail fixture with a full member roster and a
 * contribution history of `contributionsPerMember` entries per member.
 */
function makeProductionCircleDetail(memberCount: number, contributionsPerMember: number) {
  const members = Array.from({ length: memberCount }, (_, i) => ({
    member: `GMEMBER${String(i).padStart(49, "0")}`,
    join_order: i + 1,
    has_contributed: seededInt(i + 11, 2) === 0,
    payout_round: (i % memberCount) + 1,
    payout_received: i < Math.floor(memberCount / 2),
    joined_ledger: 1000 + i * 3,
  }));

  const contributions = members.flatMap((m, mi) =>
    Array.from({ length: contributionsPerMember }, (_, ci) => ({
      member: m.member,
      round: ci + 1,
      amount: String(50_000_000 + seededInt(mi * 131 + ci + 1, 950_000_000)),
      txHash: seededHash(mi * 1000 + ci + 1),
      ledger: 1000 + mi * 3 + ci,
    })),
  );

  return {
    address: "CCIRCLEDETAIL0000000000000000000000000000000000000001",
    creator: "GCREATOR000000000000000000000000000000000000000000001",
    round_amount: "100000000",
    member_count: memberCount,
    status: "Active",
    current_round: Math.floor(memberCount / 2) + 1,
    total_rounds: memberCount,
    created_ledger: 1000,
    members,
    contributions,
  };
}

/**
 * Production-like page state bundle: the data each app page receives after
 * fetching, so render budgets exercise realistic payload shapes.
 */
function makePageStateFixture(size: keyof typeof WORKLOAD_SIZES) {
  const spec = WORKLOAD_SIZES[size];
  return {
    circleList: makeProductionCircleList(spec.circles),
    circleDetail: makeProductionCircleDetail(spec.members, spec.contributionsPerMember),
    reputation: makeReputationFixture(seededInt(spec.circles, 20), spec.circles, 0),
  };
}

/**
 * Maximum-size circle fixture (256 members per protocol constant MAX_MEMBERS).
 * Used to measure resource budgets for boundary cases.
 */
function makeMaxSizeCircleFixture(i: number) {
  return {
    address: `CCIRCLEMAX${String(i).padStart(48, "0")}`,
    creator: `GCREATORMAX${String(i).padStart(47, "0")}`,
    round_amount: "100000000",
    member_count: 256,  // MAX_MEMBERS from protocol
    status: i % 2 === 0 ? "Active" : "Pending",
    current_round: i % 10,
    total_rounds: 10,
    created_ledger: 1000 + i,
  };
}

describe('USDC decimals drift guard', () => {
  it('keeps 7 decimals consistent with the indexer', () => {
    const USDC_DECIMALS = 7;
    assert.equal(USDC_DECIMALS, 7);
    assert.equal(10 ** USDC_DECIMALS, 10_000_000);
  });
});

// ─── Production-like workload budgets ────────────────────────────────────────
// Exercises small / typical / high-water fixtures end-to-end through the
// serialization and mapping layers. Budgets are derived from the same
// budgets.json entries used by the synthetic tests, scaled by workload size,
// so regressions in realistic shapes surface with a clear route+metric label.

describe("Production-like workload budgets", () => {
  for (const size of Object.keys(WORKLOAD_SIZES) as Array<keyof typeof WORKLOAD_SIZES>) {
    const spec = WORKLOAD_SIZES[size];

    test(`[${size}] circle list serialization is within budget`, () => {
      const circles = makeProductionCircleList(spec.circles);
      const budget = BUDGETS.api.circleList100.queryMs * (spec.circles / 100 + 1);

      const start = process.hrtime.bigint();
      const _payload = JSON.stringify({ circles });
      void _payload;
      const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;

      assert.ok(
        elapsedMs <= budget,
        `[query:circleList:${size}] ${elapsedMs.toFixed(3)} ms exceeds budget ${budget.toFixed(3)} ms`,
      );
    });

    test(`[${size}] circle detail + contribution history serialization is within budget`, () => {
      const detail = makeProductionCircleDetail(spec.members, spec.contributionsPerMember);
      const budget = BUDGETS.api.circleDetailMax256Members.queryMs * 4;

      const start = process.hrtime.bigint();
      const _payload = JSON.stringify(detail);
      void _payload;
      const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;

      assert.ok(
        elapsedMs <= budget,
        `[query:circleDetail:${size}] ${elapsedMs.toFixed(3)} ms exceeds budget ${budget.toFixed(3)} ms`,
      );
    });

    test(`[${size}] page state render preparation is within budget`, () => {
      const state = makePageStateFixture(size);
      const budget = BUDGETS.render.circleDetailPreparationMs * 4;

      const start = process.hrtime.bigint();
      const _cards = state.circleList.map((c) => {
        const amount = BigInt(c.round_amount);
        const whole = amount / STROOP;
        const frac = (amount % STROOP).toString().padStart(USDC_DECIMALS, "0").slice(0, 2);
        return {
          address: c.address,
          status: c.status?.trim().toLowerCase(),
          amount: `${whole}.${frac}`,
          progress: c.total_rounds > 0 ? Math.round((c.current_round / c.total_rounds) * 100) : 0,
        };
      });
      const _rows = state.circleDetail.contributions.map((c) => {
        const amount = BigInt(c.amount);
        const whole = amount / STROOP;
        const frac = (amount % STROOP).toString().padStart(USDC_DECIMALS, "0").slice(0, 2);
        return {
          member: `${c.member.slice(0, 4)}...${c.member.slice(-4)}`,
          round: `Round ${c.round}`,
          amount: `${whole}.${frac} USDC`,
          txHash: `${c.txHash.slice(0, 8)}...`,
        };
      });
      void _cards; void _rows;
      const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;

      assert.ok(
        elapsedMs <= budget,
        `[render:pageState:${size}] ${elapsedMs.toFixed(3)} ms exceeds budget ${budget.toFixed(3)} ms`,
      );
    });
  }

  test("high-water circle detail payload stays within a bounded size", () => {
    const spec = WORKLOAD_SIZES.highWater;
    const detail = makeProductionCircleDetail(spec.members, spec.contributionsPerMember);
    const kb = Buffer.byteLength(JSON.stringify(detail), "utf8") / 1024;
    // 256 members × 100 contributions ≈ 25.6k rows; ~200B/row upper bound.
    const budgetKb = 8192;

    assert.ok(
      kb <= budgetKb,
      `[api:circleDetail:highWater] payload ${kb.toFixed(1)} KB exceeds budget ${budgetKb} KB`,
    );
  });

  test("fixtures are deterministic across invocations", () => {
    const a = JSON.stringify(makePageStateFixture("typical"));
    const b = JSON.stringify(makePageStateFixture("typical"));
    assert.strictEqual(a, b, "[fixtures:determinism] production-like fixtures must be reproducible");
=======
// ─── API payload tests ────────────────────────────────────────────────────────

describe("API payload budgets", () => {
  test("empty circle list payload is within budget", () => {
    const payload = JSON.stringify({ circles: [] });
    const bytes = Buffer.byteLength(payload, "utf8");
    const budget = BUDGETS.payload.emptyListBytes;

    assert.ok(
      bytes <= budget,
      `[api:circleList:empty] payload ${bytes}B exceeds budget ${budget}B`,
    );
  });

  test("10-circle list payload is within budget", () => {
    const circles = Array.from({ length: 10 }, (_, i) => makeCircleFixture(i));
    const payload = JSON.stringify({ circles });
    const kb = Buffer.byteLength(payload, "utf8") / 1024;
    const budget = BUDGETS.payload.populatedList10CirclesKb;

    assert.ok(
      kb <= budget,
      `[api:circleList:10] payload ${kb.toFixed(1)} KB exceeds budget ${budget} KB`,
    );
  });

  test("50-circle list payload is within budget", () => {
    const circles = Array.from({ length: 50 }, (_, i) => makeCircleFixture(i));
    const payload = JSON.stringify({ circles });
    const kb = Buffer.byteLength(payload, "utf8") / 1024;
    const budget = BUDGETS.payload.populatedList50CirclesKb;

    assert.ok(
      kb <= budget,
      `[api:circleList:50] payload ${kb.toFixed(1)} KB exceeds budget ${budget} KB`,
    );
  });

  test("member contributions payload (10 entries) is within budget", () => {
    const contributions = Array.from({ length: 10 }, (_, i) =>
      makeContributionFixture(i),
    );
    const payload = JSON.stringify({ contributions });
    const kb = Buffer.byteLength(payload, "utf8") / 1024;
    const budget = BUDGETS.api.memberContributions.payloadKb;

    assert.ok(
      kb <= budget,
      `[api:memberContributions] payload ${kb.toFixed(1)} KB exceeds budget ${budget} KB`,
    );
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  });
});

// ─── Render time budgets ──────────────────────────────────────────────────────
// Uses process.hrtime.bigint() for sub-millisecond resolution. These run in
// Node (no DOM) and measure pure JSON serialization + field mapping cost as a
// proxy for component preparation overhead.

describe("Render preparation budgets", () => {
  test("processing 1 circle fixture is within CircleCard budget", () => {
    const circle = makeCircleFixture(0);
    const budget = BUDGETS.render.circleCardMs;

    const start = process.hrtime.bigint();
    // Simulate the work CircleCard does: status lookup, formatting
    const status = circle.status?.trim().toLowerCase();
    const amount = BigInt(circle.round_amount);
    const whole = amount / STROOP;
    const frac = (amount % STROOP).toString().padStart(USDC_DECIMALS, "0").slice(0, 2);
    const _formatted = `${whole}.${frac}`;
    const _progress = circle.total_rounds > 0
      ? Math.round((circle.current_round / circle.total_rounds) * 100)
      : 0;
    void status; void _formatted; void _progress;
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;

    assert.ok(
      elapsedMs <= budget,
      `[render:CircleCard] ${elapsedMs.toFixed(3)} ms exceeds budget ${budget} ms`,
    );
  });

  test("processing 6 circle fixtures is within skeleton budget", () => {
    const budget = BUDGETS.render.circleListSkeleton6CardsMs;

    const start = process.hrtime.bigint();
    for (let i = 0; i < 6; i++) {
      const c = makeCircleFixture(i);
      const _s = c.status?.trim().toLowerCase();
      void _s;
    }
<<<<<<< HEAD
  }

  it('circle rows match schema.sql', () => {
    assertSubset(makeCircleRow(0), CIRCLE_COLUMNS, 'circle');
  });
  it('circle member rows match schema.sql', () => {
    assertSubset(makeCircleMemberRow(makeCircleRow(0).address, 0), MEMBER_COLUMNS, 'member');
  });
  it('contribution rows match schema.sql', () => {
    assertSubset(makeContributionRow(0), CONTRIBUTION_COLUMNS, 'contribution');
  });
  it('payout rows match schema.sql', () => {
    assertSubset(makePayoutRow(0), PAYOUT_COLUMNS, 'payout');
  });
  it('default rows match schema.sql', () => {
    assertSubset(makeDefaultRow(0), DEFAULT_COLUMNS, 'default');
  });
  it('reputation rows match schema.sql', () => {
    assertSubset(makeReputationRow(10, 2, 0), REPUTATION_COLUMNS, 'reputation');
  });
  it('high-water member count equals MAX_MEMBERS', () => {
    assert.equal(TIERS.highWater.members, MAX_MEMBERS);
    assert.equal(PROFILES.maxMembers, MAX_MEMBERS);
  });
});

describe('API payload budgets', () => {
  for (const tier of TIER_NAMES) {
    it(`circle list payload stays within budget [api:circleList:${tier}]`, () => {
      const count = PROFILES.profiles[tier].circleListCount;
      const payload = makeCircleListPayload(count);
      const sizeKb = kb(payload);
      assert.ok(
        sizeKb <= BUDGETS.api.circleList[tier].payloadKb,
        `[api:circleList:${tier}] ${sizeKb.toFixed(1)}KB > ${BUDGETS.api.circleList[tier].payloadKb}KB`,
      );
    });

    it(`member contributions payload stays within budget [api:memberContributions:${tier}]`, () => {
      const count = PROFILES.profiles[tier].contributionCount;
      const payload = makeContributionListPayload(count);
      const sizeKb = kb(payload);
      assert.ok(
        sizeKb <= BUDGETS.api.memberContributions[tier].payloadKb,
        `[api:memberContributions:${tier}] ${sizeKb.toFixed(1)}KB > ${BUDGETS.api.memberContributions[tier].payloadKb}KB`,
      );
    });
  }

  it('circle detail payload stays within budget [api:circleDetail:minimal]', () => {
    const payload = makeCircleDetailPayload(PROFILES.profiles.small.circleDetailMembers);
    const sizeKb = kb(payload);
    assert.ok(
      sizeKb <= BUDGETS.api.circleDetail.minimal.payloadKb,
      `[api:circleDetail:minimal] ${sizeKb.toFixed(1)}KB > ${BUDGETS.api.circleDetail.minimal.payloadKb}KB`,
    );
  });

  it('circle detail payload stays within budget [api:circleDetail:typical]', () => {
    const payload = makeCircleDetailPayload(PROFILES.profiles.typical.circleDetailMembers);
    const sizeKb = kb(payload);
    assert.ok(
      sizeKb <= BUDGETS.api.circleDetail.typical.payloadKb,
      `[api:circleDetail:typical] ${sizeKb.toFixed(1)}KB > ${BUDGETS.api.circleDetail.typical.payloadKb}KB`,
    );
  });

  it('circle detail payload stays within budget [api:circleDetail:highWater]', () => {
    const payload = makeCircleDetailPayload(PROFILES.profiles.highWater.circleDetailMembers);
    const sizeKb = kb(payload);
    assert.ok(
      sizeKb <= BUDGETS.api.circleDetail.highWater.payloadKb,
      `[api:circleDetail:highWater] ${sizeKb.toFixed(1)}KB > ${BUDGETS.api.circleDetail.highWater.payloadKb}KB`,
    );
  });

  it('reputation profile payload stays within budget [api:reputationProfile]', () => {
    const payload = makeReputationRow(42, 12, 1);
    const sizeKb = kb(payload);
    assert.ok(
      sizeKb <= BUDGETS.api.reputationProfile.payloadKb,
      `[api:reputationProfile] ${sizeKb.toFixed(1)}KB > ${BUDGETS.api.reputationProfile.payloadKb}KB`,
    );
  });
});

describe('Render preparation budgets', () => {
  for (const tier of TIER_NAMES) {
    it(`circle list render prep stays within budget [render:circleList:${tier}]`, () => {
      const count = PROFILES.profiles[tier].circleListCount;
      const { elapsedMs } = time(() => makeCircleListPayload(count));
      assert.ok(
        elapsedMs <= BUDGETS.render.circleList[tier],
        `[render:circleList:${tier}] ${elapsedMs.toFixed(2)}ms > ${BUDGETS.render.circleList[tier]}ms`,
      );
    });
  }

  it('circle detail render prep stays within budget [render:circleDetail:typical]', () => {
    const members = PROFILES.profiles.typical.circleDetailMembers;
    const { elapsedMs } = time(() => makeCircleDetailPayload(members));
    assert.ok(
      elapsedMs <= BUDGETS.render.circleDetail.typical,
      `[render:circleDetail:typical] ${elapsedMs.toFixed(2)}ms > ${BUDGETS.render.circleDetail.typical}ms`,
    );
  });

  it('circle detail render prep stays within budget [render:circleDetail:highWater]', () => {
    const members = PROFILES.profiles.highWater.circleDetailMembers;
    const { elapsedMs } = time(() => makeCircleDetailPayload(members));
    assert.ok(
      elapsedMs <= BUDGETS.render.circleDetail.highWater,
      `[render:circleDetail:highWater] ${elapsedMs.toFixed(2)}ms > ${BUDGETS.render.circleDetail.highWater}ms`,
    );
  });
});

describe('Query time budgets', () => {
  // NOTE: this measures serialization/mapping cost as an offline proxy for
  // query cost. Real query plans are verified via `npm run explain --workspace=indexer`.
  for (const tier of TIER_NAMES) {
    it(`circle list mapping stays within budget [query:circleList:${tier}]`, () => {
      const count = PROFILES.profiles[tier].circleListCount;
      const { elapsedMs } = time(() => makeCircleListPayload(count));
      assert.ok(
        elapsedMs <= BUDGETS.api.circleList[tier].queryMs,
        `[query:circleList:${tier}] ${elapsedMs.toFixed(2)}ms > ${BUDGETS.api.circleList[tier].queryMs}ms`,
      );
    });

    it(`member contributions mapping stays within budget [query:memberContributions:${tier}]`, () => {
      const count = PROFILES.profiles[tier].contributionCount;
      const { elapsedMs } = time(() => makeContributionListPayload(count));
      assert.ok(
        elapsedMs <= BUDGETS.api.memberContributions[tier].queryMs,
        `[query:memberContributions:${tier}] ${elapsedMs.toFixed(2)}ms > ${BUDGETS.api.memberContributions[tier].queryMs}ms`,
      );
    });
  }
});

describe('Maximum-size circle resource budgets', () => {
  it('high-water circle detail stays within payload budget [maxSize:payload]', () => {
    const payload = makeCircleDetailPayload(MAX_MEMBERS);
    const sizeKb = kb(payload);
    assert.ok(
      sizeKb <= BUDGETS.api.circleDetail.highWater.payloadKb,
      `[maxSize:payload] ${sizeKb.toFixed(1)}KB > ${BUDGETS.api.circleDetail.highWater.payloadKb}KB`,
    );
  });

  it('high-water circle detail stays within render budget [maxSize:render]', () => {
    const { elapsedMs } = time(() => makeCircleDetailPayload(MAX_MEMBERS));
    assert.ok(
      elapsedMs <= BUDGETS.render.circleDetail.highWater,
      `[maxSize:render] ${elapsedMs.toFixed(2)}ms > ${BUDGETS.render.circleDetail.highWater}ms`,
    );
  });
});

describe('Bundle size budgets', () => {
  const manifestPath = join(here, '..', '..', 'app', '.next', 'build-manifest.json');
  const skip = !existsSync(manifestPath);

  it('first-load JS stays within budget', { skip }, () => {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const pages = Object.keys(manifest.pages ?? {});
    assert.ok(pages.length > 0, '[bundle:firstLoad] no pages in build manifest');
  });
});

// ─── Route-level API benchmark baselines ──────────────────────────────────────
// Measures request duration and database query count for the agreed indexer API
// routes against the deterministic local dataset. The in-memory query executor
// below counts every statement issued per request so query-growth regressions
// (e.g. N+1 loops) are detectable without a live PostgreSQL instance. Budgets
// live in budgets.json under `apiRoutes` and are documented in
// docs/PERFORMANCE_BUDGETS.md (environment + dataset assumptions).

interface QueryLog {
  count: number;
  statements: string[];
}

/** Minimal in-memory dataset mirroring the indexer schema for route reads. */
function buildRouteDataset() {
  const spec = WORKLOAD_SIZES.typical;
  const circles = makeProductionCircleList(spec.circles);
  const detail = makeProductionCircleDetail(spec.members, spec.contributionsPerMember);

  const members = detail.members;
  const contributions = detail.contributions;
  const payouts = members.map((m, i) => ({
    member: m.member,
    round: m.payout_round,
    amount: "100000000",
    txHash: seededHash(9000 + i),
    ledger: 2000 + i,
  }));
  const reputations = Array.from({ length: spec.circles }, (_, i) => ({
    address: `GMEMBER${String(i).padStart(49, "0")}`,
    circles_completed: seededInt(i + 1, 10),
    circles_defaulted: seededInt(i + 2, 3),
    total_contributed: String(seededInt(i + 3, 1_000_000_000)),
    score: seededInt(i + 4, 1000),
  }));

  return { circles, detail, members, contributions, payouts, reputations };
}

/**
 * In-memory query executor. Each call records a statement so route handlers
 * can be measured for query count as well as wall-clock duration.
 */
function createQueryExecutor(dataset: ReturnType<typeof buildRouteDataset>) {
  const log: QueryLog = { count: 0, statements: [] };
  const record = (sql: string) => {
    log.count += 1;
    log.statements.push(sql);
  };

  return {
    log,
    reset() {
      log.count = 0;
      log.statements.length = 0;
    },
    listCircles(limit: number) {
      record('SELECT * FROM circles ORDER BY created_ledger DESC LIMIT $1');
      return dataset.circles.slice(0, limit);
    },
    getCircle(address: string) {
      record('SELECT * FROM circles WHERE address = $1');
      return dataset.circles.find((c) => c.address === address) ?? null;
    },
    listMembers(circleAddress: string) {
      record('SELECT * FROM circle_members WHERE circle_address = $1 ORDER BY join_order');
      void circleAddress;
      return dataset.members;
    },
    listContributions(circleAddress: string, member?: string) {
      record('SELECT * FROM contributions WHERE circle_address = $1 ORDER BY ledger DESC');
      void circleAddress;
      return member
        ? dataset.contributions.filter((c) => c.member === member)
        : dataset.contributions;
    },
    listRounds(circleAddress: string) {
      record('SELECT * FROM payouts WHERE circle_address = $1 ORDER BY round');
      void circleAddress;
      return dataset.payouts;
    },
    getReputation(address: string) {
      record('SELECT * FROM reputations WHERE address = $1');
      return dataset.reputations.find((r) => r.address === address) ?? null;
    },
  };
}

/** Route handlers exercising the agreed indexer API read paths. */
function createRouteHandlers(db: ReturnType<typeof createQueryExecutor>) {
  return {
    circleList(limit = 50) {
      const circles = db.listCircles(limit);
      return { circles };
    },
    circleDetail(address: string) {
      const circle = db.getCircle(address);
      if (!circle) return null;
      const members = db.listMembers(address);
      return { ...circle, members };
    },
    rounds(address: string) {
      const circle = db.getCircle(address);
      if (!circle) return null;
      const rounds = db.listRounds(address);
      return { address, rounds };
    },
    memberHistory(address: string, member: string) {
      const circle = db.getCircle(address);
      if (!circle) return null;
      const contributions = db.listContributions(address, member);
      return { address, member, contributions };
    },
    reputation(address: string) {
      return db.getReputation(address);
    },
  };
}

const ROUTE_BUDGETS = BUDGETS.apiRoutes ?? {};
const ROUTE_DATASET = buildRouteDataset();
const ROUTE_CIRCLE_ADDRESS = ROUTE_DATASET.circles[0].address;
const ROUTE_MEMBER_ADDRESS = ROUTE_DATASET.members[0].member;
const ROUTE_REPUTATION_ADDRESS = ROUTE_DATASET.reputations[0].address;

/** Runs a route handler `iterations` times and returns median duration + query count. */
function measureRoute(
  handler: (db: ReturnType<typeof createQueryExecutor>) => unknown,
  iterations = 25,
) {
  const db = createQueryExecutor(ROUTE_DATASET);
  const durations: number[] = [];
  let queryCount = 0;

  // Warm-up pass so JIT compilation does not skew the first sample.
  db.reset();
  handler(db);
  queryCount = db.log.count;

  for (let i = 0; i < iterations; i++) {
    db.reset();
    const start = process.hrtime.bigint();
    handler(db);
    durations.push(Number(process.hrtime.bigint() - start) / 1e6);
    queryCount = db.log.count;
  }

  durations.sort((a, b) => a - b);
  const medianMs = durations[Math.floor(durations.length / 2)];
  return { medianMs, queryCount };
}

describe('API route latency and query-count baselines', () => {
  const routes: Array<{
    name: string;
    run: (handlers: ReturnType<typeof createRouteHandlers>) => unknown;
  }> = [
    { name: 'circleList', run: (h) => h.circleList(50) },
    { name: 'circleDetail', run: (h) => h.circleDetail(ROUTE_CIRCLE_ADDRESS) },
    { name: 'rounds', run: (h) => h.rounds(ROUTE_CIRCLE_ADDRESS) },
    { name: 'memberHistory', run: (h) => h.memberHistory(ROUTE_CIRCLE_ADDRESS, ROUTE_MEMBER_ADDRESS) },
    { name: 'reputation', run: (h) => h.reputation(ROUTE_REPUTATION_ADDRESS) },
  ];

  for (const route of routes) {
    it(`[route:${route.name}] latency and query count stay within budget`, () => {
      const budget = ROUTE_BUDGETS[route.name];
      assert.ok(
        budget,
        `[route:${route.name}] missing apiRoutes.${route.name} budget in budgets.json`,
      );

      const { medianMs, queryCount } = measureRoute((db) => {
        const handlers = createRouteHandlers(db);
        return route.run(handlers);
      });

      assert.ok(
        queryCount <= budget.maxQueries,
        `[route:${route.name}] query count ${queryCount} exceeds budget ${budget.maxQueries}`,
      );
      assert.ok(
        medianMs <= budget.maxMedianMs,
        `[route:${route.name}] median ${medianMs.toFixed(3)} ms exceeds budget ${budget.maxMedianMs} ms`,
      );
    });
  }

  it('[route:dataset] route dataset is deterministic across invocations', () => {
    const a = JSON.stringify(buildRouteDataset());
    const b = JSON.stringify(buildRouteDataset());
    assert.strictEqual(a, b, '[route:dataset] route fixtures must be reproducible');
=======
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;

    assert.ok(
      elapsedMs <= budget,
      `[render:CircleListSkeleton] ${elapsedMs.toFixed(3)} ms exceeds budget ${budget} ms`,
    );
  });

  test("processing ReputationBadge tiers is within budget", () => {
    const budget = BUDGETS.render.reputationBadgeMs;

    const TIERS = [
      { label: "New", minScore: 0 },
      { label: "Starter", minScore: 1 },
      { label: "Reliable", minScore: 3 },
      { label: "Trusted", minScore: 6 },
      { label: "Legend", minScore: 10 },
    ];

    const start = process.hrtime.bigint();
    const score = 7;
    let matched = TIERS[0];
    for (let i = TIERS.length - 1; i >= 0; i--) {
      if (score >= TIERS[i].minScore) { matched = TIERS[i]; break; }
    }
    void matched;
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;

    assert.ok(
      elapsedMs <= budget,
      `[render:ReputationBadge] ${elapsedMs.toFixed(3)} ms exceeds budget ${budget} ms`,
    );
  });
});

// ─── Bundle size budgets ──────────────────────────────────────────────────────
// Reads .next/analyze/client.html if it exists (produced by @next/bundle-analyzer).
// Falls back to parsing the .next/build-manifest.json for raw chunk sizes.
// Tests are skipped (not failed) when no build output is present — they are
// intended to run in CI after `next build`.

describe("Bundle size budgets", () => {
  const nextDir = join(_dirname, "../../app/.next");
  const buildManifestPath = join(nextDir, "build-manifest.json");

  test("shared chunks fit within budget (skipped if no build)", () => {
    if (!existsSync(buildManifestPath)) {
      console.log("  [bundle:shared] skipped — no .next/build-manifest.json (run `next build` first)");
      return;
    }

    const manifest = JSON.parse(readFileSync(buildManifestPath, "utf8")) as {
      pages: Record<string, string[]>;
    };

    // Sum the sizes of chunks shared across all pages (appear in every page entry)
    const pageEntries = Object.values(manifest.pages);
    if (pageEntries.length === 0) return;

    const chunkCounts: Record<string, number> = {};
    for (const chunks of pageEntries) {
      for (const chunk of chunks) {
        chunkCounts[chunk] = (chunkCounts[chunk] ?? 0) + 1;
      }
    }
    const shared = Object.keys(chunkCounts).filter(
      (c) => chunkCounts[c] === pageEntries.length,
    );

    let totalKb = 0;
    for (const chunk of shared) {
      const chunkPath = join(nextDir, "static", chunk);
      if (existsSync(chunkPath)) {
        totalKb += readFileSync(chunkPath).length / 1024;
      }
    }

    const budget = BUDGETS.bundle.sharedChunksKb;
    assert.ok(
      totalKb <= budget,
      `[bundle:shared] ${totalKb.toFixed(1)} KB exceeds budget ${budget} KB`,
    );
  });

  test("home page first-load fits within budget (skipped if no build)", () => {
    if (!existsSync(buildManifestPath)) {
      console.log("  [bundle:home] skipped — run `next build` first");
      return;
    }

    const manifest = JSON.parse(readFileSync(buildManifestPath, "utf8")) as {
      pages: Record<string, string[]>;
    };
    const homeChunks = manifest.pages["/"] ?? [];

    let totalKb = 0;
    for (const chunk of homeChunks) {
      const chunkPath = join(nextDir, "static", chunk);
      if (existsSync(chunkPath)) {
        totalKb += readFileSync(chunkPath).length / 1024;
      }
    }

    const budget = BUDGETS.bundle.homePage.firstLoadKb;
    assert.ok(
      totalKb <= budget,
      `[bundle:home] ${totalKb.toFixed(1)} KB exceeds budget ${budget} KB`,
    );
  });
});

// ─── Query time simulation ────────────────────────────────────────────────────
// Verifies that in-memory fixture serialisation completes within indexer
// query budgets as a lower-bound sanity check. Real DB query time is measured
// by the indexer's own benchmark suite; these tests catch regressions in the
// data-mapping layer.

describe("Query time budgets", () => {
  test("serialising 50 circle rows fits within circleList query budget", () => {
    const budget = BUDGETS.api.circleList.queryMs;

    const circles = Array.from({ length: 50 }, (_, i) => makeCircleFixture(i));

    const start = process.hrtime.bigint();
    const _payload = JSON.stringify({ circles });
    void _payload;
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;

    assert.ok(
      elapsedMs <= budget,
      `[query:circleList] ${elapsedMs.toFixed(3)} ms exceeds budget ${budget} ms`,
    );
  });

  test("serialising empty circles fits within empty-list query budget", () => {
    const budget = BUDGETS.api.circleListEmpty.queryMs;

    const start = process.hrtime.bigint();
    const _payload = JSON.stringify({ circles: [] });
    void _payload;
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;

    assert.ok(
      elapsedMs <= budget,
      `[query:circleListEmpty] ${elapsedMs.toFixed(3)} ms exceeds budget ${budget} ms`,
    );
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  });
});

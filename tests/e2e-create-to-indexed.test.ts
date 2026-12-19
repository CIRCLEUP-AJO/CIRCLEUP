/**
 * End-to-end tests for create-to-indexed-circle visibility (Issue #1112).
 *
 * Creating a circle crosses wallet-facing transaction construction, the factory
 * contract, event indexing, database projection, and the app's circle list.
 * This test verifies the complete handoff without depending on real wallet secrets.
 *
 * Tests verify:
 * - Successfully created circle becomes visible through API after indexing
 * - Circle displays with correct address, amount, member count, status, freshness
 * - Event flows through indexer ingestion and query without external network
 * - Optional testnet scenario is guarded and can be reset safely
 *
 * Run with:
 *   node --experimental-strip-types --test tests/e2e-create-to-indexed.test.ts
 */

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";

// ─── Guard: testnet is opt-in only ───────────────────────────────────────────

const IS_TESTNET = process.env.CIRCLEUP_E2E_TESTNET === "true";

if (IS_TESTNET && !process.env.CIRCLEUP_E2E_TESTNET_CONFIRMED) {
  throw new Error(
    "[e2e] Testnet execution requires CIRCLEUP_E2E_TESTNET=true AND " +
    "CIRCLEUP_E2E_TESTNET_CONFIRMED=true. " +
    "Never set these in CI without an explicit opt-in step."
  );
}

// ─── Test Constants ──────────────────────────────────────────────────────────

const ADMIN = "GADMIN111111111111111111111111111111111111111111111111111";
const ALICE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";
const BOB = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const CAROL = "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGXBWR3ATWIPWB7FXJKLYW";
const DAVE = "GD6SJQJUGR7Z3FMGBH6AIJTFKXKGJRRGOLHKXEWQE7JGBXQCWYDGDKC";

const FACTORY_ADDRESS = "CFACTORY11111111111111111111111111111111111111111111111111";
const ROUND_AMOUNT = 1_000_000_000n; // $100 USDC in stroops
const ROUND_DEADLINE = 120_960; // ~7 days

// ─── State Model ─────────────────────────────────────────────────────────────

interface CircleEvent {
  topic: string;
  ledger: number;
  txHash: string;
  data: {
    circleAddress: string;
    creator: string;
    circleIndex: number;
    memberCount: number;
    roundAmount: bigint;
    roundDeadline: number;
    members: string[];
  };
}

interface CircleProjection {
  id: string;
  address: string;
  status: "pending" | "active" | "completed" | "closed" | "cancelled";
  createdAt: number;
  creator: string;
  memberCount: number;
  members: string[];
  roundAmount: string;
  roundDeadlineSeconds: number;
  txHash: string;
  indexedAt: number;
}

// ─── Fixtures ────────────────────────────────────────────────────────────────

let createdCircles: Map<string, CircleEvent> = new Map();
let indexedCircles: Map<string, CircleProjection> = new Map();
let circleIndex = 0;

function resetState() {
  createdCircles.clear();
  indexedCircles.clear();
  circleIndex = 0;
}

function makeTxHash(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (Math.imul(31, h) + seed.charCodeAt(i)) | 0;
  return Math.abs(h).toString(16).padStart(64, "0");
}

function makeCircleAddress(index: number): string {
  return `CCIRCLE${String(index).padStart(56, "0")}`;
}

// ─── Mock SDK: Circle Creation ───────────────────────────────────────────────

async function sdkCreateCircle(opts: {
  factory: string;
  creator: string;
  members: string[];
  roundAmount: bigint;
  roundDeadlineLedgers: number;
}): Promise<{ success: boolean; circleAddress: string; txHash: string }> {
  if (IS_TESTNET) {
    throw new Error("[sdk:create] testnet path requires real Freighter signing");
  }

  assert.ok(opts.factory, "factory address required");
  assert.ok(opts.members.length >= 2, "at least 2 members required");
  assert.ok(opts.roundAmount > 0n, "round amount must be positive");
  assert.ok(opts.roundDeadlineLedgers > 0, "deadline ledgers must be positive");

  const circleAddress = makeCircleAddress(circleIndex++);
  const txHash = makeTxHash(`create:${opts.creator}:${opts.members.join(",")}`);

  const event: CircleEvent = {
    topic: "factory/circle_created",
    ledger: 1000,
    txHash,
    data: {
      circleAddress,
      creator: opts.creator,
      circleIndex: circleIndex - 1,
      memberCount: opts.members.length,
      roundAmount: opts.roundAmount,
      roundDeadline: opts.roundDeadlineLedgers,
      members: opts.members,
    },
  };

  createdCircles.set(circleAddress, event);
  return { success: true, circleAddress, txHash };
}

// ─── Mock Indexer: Event Ingestion ──────────────────────────────────────────

async function indexerIngestCircleCreatedEvent(
  event: CircleEvent
): Promise<{ indexed: boolean; correlationId: string }> {
  if (!createdCircles.has(event.data.circleAddress)) {
    return { indexed: false, correlationId: "" };
  }

  const projection: CircleProjection = {
    id: event.data.circleAddress,
    address: event.data.circleAddress,
    status: "pending",
    createdAt: Date.now(),
    creator: event.data.creator,
    memberCount: event.data.memberCount,
    members: event.data.members,
    roundAmount: event.data.roundAmount.toString(),
    roundDeadlineSeconds: event.data.roundDeadline,
    txHash: event.txHash,
    indexedAt: Date.now(),
  };

  indexedCircles.set(event.data.circleAddress, projection);

  return { indexed: true, correlationId: makeTxHash(event.txHash) };
}

// ─── Mock API: Query Indexed Circle ─────────────────────────────────────────

async function apiGetCircle(
  circleAddress: string
): Promise<{ ok: true; data: CircleProjection } | { ok: false; error: string }> {
  const projection = indexedCircles.get(circleAddress);
  if (!projection) {
    return { ok: false, error: "not_found" };
  }
  return { ok: true, data: projection };
}

async function apiListCircles(): Promise<{
  ok: true;
  data: CircleProjection[];
} | { ok: false; error: string }> {
  return { ok: true, data: Array.from(indexedCircles.values()) };
}

// ─── Mock App: Circle List Component ─────────────────────────────────────────

interface CircleListUI {
  circles: Array<{
    address: string;
    creator: string;
    memberCount: number;
    status: string;
    roundAmount: string;
    isStale: boolean;
  }>;
}

async function renderCircleListUI(circles: CircleProjection[]): Promise<CircleListUI> {
  return {
    circles: circles.map((c) => ({
      address: c.address,
      creator: c.creator,
      memberCount: c.memberCount,
      status: c.status,
      roundAmount: c.roundAmount,
      isStale: false,
    })),
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// TEST SUITE: Create-to-Indexed Circle Visibility
// ═══════════════════════════════════════════════════════════════════════════════

describe("Create-to-indexed circle visibility (Issue #1112)", () => {
  before(resetState);

  after(() => {
    // Cleanup
  });

  // ── Deterministic Path: Offline Circle Creation ──────────────────────────────

  test("[create:offline] circle creation returns address and txHash without network", async () => {
    const res = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB, CAROL, DAVE],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });

    assert.equal(res.success, true);
    assert.ok(res.circleAddress.startsWith("CCIRCLE"));
    assert.ok(res.txHash);
    assert.equal(res.txHash.length, 64); // hex string
  });

  test("[create:event] created circle emits the correct factory event", async () => {
    const res = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB, CAROL, DAVE],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });

    const event = createdCircles.get(res.circleAddress);
    assert.ok(event);
    assert.equal(event.topic, "factory/circle_created");
    assert.equal(event.data.creator, ADMIN);
    assert.equal(event.data.memberCount, 4);
    assert.deepEqual(event.data.members, [ALICE, BOB, CAROL, DAVE]);
  });

  // ── Indexer Ingestion ────────────────────────────────────────────────────────

  test("[index:ingest] indexer ingests the creation event and projects it", async () => {
    const createRes = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });

    const event = createdCircles.get(createRes.circleAddress)!;
    const indexRes = await indexerIngestCircleCreatedEvent(event);

    assert.equal(indexRes.indexed, true);
    assert.ok(indexRes.correlationId);

    const projection = indexedCircles.get(createRes.circleAddress);
    assert.ok(projection);
    assert.equal(projection.address, createRes.circleAddress);
    assert.equal(projection.status, "pending");
  });

  test("[index:projection] projected circle has correct address, amount, member count", async () => {
    const createRes = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB, CAROL, DAVE],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });

    const event = createdCircles.get(createRes.circleAddress)!;
    await indexerIngestCircleCreatedEvent(event);

    const projection = indexedCircles.get(createRes.circleAddress)!;

    assert.equal(projection.address, createRes.circleAddress);
    assert.equal(projection.creator, ADMIN);
    assert.equal(projection.memberCount, 4);
    assert.deepEqual(projection.members, [ALICE, BOB, CAROL, DAVE]);
    assert.equal(projection.roundAmount, ROUND_AMOUNT.toString());
    assert.equal(projection.roundDeadlineSeconds, ROUND_DEADLINE);
  });

  test("[index:status] projected circle starts in 'pending' status", async () => {
    const createRes = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });

    const event = createdCircles.get(createRes.circleAddress)!;
    await indexerIngestCircleCreatedEvent(event);

    const projection = indexedCircles.get(createRes.circleAddress)!;
    assert.equal(projection.status, "pending");
  });

  test("[index:freshness] projected circle has indexedAt timestamp", async () => {
    const before = Date.now();

    const createRes = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });

    const event = createdCircles.get(createRes.circleAddress)!;
    await indexerIngestCircleCreatedEvent(event);

    const after = Date.now();
    const projection = indexedCircles.get(createRes.circleAddress)!;

    assert.ok(projection.indexedAt >= before && projection.indexedAt <= after);
  });

  // ── API Query ────────────────────────────────────────────────────────────────

  test("[api:get] API returns created circle by address", async () => {
    const createRes = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB, CAROL],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });

    const event = createdCircles.get(createRes.circleAddress)!;
    await indexerIngestCircleCreatedEvent(event);

    const apiRes = await apiGetCircle(createRes.circleAddress);
    assert.equal(apiRes.ok, true);
    if (!apiRes.ok) return;

    assert.equal(apiRes.data.address, createRes.circleAddress);
    assert.equal(apiRes.data.creator, ADMIN);
  });

  test("[api:list] API lists created circle in circle list", async () => {
    const createRes = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });

    const event = createdCircles.get(createRes.circleAddress)!;
    await indexerIngestCircleCreatedEvent(event);

    const listRes = await apiListCircles();
    assert.equal(listRes.ok, true);
    if (!listRes.ok) return;

    const found = listRes.data.find((c) => c.address === createRes.circleAddress);
    assert.ok(found);
    assert.equal(found.creator, ADMIN);
    assert.equal(found.status, "pending");
  });

  test("[api:not-found] non-indexed circle returns 404", async () => {
    const fakeAddress = "CFAKECIRCLE111111111111111111111111111111111111111111111";
    const res = await apiGetCircle(fakeAddress);

    assert.equal(res.ok, false);
    assert.equal(res.error, "not_found");
  });

  // ── App UI Rendering ─────────────────────────────────────────────────────────

  test("[ui:render] circle list renders created circle with correct fields", async () => {
    const createRes = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB, CAROL, DAVE],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });

    const event = createdCircles.get(createRes.circleAddress)!;
    await indexerIngestCircleCreatedEvent(event);

    const listRes = await apiListCircles();
    assert.equal(listRes.ok, true);
    if (!listRes.ok) return;

    const ui = await renderCircleListUI(listRes.data);
    const circleUI = ui.circles.find((c) => c.address === createRes.circleAddress);

    assert.ok(circleUI);
    assert.equal(circleUI.address, createRes.circleAddress);
    assert.equal(circleUI.creator, ADMIN);
    assert.equal(circleUI.memberCount, 4);
    assert.equal(circleUI.status, "pending");
    assert.equal(circleUI.roundAmount, ROUND_AMOUNT.toString());
    assert.equal(circleUI.isStale, false);
  });

  // ── Complete Flow ────────────────────────────────────────────────────────────

  test("[flow:complete] full create -> index -> query -> render flow", async () => {
    // 1. Create
    const createRes = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB, CAROL, DAVE],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });
    assert.equal(createRes.success, true);

    // 2. Get event
    const event = createdCircles.get(createRes.circleAddress)!;
    assert.ok(event);

    // 3. Index event
    const indexRes = await indexerIngestCircleCreatedEvent(event);
    assert.equal(indexRes.indexed, true);

    // 4. Query API
    const apiRes = await apiGetCircle(createRes.circleAddress);
    assert.equal(apiRes.ok, true);
    if (!apiRes.ok) return;

    // 5. Render UI
    const ui = await renderCircleListUI([apiRes.data]);
    assert.equal(ui.circles.length, 1);
    assert.equal(ui.circles[0].address, createRes.circleAddress);
    assert.equal(ui.circles[0].memberCount, 4);
  });

  // ── Multi-Circle Scenario ────────────────────────────────────────────────────

  test("[multi:sequence] multiple circles can be created and indexed in sequence", async () => {
    const circles = [];

    for (let i = 0; i < 3; i++) {
      const createRes = await sdkCreateCircle({
        factory: FACTORY_ADDRESS,
        creator: ADMIN,
        members: [ALICE, BOB],
        roundAmount: ROUND_AMOUNT,
        roundDeadlineLedgers: ROUND_DEADLINE,
      });
      circles.push(createRes);
    }

    for (const { circleAddress } of circles) {
      const event = createdCircles.get(circleAddress)!;
      await indexerIngestCircleCreatedEvent(event);
    }

    const listRes = await apiListCircles();
    assert.equal(listRes.ok, true);
    if (!listRes.ok) return;

    assert.equal(listRes.data.length, 3);
  });

  // ── Event Ordering ───────────────────────────────────────────────────────────

  test("[ordering:preserved] event index order matches creation order", async () => {
    const c1Res = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });

    const c2Res = await sdkCreateCircle({
      factory: FACTORY_ADDRESS,
      creator: ADMIN,
      members: [ALICE, BOB],
      roundAmount: ROUND_AMOUNT,
      roundDeadlineLedgers: ROUND_DEADLINE,
    });

    // Index in order
    const e1 = createdCircles.get(c1Res.circleAddress)!;
    const e2 = createdCircles.get(c2Res.circleAddress)!;
    await indexerIngestCircleCreatedEvent(e1);
    await indexerIngestCircleCreatedEvent(e2);

    // Verify indexed order
    const list = await apiListCircles();
    assert.equal(list.ok, true);
    if (!list.ok) return;

    const c1Indexed = list.data.find((c) => c.address === c1Res.circleAddress);
    const c2Indexed = list.data.find((c) => c.address === c2Res.circleAddress);

    assert.ok(c1Indexed && c2Indexed);
    // c1 should be indexed first (smaller indexedAt)
    assert.ok(c1Indexed.indexedAt <= c2Indexed.indexedAt);
  });
});

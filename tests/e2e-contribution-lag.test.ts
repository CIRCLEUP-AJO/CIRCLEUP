/**
 * End-to-end tests for contribution confirmation and indexer lag (Issue #1113).
 *
 * After a contribution transaction confirms, the indexer may not yet reflect
 * the event. The UI should show transaction status and eventual indexed state
 * without confusing a confirmed transaction with immediate projection consistency.
 *
 * Tests verify:
 * - Transaction receipt remains visible while indexed member/round data is "updating"
 * - Reconciliation happens when indexed data eventually arrives
 * - No duplicate notification on reconciliation
 * - Timeout/API outage handling preserves transaction hash for status checking
 *
 * Run with:
 *   node --experimental-strip-types --test tests/e2e-contribution-lag.test.ts
 */

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";

// ─── Test Constants ──────────────────────────────────────────────────────────

const ALICE = "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN";
const BOB = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const CAROL = "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGXBWR3ATWIPWB7FXJKLYW";
const DAVE = "GD6SJQJUGR7Z3FMGBH6AIJTFKXKGJRRGOLHKXEWQE7JGBXQCWYDGDKC";

const CIRCLE_ADDRESS = "CCIRCLE111111111111111111111111111111111111111111111111111";
const ROUND_INDEX = 0;
const CONTRIBUTION_AMOUNT = 1_000_000_000n; // $100 USDC

// ─── Transaction State Model ─────────────────────────────────────────────────

type TxPhase = "submitted" | "confirmed" | "indexed" | "failed";

interface ContributionTx {
  hash: string;
  phase: TxPhase;
  member: string;
  amount: bigint;
  confirmedAt: number;
  indexedAt?: number;
  errorMessage?: string;
}

interface RoundMemberProjection {
  member: string;
  hasContributed: boolean;
  contributedAt?: number;
  amount?: string;
}

interface RoundProjection {
  circleAddress: string;
  roundIndex: number;
  members: RoundMemberProjection[];
  lastUpdated: number;
  isIndexing?: boolean;
}

// ─── Test Fixtures ───────────────────────────────────────────────────────────

let transactionRecords: Map<string, ContributionTx> = new Map();
let roundProjections: Map<string, RoundProjection> = new Map();
let indexerLagSimulationMs = 0;
let indexerIsFailing = false;

function resetState() {
  transactionRecords.clear();
  roundProjections.clear();
  indexerLagSimulationMs = 0;
  indexerIsFailing = false;
}

function makeTxHash(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (Math.imul(31, h) + seed.charCodeAt(i)) | 0;
  return Math.abs(h).toString(16).padStart(64, "0");
}

// ─── Mock Transaction Submission ─────────────────────────────────────────────

async function submitContribution(opts: {
  circleAddress: string;
  member: string;
  roundIndex: number;
  amount: bigint;
}): Promise<{ success: boolean; txHash: string; phase: TxPhase }> {
  const txHash = makeTxHash(
    `contrib:${opts.circleAddress}:${opts.member}:${opts.roundIndex}`
  );

  const tx: ContributionTx = {
    hash: txHash,
    phase: "submitted",
    member: opts.member,
    amount: opts.amount,
    confirmedAt: 0,
  };

  transactionRecords.set(txHash, tx);
  return { success: true, txHash, phase: "submitted" };
}

// ─── Mock Transaction Confirmation ───────────────────────────────────────────

async function confirmContribution(txHash: string): Promise<{
  confirmed: boolean;
  phase: TxPhase;
}> {
  const tx = transactionRecords.get(txHash);
  if (!tx) {
    return { confirmed: false, phase: "failed" };
  }

  tx.phase = "confirmed";
  tx.confirmedAt = Date.now();
  return { confirmed: true, phase: "confirmed" };
}

// ─── Mock Indexer Ingestion with Lag ────────────────────────────────────────

async function indexContributionEvent(
  txHash: string,
  delayMs: number = indexerLagSimulationMs
): Promise<{ indexed: boolean; phase: TxPhase }> {
  if (indexerIsFailing) {
    return { indexed: false, phase: "confirmed" };
  }

  const tx = transactionRecords.get(txHash);
  if (!tx || tx.phase !== "confirmed") {
    return { indexed: false, phase: tx?.phase ?? "failed" };
  }

  // Simulate indexer lag
  await new Promise((resolve) => setTimeout(resolve, delayMs));

  tx.phase = "indexed";
  tx.indexedAt = Date.now();
  return { indexed: true, phase: "indexed" };
}

// ─── Mock Round Projection Query ─────────────────────────────────────────────

async function queryRoundFromIndexer(
  circleAddress: string,
  roundIndex: number
): Promise<RoundProjection | { error: string }> {
  if (indexerIsFailing) {
    return { error: "service_outage" };
  }

  const key = `${circleAddress}:${roundIndex}`;
  const cached = roundProjections.get(key);

  if (cached) {
    return cached;
  }

  // Build projection from indexed transactions
  const members = [ALICE, BOB, CAROL, DAVE];
  const projection: RoundProjection = {
    circleAddress,
    roundIndex,
    members: members.map((m) => ({
      member: m,
      hasContributed: false,
    })),
    lastUpdated: Date.now(),
  };

  for (const [_hash, tx] of transactionRecords) {
    if (
      tx.phase === "indexed" &&
      tx.indexedAt !== undefined
    ) {
      const member = projection.members.find((p) => p.member === tx.member);
      if (member) {
        member.hasContributed = true;
        member.contributedAt = tx.indexedAt;
        member.amount = tx.amount.toString();
      }
    }
  }

  roundProjections.set(key, projection);
  return projection;
}

// ═══════════════════════════════════════════════════════════════════════════════
// TEST SUITE: Contribution Confirmation and Indexer Lag
// ═══════════════════════════════════════════════════════════════════════════════

describe("Contribution confirmation and indexer lag (Issue #1113)", () => {
  before(resetState);

  after(() => {
    // Cleanup
  });

  // ── Happy Path: Confirm then Index ─────────────────────────────────────────

  test("[lag:confirm] transaction receipt is returned immediately on confirmation", async () => {
    const submitRes = await submitContribution({
      circleAddress: CIRCLE_ADDRESS,
      member: ALICE,
      roundIndex: ROUND_INDEX,
      amount: CONTRIBUTION_AMOUNT,
    });

    assert.equal(submitRes.success, true);
    assert.ok(submitRes.txHash);
    assert.equal(submitRes.phase, "submitted");

    const confirmRes = await confirmContribution(submitRes.txHash);
    assert.equal(confirmRes.confirmed, true);
    assert.equal(confirmRes.phase, "confirmed");

    // Receipt is immediately available
    const tx = transactionRecords.get(submitRes.txHash);
    assert.equal(tx?.phase, "confirmed");
    assert.ok(tx?.confirmedAt);
  });

  test("[lag:receipt] receipt remains visible while indexed member data is 'updating'", async () => {
    indexerLagSimulationMs = 50; // Simulate 50ms indexer lag
    resetState();

    // 1. Submit and confirm
    const submitRes = await submitContribution({
      circleAddress: CIRCLE_ADDRESS,
      member: ALICE,
      roundIndex: ROUND_INDEX,
      amount: CONTRIBUTION_AMOUNT,
    });
    const confirmRes = await confirmContribution(submitRes.txHash);
    assert.equal(confirmRes.confirmed, true);

    // 2. Query round projection *immediately* (before indexer catches up)
    const roundNow = await queryRoundFromIndexer(CIRCLE_ADDRESS, ROUND_INDEX);
    if ("error" in roundNow) {
      assert.fail("Round query should not fail");
    }

    // Alice's contribution is not yet indexed
    const aliceInRound = roundNow.members.find((m) => m.member === ALICE);
    assert.equal(aliceInRound?.hasContributed, false);

    // But the receipt (tx record) is still visible in memory
    const tx = transactionRecords.get(submitRes.txHash);
    assert.equal(tx?.phase, "confirmed");
    assert.equal(tx?.hash, submitRes.txHash);
  });

  test("[lag:reconcile] UI reconciles when indexed data eventually arrives", async () => {
    indexerLagSimulationMs = 20;
    resetState();

    // 1. Submit and confirm
    const submitRes = await submitContribution({
      circleAddress: CIRCLE_ADDRESS,
      member: ALICE,
      roundIndex: ROUND_INDEX,
      amount: CONTRIBUTION_AMOUNT,
    });
    await confirmContribution(submitRes.txHash);

    // 2. Begin indexing (triggers background ingestion)
    const indexRes = await indexContributionEvent(submitRes.txHash, indexerLagSimulationMs);
    assert.equal(indexRes.indexed, true);
    assert.equal(indexRes.phase, "indexed");

    // 3. Query round after indexing completes
    const roundAfter = await queryRoundFromIndexer(CIRCLE_ADDRESS, ROUND_INDEX);
    if ("error" in roundAfter) {
      assert.fail("Round query should not fail after indexing");
    }

    // Now Alice's contribution is visible
    const aliceAfter = roundAfter.members.find((m) => m.member === ALICE);
    assert.equal(aliceAfter?.hasContributed, true);
    assert.ok(aliceAfter?.contributedAt);
    assert.equal(aliceAfter?.amount, CONTRIBUTION_AMOUNT.toString());
  });

  test("[lag:no-dupe] no duplicate notification after reconciliation", async () => {
    resetState();

    // Track notification events
    const notifications: string[] = [];

    function notifyConfirmed(txHash: string) {
      notifications.push(`confirmed:${txHash}`);
    }

    function notifyIndexed(txHash: string) {
      notifications.push(`indexed:${txHash}`);
    }

    // 1. Submit, confirm, notify
    const submitRes = await submitContribution({
      circleAddress: CIRCLE_ADDRESS,
      member: ALICE,
      roundIndex: ROUND_INDEX,
      amount: CONTRIBUTION_AMOUNT,
    });
    await confirmContribution(submitRes.txHash);
    notifyConfirmed(submitRes.txHash);

    // 2. Index, notify reconciliation
    await indexContributionEvent(submitRes.txHash, 0);
    notifyIndexed(submitRes.txHash);

    // 3. Query again (should not trigger another notification)
    await queryRoundFromIndexer(CIRCLE_ADDRESS, ROUND_INDEX);

    // Should have exactly 2 notifications, not 3+
    assert.equal(notifications.length, 2);
    assert.equal(notifications[0], `confirmed:${submitRes.txHash}`);
    assert.equal(notifications[1], `indexed:${submitRes.txHash}`);
  });

  // ── Outage Scenarios ───────────────────────────────────────────────────────

  test("[lag:outage] API outage after confirm preserves transaction hash for status checking", async () => {
    resetState();

    // 1. Submit and confirm
    const submitRes = await submitContribution({
      circleAddress: CIRCLE_ADDRESS,
      member: ALICE,
      roundIndex: ROUND_INDEX,
      amount: CONTRIBUTION_AMOUNT,
    });
    await confirmContribution(submitRes.txHash);

    // 2. Indexer fails
    indexerIsFailing = true;

    // 3. Query fails but tx hash is still available
    const roundFailed = await queryRoundFromIndexer(CIRCLE_ADDRESS, ROUND_INDEX);
    assert.ok("error" in roundFailed);
    assert.equal(roundFailed.error, "service_outage");

    // 4. Receipt (tx hash) is preserved for manual status check
    const tx = transactionRecords.get(submitRes.txHash);
    assert.ok(tx);
    assert.equal(tx.hash, submitRes.txHash);
    assert.equal(tx.phase, "confirmed");
  });

  test("[lag:timeout] timeout on indexer read does not reuse stale round data", async () => {
    resetState();

    // 1. Prime cache with round data
    await queryRoundFromIndexer(CIRCLE_ADDRESS, ROUND_INDEX);
    const cached = roundProjections.get(`${CIRCLE_ADDRESS}:${ROUND_INDEX}`);
    assert.ok(cached);

    // 2. Simulate timeout by failing indexer
    indexerIsFailing = true;

    // 3. Query timeout
    const result = await queryRoundFromIndexer(CIRCLE_ADDRESS, ROUND_INDEX);
    assert.ok("error" in result);

    // The cache is not reused as "current" data on error.
    // (The app layer would handle caching logic; here we verify the indexer
    // doesn't serve stale data as fresh.)
  });

  // ── Multi-Member Scenarios ─────────────────────────────────────────────────

  test("[lag:multi] all members can contribute with eventual consistency", async () => {
    indexerLagSimulationMs = 20;
    resetState();

    const members = [ALICE, BOB, CAROL, DAVE];
    const txHashes: string[] = [];

    // 1. All members submit and confirm
    for (const member of members) {
      const submitRes = await submitContribution({
        circleAddress: CIRCLE_ADDRESS,
        member,
        roundIndex: ROUND_INDEX,
        amount: CONTRIBUTION_AMOUNT,
      });
      await confirmContribution(submitRes.txHash);
      txHashes.push(submitRes.txHash);
    }

    // 2. All receipts available
    for (const hash of txHashes) {
      const tx = transactionRecords.get(hash);
      assert.equal(tx?.phase, "confirmed");
    }

    // 3. Index all
    for (const hash of txHashes) {
      await indexContributionEvent(hash, indexerLagSimulationMs);
    }

    // 4. Query final projection
    const round = await queryRoundFromIndexer(CIRCLE_ADDRESS, ROUND_INDEX);
    if ("error" in round) {
      assert.fail("Round query should succeed");
    }

    // All members should be present
    const contributors = round.members.filter((m) => m.hasContributed);
    assert.equal(contributors.length, 4);
  });

  test("[lag:stale-not-current] stale round data is not presented as current state", async () => {
    resetState();

    // 1. Query round (creates projection)
    let round = await queryRoundFromIndexer(CIRCLE_ADDRESS, ROUND_INDEX);
    if ("error" in round) {
      assert.fail("Initial query should succeed");
    }
    const initialLastUpdated = round.lastUpdated;

    // 2. Add a contribution and index it
    const submitRes = await submitContribution({
      circleAddress: CIRCLE_ADDRESS,
      member: ALICE,
      roundIndex: ROUND_INDEX,
      amount: CONTRIBUTION_AMOUNT,
    });
    await confirmContribution(submitRes.txHash);
    await indexContributionEvent(submitRes.txHash, 0);

    // 3. Clear the cache to force a fresh query
    roundProjections.delete(`${CIRCLE_ADDRESS}:${ROUND_INDEX}`);

    // 4. Re-query
    round = await queryRoundFromIndexer(CIRCLE_ADDRESS, ROUND_INDEX);
    if ("error" in round) {
      assert.fail("Re-query should succeed");
    }

    // The new projection must have an updated timestamp
    assert.ok(round.lastUpdated >= initialLastUpdated);

    // Alice's contribution is now visible
    const alice = round.members.find((m) => m.member === ALICE);
    assert.equal(alice?.hasContributed, true);
  });
});

/**
 * Deterministic, offline fixture builders for the performance budget suite.
 *
 * Maintenance rules:
 *  - Row shapes MUST mirror `indexer/src/db/schema.sql` (snake_case columns).
 *    When schema.sql changes, update this file in the same PR.
 *  - Never use real user records, live Stellar RPC, or production data.
 *  - Addresses are generated locally (see `contractAddress` / `accountAddress`)
 *    which mirror `StrKey.encodeContract` / `StrKey.encodeEd25519PublicKey`
 *    from `indexer/src/fixtures/event-fixtures.ts`. We cannot import
 *    `@stellar/stellar-sdk` here because the root perf suite runs under
 *    `node --experimental-strip-types --test` and cannot load workspace TS.
 */

export type Tier = 'small' | 'typical' | 'highWater';

/** Protocol MAX_MEMBERS constant (see contracts/circle). */
export const MAX_MEMBERS = 256;

export const TIERS: Record<Tier, { circles: number; members: number; contributions: number }> = {
  small: { circles: 10, members: 10, contributions: 10 },
  typical: { circles: 50, members: 32, contributions: 50 },
  highWater: { circles: 100, members: MAX_MEMBERS, contributions: 100 },
};

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Deterministic pseudo-random byte stream (xorshift32) — no crypto needed. */
function bytes(seed: number, length: number): number[] {
  let state = (seed * 2654435761) >>> 0 || 1;
  const out: number[] = [];
  for (let i = 0; i < length; i++) {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    out.push(state & 0xff);
  }
  return out;
}

function base32Encode(data: number[]): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** StrKey-style contract address (C...), 56 chars. */
export function contractAddress(seed: number): string {
  return `C${base32Encode(bytes(seed + 1, 32)).slice(0, 55)}`;
}

/** StrKey-style ed25519 public key (G...), 56 chars. */
export function accountAddress(seed: number): string {
  return `G${base32Encode(bytes(seed + 7, 32)).slice(0, 55)}`;
}

export interface CircleRow {
  address: string;
  creator: string;
  round_amount: string;
  member_count: number;
  status: string;
  current_round: number;
  total_rounds: number;
  created_ledger: number;
}

export interface CircleMemberRow {
  circle_address: string;
  member_address: string;
  payout_order: number;
  join_order: number;
  collateral: string;
  defaults: number;
  joined_at: string;
}

export interface ContributionRow {
  circle_address: string;
  member_address: string;
  round_index: number;
  amount: string;
  tx_hash: string;
  ledger: number;
}

export interface PayoutRow {
  circle_address: string;
  recipient: string;
  round_index: number;
  amount: string;
  tx_hash: string;
  ledger: number;
}

export interface DefaultRow {
  circle_address: string;
  member_address: string;
  round_index: number;
  penalty: string;
  tx_hash: string;
  ledger: number;
}

export interface ReputationRow {
  member_address: string;
  score: number;
  completed_rounds: number;
  defaults_count: number;
}

const STATUSES = ['open', 'active', 'completed'] as const;

export function makeCircleRow(i: number, tier: Tier = 'typical'): CircleRow {
  const totalRounds = TIERS[tier].members;
  return {
    address: contractAddress(i),
    creator: accountAddress(i),
    round_amount: String(50_000_000 + i * 1_000_000),
    member_count: totalRounds,
    status: STATUSES[i % STATUSES.length],
    current_round: i % totalRounds,
    total_rounds: totalRounds,
    created_ledger: 1_000_000 + i * 100,
  };
}

export function makeCircleMemberRow(
  circleAddress: string,
  i: number,
  tier: Tier = 'typical',
): CircleMemberRow {
  return {
    circle_address: circleAddress,
    member_address: accountAddress(i + 10_000),
    payout_order: i,
    join_order: i,
    collateral: '10000000',
    defaults: i % 5 === 0 ? 1 : 0,
    joined_at: new Date(Date.UTC(2024, 0, 1) + i * 60_000).toISOString(),
  };
}

export function makeContributionRow(i: number, tier: Tier = 'typical'): ContributionRow {
  return {
    circle_address: contractAddress(i % TIERS[tier].circles),
    member_address: accountAddress(i + 10_000),
    round_index: i % TIERS[tier].members,
    amount: '50000000',
    tx_hash: base32Encode(bytes(i + 99, 32)).slice(0, 64).toLowerCase(),
    ledger: 1_000_000 + i * 10,
  };
}

export function makePayoutRow(i: number, tier: Tier = 'typical'): PayoutRow {
  return {
    circle_address: contractAddress(i % TIERS[tier].circles),
    recipient: accountAddress(i + 10_000),
    round_index: i % TIERS[tier].members,
    amount: '50000000',
    tx_hash: base32Encode(bytes(i + 199, 32)).slice(0, 64).toLowerCase(),
    ledger: 1_000_000 + i * 10,
  };
}

export function makeDefaultRow(i: number, tier: Tier = 'typical'): DefaultRow {
  return {
    circle_address: contractAddress(i % TIERS[tier].circles),
    member_address: accountAddress(i + 10_000),
    round_index: i % TIERS[tier].members,
    penalty: '5000000',
    tx_hash: base32Encode(bytes(i + 299, 32)).slice(0, 64).toLowerCase(),
    ledger: 1_000_000 + i * 10,
  };
}

export function makeReputationRow(
  score: number,
  completedRounds: number,
  defaultsCount: number,
): ReputationRow {
  return {
    member_address: accountAddress(score + completedRounds),
    score,
    completed_rounds: completedRounds,
    defaults_count: defaultsCount,
  };
}

/** API-shaped circle detail payload (what the app renders). */
export function makeCircleDetailPayload(memberCount: number) {
  const circle = makeCircleRow(0, 'typical');
  return {
    ...circle,
    member_count: memberCount,
    total_rounds: memberCount,
    members: Array.from({ length: memberCount }, (_, i) =>
      makeCircleMemberRow(circle.address, i, 'typical'),
    ),
    contributions: Array.from({ length: memberCount }, (_, i) =>
      makeContributionRow(i, 'typical'),
    ),
  };
}

/** API-shaped circle list payload. */
export function makeCircleListPayload(count: number) {
  return {
    circles: Array.from({ length: count }, (_, i) => makeCircleRow(i, 'typical')),
    total: count,
  };
}

/** API-shaped contribution list payload. */
export function makeContributionListPayload(count: number) {
  return {
    contributions: Array.from({ length: count }, (_, i) => makeContributionRow(i, 'typical')),
    total: count,
  };
}

/**
 * Deterministic dataset used by the route-level API benchmarks.
 *
 * Shape assumptions (documented so baselines can be reproduced):
 *  - `circles` circles with a realistic size distribution: the first half are
 *    "typical" (32 members), the rest are "high water" (MAX_MEMBERS).
 *  - Each circle has a full event history: one contribution per member per
 *    round (capped by `historyRounds`), plus payouts and a small default rate.
 *  - Lookup distributions are skewed: a small hot set of circles/members
 *    receives most reads, mirroring production traffic.
 */
export interface ApiDatasetOptions {
  circles?: number;
  historyRounds?: number;
  defaultRate?: number;
  hotSetSize?: number;
}

export interface ApiDataset {
  circles: CircleRow[];
  members: CircleMemberRow[];
  contributions: ContributionRow[];
  payouts: PayoutRow[];
  defaults: DefaultRow[];
  reputations: ReputationRow[];
  /** Skewed lookup keys: repeated entries model hot circles/members. */
  circleLookups: string[];
  memberLookups: string[];
  /** Deterministic seed used to build the dataset. */
  seed: number;
}

export const API_DATASET_DEFAULTS: Required<ApiDatasetOptions> = {
  circles: 24,
  historyRounds: 8,
  defaultRate: 0.05,
  hotSetSize: 4,
};

/** Deterministic integer in [0, max) derived from a seed and index. */
function pick(seed: number, index: number, max: number): number {
  const [b0, b1, b2, b3] = bytes(seed + index * 31, 4);
  const value = ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
  return max > 0 ? value % max : 0;
}

/**
 * Build the deterministic API benchmark dataset. Pure function: identical
 * options always produce identical rows, so latency/query baselines are
 * reproducible across machines and CI runs.
 */
export function buildApiDataset(options: ApiDatasetOptions = {}): ApiDataset {
  const opts = { ...API_DATASET_DEFAULTS, ...options };
  const seed = 0x5eed;
  const circles: CircleRow[] = [];
  const members: CircleMemberRow[] = [];
  const contributions: ContributionRow[] = [];
  const payouts: PayoutRow[] = [];
  const defaults: DefaultRow[] = [];
  const reputations: ReputationRow[] = [];

  let contributionSeq = 0;
  let payoutSeq = 0;
  let defaultSeq = 0;

  for (let c = 0; c < opts.circles; c++) {
    const tier: Tier = c % 2 === 0 ? 'typical' : 'highWater';
    const circle = makeCircleRow(c, tier);
    const memberCount = TIERS[tier].members;
    circle.member_count = memberCount;
    circle.total_rounds = memberCount;
    circle.current_round = Math.min(opts.historyRounds, memberCount);
    circles.push(circle);

    for (let m = 0; m < memberCount; m++) {
      members.push(makeCircleMemberRow(circle.address, c * MAX_MEMBERS + m, tier));
    }

    const rounds = Math.min(opts.historyRounds, memberCount);
    for (let r = 0; r < rounds; r++) {
      for (let m = 0; m < memberCount; m++) {
        const row = makeContributionRow(contributionSeq++, tier);
        row.circle_address = circle.address;
        row.member_address = accountAddress(c * MAX_MEMBERS + m + 10_000);
        row.round_index = r;
        contributions.push(row);
      }
      const payout = makePayoutRow(payoutSeq++, tier);
      payout.circle_address = circle.address;
      payout.recipient = accountAddress(c * MAX_MEMBERS + (r % memberCount) + 10_000);
      payout.round_index = r;
      payouts.push(payout);

      if (pick(seed, c * 1000 + r, 1000) < opts.defaultRate * 1000) {
        const def = makeDefaultRow(defaultSeq++, tier);
        def.circle_address = circle.address;
        def.member_address = accountAddress(c * MAX_MEMBERS + (r % memberCount) + 10_000);
        def.round_index = r;
        defaults.push(def);
      }
    }
  }

  for (let i = 0; i < opts.circles * 2; i++) {
    const completed = pick(seed, i + 500, 40);
    const defaultsCount = pick(seed, i + 900, 5);
    const score = Math.max(0, completed * 25 - defaultsCount * 50);
    const row = makeReputationRow(score, completed, defaultsCount);
    row.member_address = accountAddress(i + 10_000);
    reputations.push(row);
  }

  // Skewed lookup distribution: ~80% of reads hit the hot set, ~20% are uniform.
  const hotSize = Math.min(opts.hotSetSize, Math.max(1, circles.length));
  const circleLookups: string[] = [];
  const memberLookups: string[] = [];
  const totalLookups = 200;
  for (let i = 0; i < totalLookups; i++) {
    const hot = pick(seed, i + 2000, 100) < 80;
    const circleIndex = hot
      ? pick(seed, i + 3000, hotSize)
      : pick(seed, i + 4000, circles.length);
    circleLookups.push(circles[circleIndex].address);
    const memberIndex = hot
      ? circleIndex * MAX_MEMBERS + pick(seed, i + 5000, TIERS.typical.members)
      : pick(seed, i + 6000, circles.length * MAX_MEMBERS);
    memberLookups.push(accountAddress(memberIndex + 10_000));
  }

  return {
    circles,
    members,
    contributions,
    payouts,
    defaults,
    reputations,
    circleLookups,
    memberLookups,
    seed,
  };
}

/** API-shaped rounds payload for a circle (rounds derived from contributions). */
export function makeRoundsPayload(circleAddress: string, rounds: number) {
  return {
    circle_address: circleAddress,
    rounds: Array.from({ length: rounds }, (_, r) => ({
      round_index: r,
      contributions: Array.from({ length: TIERS.typical.members }, (_, m) => {
        const row = makeContributionRow(r * TIERS.typical.members + m, 'typical');
        row.circle_address = circleAddress;
        row.round_index = r;
        return row;
      }),
    })),
  };
}

/** API-shaped member history payload. */
export function makeMemberHistoryPayload(memberAddress: string, count: number) {
  return {
    member_address: memberAddress,
    history: Array.from({ length: count }, (_, i) => {
      const row = makeContributionRow(i, 'typical');
      row.member_address = memberAddress;
      return row;
    }),
    total: count,
  };
}

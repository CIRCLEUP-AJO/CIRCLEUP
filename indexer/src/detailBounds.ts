/**
 * Documented response-size bounds for circle detail reads (issue #1054).
 *
 * Circle detail responses combine a circle row with member and round-related
 * records. Two of those collections have a contractual maximum; the rest grow
 * with circle history and can exceed any single response. This module is the
 * single source of truth for both classes of bound and for the pure helpers
 * that turn a bounded batch of rows into an honest envelope: exact totals,
 * how many rows were returned, whether anything was held back, and an explicit
 * continuation token or link for the remainder.
 *
 * Bound classes
 * ─────────────
 *   Contract-bounded  `members[]` can never exceed CONTRACT_MAX_MEMBERS (the
 *                      circle factory rejects creation above it), so the detail
 *                      response may embed the whole roster in one batch. The
 *                      batch is still fetched with LIMIT max+1 so a roster that
 *                      somehow exceeds the contract bound is reported as
 *                      incomplete (summary.complete === false) with a
 *                      continuation cursor, never silently truncated.
 *   History-dependent  contributions, defaults and payouts grow once per round
 *                      for the life of the circle. The grouped rounds response
 *                      returns at most ROUNDS_CATEGORY_ROW_BUDGET source rows
 *                      per category, alongside exact COUNT(*) totals in
 *                      `roundsSummary`, `truncated` flags, and a
 *                      `continuation.history` link to the paginated flat
 *                      history endpoint. A large history is therefore never
 *                      represented as complete.
 *
 * Wire contract
 * ──────────────
 * The members cursor emitted here is an opaque, versioned token (base64url
 * JSON) carrying the keyset values `(payout_order, member_address)` of the
 * last row of a page. Adding fields is additive; removing, renaming or
 * re-encoding fields requires a MEMBERS_CURSOR_VERSION bump and a deprecation
 * window, exactly like the history cursor policy in historyCursor.ts. Tokens
 * are validated on intake and any malformed token is rejected with HTTP 400 —
 * clients must restart the scan without a cursor.
 */

// ─── Contract bounds (mirror contracts/circle_factory MAX_MEMBERS/MIN_MEMBERS) ──

/** Smallest roster the factory accepts. */
export const CONTRACT_MIN_MEMBERS = 2;

/** Largest roster the factory accepts; the detail response's members bound. */
export const CONTRACT_MAX_MEMBERS = 256;

// ─── Response bounds ──────────────────────────────────────────────────────────

/**
 * Rows of `members[]` embedded in one GET /circles/:address response.
 * Contract-bounded at CONTRACT_MAX_MEMBERS, so one batch is always the whole
 * roster; the extra row is only fetched to detect contract-violating data.
 */
export const DETAIL_MEMBERS_BATCH_LIMIT = CONTRACT_MAX_MEMBERS;

/**
 * Rows of `members[]` returned by one GET /circles/:address/members page.
 * History-independent collection, but pages stay bounded so a single response
 * can never grow with the roster beyond this documented page size.
 */
export const MEMBERS_PAGE_MAX_LIMIT = 100;

/** Default page size for GET /circles/:address/members. */
export const MEMBERS_PAGE_DEFAULT_LIMIT = 100;

/**
 * Source rows per category (contributions, defaults, payouts) that the
 * grouped GET /circles/:address/rounds response reads and returns. Exact
 * totals beyond this budget are reported in `roundsSummary` with truncated
 * flags plus a continuation link to the flat history endpoint.
 */
export const ROUNDS_CATEGORY_ROW_BUDGET = 100;

/**
 * Per-circle summary lists in GET /reputation/:member (per-circle
 * contribution and default counts). Bounded like every other collection; a
 * member active in many circles gets truncated flags plus the paginated
 * /members/:member/circles continuation instead of an oversized array.
 */
export const REPUTATION_SUMMARY_ROW_BUDGET = 100;

/** Read-only view of the bounds published in API responses and docs. */
export const PUBLIC_DETAIL_BOUNDS = {
  membersDetailBatchLimit: DETAIL_MEMBERS_BATCH_LIMIT,
  membersPageMaxLimit: MEMBERS_PAGE_MAX_LIMIT,
  roundsCategoryRowBudget: ROUNDS_CATEGORY_ROW_BUDGET,
  reputationSummaryRowBudget: REPUTATION_SUMMARY_ROW_BUDGET,
} as const;

/** Version of the members cursor token layout (see wire contract above). */
export const MEMBERS_CURSOR_VERSION = 1;

/** Upper bound on an accepted members cursor token. */
export const MAX_MEMBERS_CURSOR_LENGTH = 512;

// ─── Batch summary shape ─────────────────────────────────────────────────────

/** Honest description of one bounded collection in a response. */
export interface CollectionBatchSummary {
  /** Exact total rows in the collection (COUNT(*)), not just this page. */
  total: number;
  /** Rows actually returned in this response. */
  returned: number;
  /** True when `returned === total`; false means more rows exist elsewhere. */
  truncated: boolean;
}

/**
 * Normalise one counted total to a JSON safe integer.
 * Returns 0 for anything that is not a safe non-negative integer so a bad
 * aggregate can never masquerade as "zero records exist".
 */
export function toSummaryCount(value: unknown): number {
  const n = typeof value === "bigint" ? Number(value) : Number(value);
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

/**
 * Build the summary for one collection from rows fetched with `LIMIT
 * budget + 1`: the batch is the first `budget` rows, `total` is the exact
 * count supplied by the caller (from COUNT(*) when available, else the
 * fetched-row count when the fetch hit the over-fetch row), and `truncated`
 * is true exactly when the collection exceeds what was returned.
 */
export function summarizeBatch(
  rows: readonly unknown[],
  budget: number,
  exactTotal: number | undefined,
): { batch: unknown[]; summary: CollectionBatchSummary } {
  const overBudget = rows.length > budget;
  const batch = overBudget ? rows.slice(0, budget) : [...rows];
  const total =
    exactTotal !== undefined && exactTotal >= rows.length
      ? exactTotal
      : overBudget
        ? rows.length
        : rows.length;
  return {
    batch,
    summary: {
      total: toSummaryCount(total),
      returned: batch.length,
      truncated: toSummaryCount(total) > batch.length,
    },
  };
}

/** True when any collection summary reports rows beyond the response. */
export function anyTruncated(
  summaries: Readonly<Record<string, CollectionBatchSummary>>,
): boolean {
  return Object.values(summaries).some((s) => s.truncated);
}

// ─── Members cursor codec ─────────────────────────────────────────────────────

interface MembersCursorPayload {
  v: number;
  k: [string, string];
}

const UINT_RE = /^(0|[1-9][0-9]{0,9})$/;
const ADDRESS_RE = /^[GC][A-Z2-7]{55}$/;

/**
 * Encode the keyset position of the last member row of a page.
 * `(payout_order, member_address)` is unique per circle roster, so continuing
 * strictly after it never skips or duplicates a member.
 */
export function encodeMembersCursor(
  payoutOrder: number,
  memberAddress: string,
): string {
  const payload: MembersCursorPayload = {
    v: MEMBERS_CURSOR_VERSION,
    k: [String(payoutOrder), memberAddress],
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

/** Decoded members cursor: values of the last row's keyset. */
export interface DecodedMembersCursor {
  payoutOrder: number;
  memberAddress: string;
}

/**
 * Validate a `?cursor=` value for the members endpoint. Returns null when the
 * token is malformed, from another cursor version, or carries values that do
 * not match the keyset layout — the caller answers HTTP 400 so the client
 * restarts the scan without a cursor.
 */
export function decodeMembersCursor(
  raw: unknown,
): DecodedMembersCursor | null | { error: string } {
  if (raw === undefined) return null;
  if (typeof raw !== "string" || raw === "") {
    return { error: "cursor must be a single non-empty string value" };
  }
  if (raw.length > MAX_MEMBERS_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(raw)) {
    return { error: INVALID_MEMBERS_CURSOR_ERROR };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return { error: INVALID_MEMBERS_CURSOR_ERROR };
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: INVALID_MEMBERS_CURSOR_ERROR };
  }
  const p = payload as Partial<MembersCursorPayload>;
  if (
    p.v !== MEMBERS_CURSOR_VERSION ||
    !Array.isArray(p.k) ||
    p.k.length !== 2 ||
    typeof p.k[0] !== "string" ||
    !UINT_RE.test(p.k[0]) ||
    typeof p.k[1] !== "string" ||
    !ADDRESS_RE.test(p.k[1])
  ) {
    return { error: INVALID_MEMBERS_CURSOR_ERROR };
  }
  return { payoutOrder: Number(p.k[0]), memberAddress: p.k[1] };
}

/** Rejection copy shared by every malformed members cursor. */
export const INVALID_MEMBERS_CURSOR_ERROR =
  "cursor is invalid or was issued for a different query; restart the scan without a cursor";

// ─── Continuation links ──────────────────────────────────────────────────────

/**
 * Continuation targets advertised by bounded responses. Every link is a
 * relative path on this API; clients append their own paging parameters.
 */
export function continuationLinks(circleAddress: string): {
  members: string;
  history: string;
} {
  return {
    members: `/circles/${circleAddress}/members`,
    history: `/circles/${circleAddress}/history`,
  };
}

/**
 * Human-facing honesty check used by the app banner copy: given a batch
 * summary, produce a sentence that states how much of the collection is on
 * screen without ever implying the missing rows do not exist.
 */
export function describePartialCollection(
  kind: "members" | "rounds",
  summary: CollectionBatchSummary,
): string | null {
  if (!summary.truncated) return null;
  if (kind === "members") {
    return `Showing ${summary.returned} of ${summary.total} members; the remaining members exist and are available on the next members page.`;
  }
  return `Showing the first ${summary.returned} of ${summary.total} round records; the full round history exists and is available via the circle history endpoint.`;
}

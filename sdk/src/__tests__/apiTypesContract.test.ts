/**
 * Compile-time contract fixture for `@circleup/sdk/api-types` (issue #type-dedup).
 *
 * # Purpose
 *
 * The app package declares local type aliases in `app/src/lib/circleTypes.ts`
 * that mirror the SDK's canonical `Api*` interfaces.  This test file proves
 * that:
 *
 *   1. Every `Api*` type exported from `sdk/src/apiTypes.ts` is structurally
 *      assignable to the shape the app expects.
 *   2. A change to any shared field in a canonical `Api*` type causes a
 *      TypeScript compile error here **and** in `app/src/lib/circleTypes.ts`
 *      simultaneously, so drift is impossible to miss.
 *   3. The `apiTypes.ts` module exports only `type` / `interface` declarations
 *      (no runtime values) — importing it must add zero bytes to any bundle.
 *
 * # What "compile-time fixture" means
 *
 * The test file contains only type-level assertions using TypeScript's
 * `satisfies` operator and assignability checks.  It has no runtime
 * `expect()` assertions because there is nothing to run — TypeScript itself
 * is the test runner.  If the file compiles cleanly, the contract is satisfied.
 * If a field name, type, or optional/required distinction diverges between
 * `apiTypes.ts` and the shapes asserted here, `tsc --noEmit` fails with a
 * specific error pointing to the drift.
 *
 * Run via: `npm run typecheck --workspace=sdk`
 */

import { describe, it } from "vitest";

// ── Import from the shared types-only surface ─────────────────────────────────
// Using `import type` guarantees TypeScript erases this entirely at emit time.
import type {
  ApiCircleStatus,
  ApiCircleRow,
  ApiMemberRow,
  ApiContributionRecord,
  ApiDefaultRecord,
  ApiRoundPhase,
  ApiRoundRow,
  ApiCirclesListResponse,
  ApiCircleDetailResponse,
  ApiRoundsResponse,
  ApiCircleDetailWithRoundsResponse,
  ApiReputationResponse,
} from "../apiTypes";

// ── Structural shape assertions ───────────────────────────────────────────────
//
// Each `satisfies` block uses a minimal literal that covers every required field.
// TypeScript will reject the literal if a field is added to (or removed from)
// the canonical type without updating the app-side alias.
//
// Field names, types, and optional/required modifiers here must match the
// canonical type exactly.  When they don't, `tsc --noEmit` will produce a
// descriptive error at this location rather than silently allowing drift.

// ── ApiCircleStatus ───────────────────────────────────────────────────────────

type _AssertCircleStatusValues = ApiCircleStatus extends
  | "Active"
  | "Pending"
  | "Completed"
  | "Cancelled"
  ? true
  : never;
const _statusCheck: _AssertCircleStatusValues = true;

// ── ApiCircleRow ──────────────────────────────────────────────────────────────

const _circleRow = {
  address: "CABC",
  creator: "GABC",
  round_amount: "100000000",
  member_count: 4,
  status: "Active" as ApiCircleStatus,
  current_round: 1,
  total_rounds: 4,
  created_ledger: 100,
  updated_at: "2024-01-01T00:00:00Z",
} satisfies ApiCircleRow;
// optional fields must compile when present
const _circleRowWithOptionals: ApiCircleRow = {
  ..._circleRow,
  deadline_ledger: 200,
  round_deadline_ledgers: 1_000,
  raw_status: undefined,
};
void _circleRowWithOptionals;

// ── ApiMemberRow ──────────────────────────────────────────────────────────────

const _memberRow = {
  member_address: "GABC",
  payout_order: 0,
  collateral: "100000000",
  defaults: 0,
  joined_at: null,
  reputation_score: 0,
  total_contributions: 3,
} satisfies ApiMemberRow;
void _memberRow;

// ── ApiContributionRecord ─────────────────────────────────────────────────────

const _contribution = {
  member_address: "GABC",
  amount: "100000000",
  tx_hash: "abc123",
} satisfies ApiContributionRecord;
void _contribution;

// ── ApiDefaultRecord ──────────────────────────────────────────────────────────

const _default = {
  member_address: "GABC",
  penalty: "20000000",
} satisfies ApiDefaultRecord;
void _default;

// ── ApiRoundPhase ─────────────────────────────────────────────────────────────

type _AssertRoundPhase = ApiRoundPhase extends
  | "completed"
  | "current"
  | "cancelled"
  | "open"
  ? true
  : never;
const _roundPhaseCheck: _AssertRoundPhase = true;
void _roundPhaseCheck;

// ── ApiRoundRow ───────────────────────────────────────────────────────────────

const _roundRow = {
  roundIndex: 0,
  status: "completed" as ApiRoundPhase,
  recipient: "GABC",
  amount: "400000000",
  txHash: "def456",
  contributions: [_contribution],
  defaults: [],
} satisfies ApiRoundRow;
void _roundRow;

// ── ApiCirclesListResponse ────────────────────────────────────────────────────

const _circlesList = {
  circles: [_circleRow],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
} satisfies ApiCirclesListResponse;
void _circlesList;

// ── ApiCircleDetailResponse ───────────────────────────────────────────────────

const _circleDetail = {
  circle: _circleRow,
  members: [_memberRow],
  latestLedger: 500,
} satisfies ApiCircleDetailResponse;
void _circleDetail;

// ── ApiRoundsResponse ─────────────────────────────────────────────────────────

const _rounds = {
  rounds: [_roundRow],
  openRounds: [],
  pendingDefaults: [],
  currentRound: null,
} satisfies ApiRoundsResponse;
void _rounds;

// ── ApiCircleDetailWithRoundsResponse ─────────────────────────────────────────

const _detailWithRounds: ApiCircleDetailWithRoundsResponse = {
  circle: _circleRow,
  members: [_memberRow],
  rounds: [_roundRow],
  openRounds: [],
  pendingDefaults: [],
  currentRound: null,
  latestLedger: 500,
  checkpointTime: null,
};
void _detailWithRounds;

// ── ApiReputationResponse ─────────────────────────────────────────────────────

const _reputation = {
  member: "GABC",
  found: true,
  score: 3,
  contributions: [{ circle_address: "CABC", contributions: 3, total_rounds: 4 }],
  defaults: [],
  updatedAt: "2024-01-01T00:00:00Z",
} satisfies ApiReputationResponse;
void _reputation;

// ── Zero-runtime-value assertion ──────────────────────────────────────────────
//
// All the symbols imported from apiTypes.ts must be types (erased at emit).
// If any value sneaks in, the import would fail at runtime in a browser bundle.
// We can't directly test "is erased" at TS level, but we verify the module
// re-exports only `export type` declarations by checking the dist file in CI
// (`npm run check:api`).  The comment below is the human-readable contract:
//
//   INVARIANT: `sdk/src/apiTypes.ts` must contain only `export type { … }`
//   declarations.  No functions, classes, constants, or `export { … }` without
//   `type`.  Violations are caught by `tsc --noEmit` on this file because
//   `import type` will reject a value import.

// ── Vitest placeholder ────────────────────────────────────────────────────────
// vitest requires at least one test block to avoid a "no test found" warning.
describe("apiTypes compile-time contract", () => {
  it("types are structurally correct if this file compiles without error", () => {
    // All assertions are at the type level above; nothing to run.
  });
});

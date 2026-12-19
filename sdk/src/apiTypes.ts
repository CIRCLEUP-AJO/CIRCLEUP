// sdk/src/apiTypes.ts
//
// Canonical API payload types — the single authoritative definition of every
// indexer REST response shape consumed across the monorepo.
//
// # Package boundary contract
//
// This module is published as the `@circleup/sdk/api-types` sub-entry-point.
// It exports ONLY TypeScript `type` / `interface` declarations (no runtime
// values, no class instances, no imports from Node-only modules).  The
// constraint is enforced by a compile-time fixture in
// `src/__tests__/apiTypesContract.test.ts`.
//
// # Why this exists
//
// The app package does not take a runtime dependency on the full SDK bundle
// (Stellar SDK, Buffer polyfills, Node internals).  `@circleup/sdk/api-types`
// gives the app a types-only import that:
//   • is compile-time only — zero bytes in the Next.js bundle
//   • satisfies the `"types"` condition in the package export map
//   • eliminates local type aliases that drift silently when the SDK changes
//
// # Usage
//
//   import type { ApiCircleRow, ApiMemberRow } from "@circleup/sdk/api-types";
//
// NEVER use a bare `import` (without `import type`) from this path in browser
// code.  TypeScript will honour the types-only export map and emit nothing,
// but a plain import would still cause a module-not-found error at runtime if
// the dist file is ever accidentally bundled.

// Re-export every Api* shape from types.ts as a type-only export so that
// TypeScript erases them completely at emit time.  Values, classes, and
// runtime helpers from types.ts are intentionally NOT included here.

export type {
  ApiCircleStatus,
  ApiCircleRow,
  ApiMemberRow,
  ApiContributionRecord,
  ApiDefaultRecord,
  ApiRoundPhase,
  ApiRoundRow,
  ApiCirclesListResponse,
  ApiCircleDetailResponse,
  ApiMembersResponse,
  ApiRoundsResponse,
  ApiCircleDetailWithRoundsResponse,
  ApiReputationResponse,
  ApiMemberContributionRow,
  ApiMemberContributionsResponse,
  ApiMemberContributionsCursorResponse,
  ApiCircleActivityEvent,
  ApiCircleActivityCursorResponse,
  ApiHealthResponse,
  ApiAuditEventsResponse,
  ApiCircleHistoryResponse,
  // Pagination and query helpers that appear on API response envelopes
  IndexerPagination,
  GetCirclesParams,
  GetMemberContributionsParams,
  PaginateOptions,
} from "./types";

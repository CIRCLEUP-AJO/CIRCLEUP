# CircleUp — API Versioning and Compatibility Model

This document defines what constitutes a compatible versus breaking change, how
deprecations are announced, and how long deprecated behaviour remains supported.
It is the operational complement to [`DEPRECATION_POLICY.md`](./DEPRECATION_POLICY.md),
which covers the procedural side (headers, registry, notice periods, test
obligations). Read both when planning a change to the indexer REST API or the
SDK.

---

## Table of Contents

- [Current surface](#current-surface)
- [Deployment coupling](#deployment-coupling)
- [What counts as a breaking change](#what-counts-as-a-breaking-change)
- [What counts as an additive (compatible) change](#what-counts-as-an-additive-compatible-change)
- [Versioning mechanism](#versioning-mechanism)
- [Deprecation announcement mechanism](#deprecation-announcement-mechanism)
- [Compatibility windows](#compatibility-windows)
- [Examples](#examples)
  - [Additive field](#additive-field)
  - [Breaking field change with migration window](#breaking-field-change-with-migration-window)
  - [Ordering and status semantics](#ordering-and-status-semantics)
  - [Error behaviour change](#error-behaviour-change)
- [SDK compatibility tests](#sdk-compatibility-tests)
- [Release review gate](#release-review-gate)
- [Gaps recorded as separate actionable changes](#gaps-recorded-as-separate-actionable-changes)

---

## Current surface

The indexer exposes a single unversioned REST surface consumed by three
parties:

| Consumer | Coupling point |
|---|---|
| `app/` (Next.js) | `app/src/lib/indexerFetch.ts` — typed fetch wrappers |
| `sdk/` (`IndexerClient`) | `sdk/src/client.ts` + `sdk/src/indexerSchema.ts` |
| External tools | Documented routes in `indexer/src/api.ts` module header |

The current routes are listed with their query parameters and response fields in
the `PUBLIC SURFACE INVENTORY` block at the top of `indexer/src/api.ts`. That
block is the single source of truth for the versioned surface; update it
whenever a route, parameter, field, enum value, or numeric encoding changes.

The OpenAPI document at `docs/api/v1/openapi.json` is auto-generated from the
source and must be regenerated whenever the surface changes.

---

## Deployment coupling

The indexer and the app are deployed together from the same repository. The SDK
is published as `@circleup/sdk` and may be consumed by external tools running
against an older indexer. This means:

- **Additive indexer changes** ship first; SDK and app updates follow in any
  order because existing consumers tolerate unknown fields.
- **Breaking indexer changes** require the SDK and app to accept the new shape
  *before or in the same release* as the indexer change. The old shape is served
  in parallel until the support window expires.
- **SDK-only breaking changes** (renamed exported type, removed helper) follow
  the SDK semver policy in [`SDK_COMPATIBILITY.md`](./SDK_COMPATIBILITY.md) and
  do not require an indexer change.

The app is never released against an indexer that does not support the shape it
expects. CI enforces this by running the SDK fixture tests against the current
`indexerSchema.ts` before merging.

---

## What counts as a breaking change

A change is **breaking** if any existing consumer that worked before the change
stops working without a code update. Specifically:

### JSON field changes
- **Removing a field** that was previously always present.
- **Renaming a field** (equivalent to remove + add with a different name).
- **Making a non-nullable field nullable** — consumers that read the field
  without a null check will fail at runtime.
- **Making an optional field required** — a response without it was valid before.

### Numeric encoding changes
- **Converting an amount from a decimal string to a JSON number** — loses
  precision above 2^53 and breaks every caller that called `BigInt(value)`.
- **Converting a count or computed ledger from a JSON number to a string** —
  breaks every caller that used the number directly in arithmetic.
- **Changing which encoding a field uses** in any direction is breaking unless
  announced with the full deprecation procedure.

### Enum and status changes
- **Removing a value from a closed enum** (`status`, round `status`, audit
  `event_type`) — consumers that handled all previous values may fail on the
  new gaps.
- **Changing the meaning of an existing enum value** (e.g. `"Completed"` starts
  meaning something different) — this is breaking even if the string is the same.

### Ordering and pagination changes
- **Changing the default sort order** of a list endpoint — consumers that
  display items in the returned order will show a different sequence.
- **Changing which field is the tie-breaker** in a stable sort — cursor tokens
  derived from the old sort key become invalid.
- **Changing pagination semantics** — e.g. switching `page` to 0-based, or
  changing what `limit` means.
- **Removing the `nextCursor` field** from a cursor pagination envelope.

### Error behaviour changes
- **Changing an HTTP status code** for an existing error condition — consumers
  that branch on status codes will misclassify errors.
- **Removing or renaming a JSON field in a `4xx` error body** — the `error`,
  `detail`, and `address` fields in 404 responses are part of the contract.
- **Changing when a 404 is returned vs. an empty list** — consumers that
  distinguish "not found" from "no records" via status code will break.

---

## What counts as an additive (compatible) change

The following may ship in the indexer alone without a coordinated SDK or app
release:

- **Adding a new response field at any depth** — existing consumers ignore
  fields they do not read. The field must be `optional` in `indexerSchema.ts`
  until every supported indexer version returns it.
- **Adding a new query parameter** with a default that preserves existing
  behaviour when omitted.
- **Adding a new endpoint** at a new path.
- **Adding a new value to an open enum** — only applies to fields documented
  as open (e.g. `eventCounts` keys, `circlesByStatus` keys). The five circle
  statuses and four round phases are **closed** enums.
- **Making a nullable field non-null** — a consumer that handles null will
  silently accept a non-null value.
- **Tightening input validation** to reject values that were previously accepted
  but produced undefined behaviour — e.g. refusing `limit=0` more explicitly.
- **Adding a new key inside a `record`-typed map** (`eventCounts`,
  `circlesByStatus`) — these maps have data as keys, not contract.

When adding a field, update `indexerSchema.ts` and the matching fixture in
`indexerResponseFixtures.ts` in the same PR. The `listUnknownFields` test
fails on undocumented fields to ensure the schema stays a complete description
of what clients can rely on.

---

## Versioning mechanism

**Current routes are unversioned** (no `/v1/` prefix). They represent the
initial stable surface and will remain at their current paths indefinitely.

A `/v2/` prefix is reserved exclusively for non-additive changes: removing a
field, changing a field's type or encoding, changing an enum's closed set, or
changing pagination semantics. The `/v2/` route ships alongside the existing
unversioned route for the full support window (see
[Compatibility windows](#compatibility-windows)), then the unversioned route is
retired.

**Do not add a version prefix to an additive change.** A new optional field or
a new endpoint does not need a version bump — adding one creates unnecessary
fragmentation.

The `sdk/package.json` semver conveys SDK-level compatibility:

| Increment | When | Consumer action |
|---|---|---|
| Patch (`0.x.Y`) | Bug fix, additive export, internal refactor | Drop-in upgrade |
| Minor (`0.X.0`) | Breaking type change, removal after sunset | Review migration notes |
| Major (`1.0.0+`) | Full SemVer contract begins | Standard SemVer guarantees |

---

## Deprecation announcement mechanism

The project uses three announcement channels that work together:

### 1. Response headers (runtime signal)
Every response from a deprecated route or a response containing a deprecated
field carries:

```
Deprecation: version="1.4.0"
Sunset: 2027-01-01
Link: </circles/summary>; rel="successor-version"
```

These are set by `markDeprecated(res, { since, sunset, replacement })` in
`indexer/src/api.ts`. Callers that watch response headers can detect the window
without reading release notes.

### 2. Response body marker (programmatic signal)
The JSON body of a deprecated response includes a `deprecated` key:

```json
{
  "deprecated": {
    "since": "1.4.0",
    "sunset": "2027-01-01",
    "replacement": "/circles/summary"
  }
}
```

This field is `undefined` (omitted) on non-deprecated responses, so existing
clients that do not check for it are unaffected.

### 3. Machine-readable registry (`GET /indexer/deprecations`)
External consumers can poll this endpoint to discover all active deprecations
without hitting each route individually:

```json
{
  "deprecations": [
    {
      "route": "/circles/count",
      "method": "GET",
      "since": "1.4.0",
      "sunset": "2027-01-01",
      "replacement": "/circles/summary",
      "note": "Use the summary endpoint for a full status breakdown."
    }
  ]
}
```

The registry is kept in `indexer/src/apiDeprecation.ts` (`API_DEPRECATIONS`).
An empty array means nothing is currently deprecated.

### 4. CHANGELOG.md entry
Every deprecation and removal has a corresponding entry:

```markdown
### Deprecated
- **GET /circles/count** — use GET /circles/summary. Sunset: 2027-01-01.

### Removed
- **GET /circles/count** — deprecated in 1.4.0, removed as of 1.6.0.
  Migration: use GET /circles/summary.
```

---

## Compatibility windows

| Interface type | Minimum support window |
|---|---|
| REST route | 2 minor releases or 90 days, whichever is longer |
| REST response field | 2 minor releases or 90 days, whichever is longer |
| SDK exported symbol | 1 minor release |
| Cursor token format | Tokens issued before a format change remain valid; a changed format issues tokens with a new version prefix and rejects old tokens with HTTP 400 |

A deprecated interface is **never removed in the same release that marks it
deprecated**. The `sunset` date in the registry is the *earliest* date it may
be removed; it may remain longer if consumer migration is incomplete.

**Rate limiting alone does not make a route safe across version boundaries.**
Adding rate limits to a previously unprotected route is an observable change in
behaviour (clients that relied on un-rate-limited access will see 429). If the
existing contract implied unlimited access, treat the addition as a minor
breaking change and announce it in the CHANGELOG.

---

## Examples

### Additive field

**Scenario:** add `paused: boolean` to circle rows in `GET /circles`.

Steps:
1. Add the column to the `SELECT` in `api.ts`. Default to `false` when null.
2. Add `paused: bool({ optional: true })` to `CIRCLE_ROW` in `indexerSchema.ts`.
   It is `optional` because older indexer deployments that do not yet return it
   must still pass validation.
3. Add `paused: false` to `CIRCLE_LIST_ROW` in `indexerResponseFixtures.ts`.
4. Run `listUnknownFields("circlesList", CIRCLES_LIST_FIXTURE)` — it must return
   `[]` after the fixture update.
5. Update `CONTRIBUTING.md` Scope C checklist in the PR.
6. CHANGELOG entry under `### Added`.

No version bump required. No deprecation headers needed. No coordinated release.

---

### Breaking field change with migration window

**Scenario:** rename `round_amount` to `roundAmount` in `GET /circles` to align
with the camelCase convention used elsewhere.

Steps:
1. **Release N — deprecation:** serve both `round_amount` (deprecated) and
   `roundAmount` (new) in the same response. Add `markDeprecated` to the route.
   Add an entry to `API_DEPRECATIONS` with `since: "1.4.0"` and
   `sunset: "2027-01-01"`. Add `roundAmount: stroops({ optional: true })` to
   `CIRCLE_ROW` schema so the new field is documented.
2. Update the SDK types (`ApiCircleRow`) to accept both names for the window
   duration.
3. Update `indexerResponseFixtures.ts` to include both fields. The
   transition-window test asserts both forms pass `validateIndexerResponse`.
4. CHANGELOG entry: `### Deprecated — round_amount, sunset 2027-01-01, use roundAmount`.
5. **Release N+2 (after sunset):** remove `round_amount` from the `SELECT`.
   Remove the `optional` marker from `roundAmount`. Remove the `deprecated`
   schema marker. CHANGELOG entry: `### Removed — round_amount`.

---

### Ordering and status semantics

**Scenario:** `GET /circles` currently defaults to `ORDER BY created_ledger DESC`.
The team wants to switch the default to `ORDER BY updated_at DESC`.

This is **breaking** because consumers that display the first page without
specifying `?sort=` will see a different order. Steps:

1. Keep the current default for two minor releases: add `?sort=updated_at` as
   a supported parameter but do not change the default.
2. In release N+2, change the default. Announce in CHANGELOG under
   `### Changed`. This counts as a breaking change — bump the minor version.
3. If a `/v2/` prefix strategy has been adopted by that point, publish the new
   default under `/v2/circles` and keep `/circles` with the old default for the
   support window.

**Status semantics:** the `"Closed"` status value is indexer-only (not a
contract enum variant). If the contract ever introduces a `Closed` variant that
means something subtly different, that is a breaking change to the status
semantics — not just the enum set — and requires the same migration window even
though the string itself is unchanged.

---

### Error behaviour change

**Scenario:** `GET /members/:member/contributions?circle=<unknown>` currently
returns an empty list. The team wants to change it to return HTTP 404 so
callers get a clear signal that the circle filter is invalid.

This is **breaking** because consumers that check for an empty list to detect
an unknown circle will now see a 404 instead. Steps:

1. Announce the change one release early: add a warning field to the empty-list
   response body:
   ```json
   { "contributions": [], "unknownCircleFilter": true }
   ```
2. In the following release, return HTTP 404. Consumers that migrated away from
   the empty-list check will be unaffected.
3. CHANGELOG entry under `### Changed` with the old and new status codes.

---

## SDK compatibility tests

`sdk/src/__tests__/indexerContract.test.ts` and
`sdk/src/__tests__/sdkCompatibility.test.ts` together define the runtime
contract between the indexer and its consumers. They must pass on every PR that
touches `indexer/src/api.ts`, `sdk/src/indexerSchema.ts`, or
`sdk/src/types.ts`.

The key invariants they enforce:

| Invariant | Test location |
|---|---|
| Every fixture validates against its schema | `indexerContract.test.ts` |
| Every schema field is documented (no undocumented fields in fixtures) | `indexerContract.test.ts` — `listUnknownFields` |
| Additive fields do not cause failures | `sdkCompatibility.test.ts` — "additive fields" suite |
| Required field removal is detected | `sdkCompatibility.test.ts` — "required fields" suite |
| Nullable fields accept null | `sdkCompatibility.test.ts` — "nullable fields" suite |
| Breaking wire-type changes are detected | `sdkCompatibility.test.ts` + `numericWireFormat.test.ts` |
| Deprecation windows accept both old and new forms | `indexerContract.test.ts` — "transitional response forms" suite |
| Violation messages never contain response values | `sdkCompatibility.test.ts` — "violation messages" suite |

---

## Release review gate

Before tagging a release, the release reviewer checks:

1. `GET /indexer/deprecations` returns every active deprecation with a valid
   `sunset` date.
2. `INDEXER_RESPONSE_SCHEMAS` in `indexerSchema.ts` matches what the current
   indexer actually returns (run `npm test --workspace=sdk`).
3. Any entry in `API_DEPRECATIONS` whose `sunset` has passed is removed in
   this release, and the app + SDK have migrated away from the old form.
4. The `PUBLIC SURFACE INVENTORY` comment block in `api.ts` is up to date.
5. `CHANGELOG.md` has entries for every `### Deprecated`, `### Changed`, and
   `### Removed` item in this release.

---

## Gaps recorded as separate actionable changes

The following gaps were identified during the initial route audit but are
recorded here as separate actionable items rather than addressed in this
document, to keep this PR focused on the versioning policy itself:

| Gap | Description | Suggested action |
|---|---|---|
| `GET /circles/:address/reconciliation` response shape | The reconciliation report shape is documented in `circleReconciliation.ts` but has no entry in `INDEXER_RESPONSE_SCHEMAS`. | Add a schema entry and fixture so schema drift in the reconciliation report is caught automatically. |
| `GET /metrics` Prometheus format | The Prometheus text format output has no fixture or schema coverage. | Add a plain-text fixture and a parse test that verifies the metric names have not changed. |
| `round_deadline_ledgers` wire type pre-migration | Circles indexed before migration 001 have `round_deadline_ledgers = null`; the schema marks the field `nullable` but the fixture does not cover the null case for the detail endpoint. | Add a `CIRCLE_DETAIL_NO_DEADLINE_FIXTURE` with `round_deadline_ledgers: null` and validate it. |
| `deadline_ledger` integer overflow check | `deadline_ledger` is computed as `created_ledger + (round + 1) * round_deadline_ledgers`. At very high ledger counts this can exceed `Number.MAX_SAFE_INTEGER`. `toSafeInteger` will throw, but there is no test for the overflow path in the detail handler specifically. | Add a unit test for the overflow case in `api.compat.test.ts`. |
| Cursor token stability across indexer restarts | Cursor tokens are base64url-encoded JSON with a version prefix. There is no test that verifies tokens issued before a process restart are still valid after. | Add a round-trip test in `historyCursor.test.ts`. |

# Design — CircleUp Improvements

## Overview

Four independent work items are addressed here. They share no runtime dependencies on each other and can be implemented and reviewed in parallel.

---

## Work Item 1: Concurrent Migration Safety

### Current state

`indexer/src/db/migrate.ts` already contains:
- `acquireMigrationLock` — polls `pg_try_advisory_lock` with a timeout.
- `MIGRATION_LOCK_KEY = 7_236_419_301n` — stable project-scoped advisory lock key.
- `MIGRATION_LOCK_TIMEOUT_MS = 30_000`.
- Per-file `BEGIN` / `COMMIT` / `ROLLBACK` for transactional migrations.
- `-- migrate:no-transaction` marker support.
- Explicit `pg_advisory_unlock` in the `finally` block.

The implementation in `migrate.ts` is **already correct**. The integration tests in `migrate.test.ts` include the concurrent runner test (`concurrent runners: only one applies each migration`) and the rollback test, but they depend on a live Postgres instance and are guarded by `hasDb`. The unit-level advisory lock tests (mock client) are present.

### Gap

The existing tests are correct and comprehensive. The spec exists to confirm that the current implementation satisfies every acceptance criterion, to add any missing edge-case unit tests, and to ensure the documentation in `docs/INDEXER_RELIABILITY.md` or a migration-specific runbook entry describes the lock behavior.

### Design decisions

**Lock scope:** Session-scoped advisory lock (`pg_advisory_lock` / `pg_try_advisory_lock`), released in `finally` via explicit `pg_advisory_unlock`. Lock is acquired before base schema application so the entire migration run (identity guard + schema + files) is serialized.

**Atomicity:** Each transactional migration wraps its SQL and its `schema_migrations` INSERT in a single `BEGIN` / `COMMIT`. A failure calls `ROLLBACK`, leaving both absent. The tracking row is therefore never written without the SQL, and vice versa.

**Non-transactional path:** Files marked `-- migrate:no-transaction` run outside a transaction because PostgreSQL forbids certain DDL (`CREATE INDEX CONCURRENTLY`, `ALTER TYPE … ADD VALUE`) inside a transaction block. A failure on this path logs prominently and re-throws; the tracking row is not written, so the operator can fix and retry. This is documented in the function JSDoc.

**Idempotency inside the lock:** The per-file `SELECT … FROM schema_migrations WHERE filename = $1` check runs inside the locked connection so a concurrent runner that won the race and committed the row between the initial health check and this iteration is correctly skipped.

### Files to verify / update

| File | Action |
|------|--------|
| `indexer/src/db/migrate.ts` | Verify implementation matches all acceptance criteria; no changes expected |
| `indexer/src/db/migrate.test.ts` | Confirm all acceptance-criteria cases are covered; add any missing edge cases |
| `docs/INDEXER_RELIABILITY.md` or new `docs/MIGRATION_CONCURRENCY.md` | Add a section documenting lock behavior, timeout, and retry guidance |

---

## Work Item 2: Factory-to-Circle Integration Test Coverage

### Current state

`contracts/circle_factory/tests/factory_circle_integration_tests.rs` already exists with a comprehensive test suite (12 tests) covering:
- Configuration round-trip (`factory_circle_config_roundtrip`)
- Member order preservation (`factory_circle_member_order_preserved`)
- Admin equals factory (`factory_admin_is_factory_contract`)
- Registry correctness (`factory_registry_matches_child_address`)
- Authorized reputation caller (`factory_circle_is_authorized_reputation_caller_after_creation`)
- Creator placement (`creator_placement_explicit_not_implicit`)
- Two-circle ordering (`two_circles_registry_order_is_creation_order`)
- Duplicate member rejection (`duplicate_members_rejected_no_registry_entry`)
- Invalid amount rejection (`invalid_round_amount_rejected_no_registry_entry`)
- Deadline boundary rejection (`invalid_deadline_rejected_no_registry_entry`)
- Too-few-member rejection (`too_few_members_rejected_no_registry_entry`)
- Deadline boundary at min/max (`factory_circle_deadline_boundary_min/max`)
- Large member list (`factory_circle_large_member_list_order_preserved`)

### Gap

The implementation is **already complete**. The spec confirms the tests compile and pass under `cargo test`. No new test logic is required.

### Design decisions

**Native registration pattern:** The Soroban test environment runs contracts as native Rust rather than compiled WASM, so `env.deployer().deploy(wasm_hash)` is unavailable in pure unit tests. The harness uses `env.register(CircleContract, ())` and `env.as_contract(&factory_id, || { registry::push(…) })` to simulate the factory's post-deploy registry commit step, while keeping full configuration assertions intact. This matches the established pattern in `lifecycle_cross_contract_tests.rs`.

**Controlled dependencies:** The harness wires a real `ReputationContract` and a Stellar Asset Contract token double so that `circle.initialize` succeeds with valid dependency addresses rather than stubs that bypass initialization logic.

**Error-rejection pattern:** Invalid inputs are tested via `try_create_circle` (which returns a `Result`) rather than the panic-on-error `create_circle`, so the test can assert the specific `FactoryError` variant and confirm the registry remains empty.

### Files to verify / update

| File | Action |
|------|--------|
| `contracts/circle_factory/tests/factory_circle_integration_tests.rs` | Verify all tests compile and pass; no new tests needed |
| `contracts/circle_factory/tests/common/` | Inspect for any shared harness code needed by the tests |
| `docs/CONTRACT_FIXTURES.md` | Confirm the factory integration test harness is documented |

---

## Work Item 3: Shared API Types Between SDK and App

### Current state

`sdk/src/apiTypes.ts` exports all `Api*` shapes as `type`-only re-exports from `sdk/src/types.ts`. The `sdk/package.json` export map has a `./api-types` entry with `"types": "./dist/apiTypes.d.ts"` and no `"default"` condition, ensuring zero runtime import. The app's `package.json` already depends on `@circleup/sdk: ^0.1.0`.

`sdk/src/__tests__/apiTypesContract.test.ts` exists as a compile-time fixture that enforces the types-only constraint.

### Gap

Identify local type aliases in the app (primarily in `app/src/lib/circleDetailHelpers.ts` and related files) that duplicate `Api*` shapes from `sdk/src/types.ts`, replace them with `import type … from "@circleup/sdk/api-types"`, and retain any app-specific view models as explicit adapter types.

### Design decisions

**Types-only sub-entry-point:** The `./api-types` export condition has no `"default"` key, so a plain `import` (not `import type`) at the TypeScript level is legal — TypeScript erases it. At runtime in a bundler, the condition resolves to nothing, emitting no code. This is the correct architecture for shared types with no runtime dependency.

**No new entry point needed:** The `./api-types` sub-entry-point already exists and is published. The only work is on the app side: replace local aliases with canonical imports.

**Adapter types for view models:** App-specific shapes (e.g., fields added for display, fields parsed from string to `bigint`) remain in the app as explicit interfaces that accept the canonical SDK type. Example:
```ts
import type { ApiCircleRow } from "@circleup/sdk/api-types";
interface CircleViewModel {
  ...ApiCircleRow fields that are shared...
  displayAmount: string; // derived, not on API shape
}
function toViewModel(row: ApiCircleRow): CircleViewModel { … }
```
This is preferable to an unsafe cast (`row as CircleViewModel`).

**Compile-time verification:** After the replacement, running `tsc --noEmit` in the app directory must pass. Additionally, the existing `apiTypesContract.test.ts` fixture in the SDK confirms the entry point itself has no runtime values.

### Files to modify

| File | Action |
|------|--------|
| `app/src/lib/circleDetailHelpers.ts` | Replace local `Api*` aliases with `import type … from "@circleup/sdk/api-types"` |
| `app/src/lib/circleDetailState.ts` | Same — inspect for local row-shape duplicates |
| `app/src/lib/circleTypes.ts` | Same — this is the main shared-type file; audit for duplicated SDK types |
| Any other `app/src/lib/*.ts` or `app/src/app/**/*.tsx` with local `Api*` aliases | Replace |
| `sdk/src/__tests__/apiTypesContract.test.ts` | Verify or extend the compile-time fixture |
| `docs/SDK_COMPATIBILITY.md` | Document the `./api-types` sub-entry-point and its browser-safe guarantee |

---

## Work Item 4: AbortSignal Polling Cancellation in the SDK

### Current state

`sdk/src/__tests__/pollCancellation.test.ts` exists with 10 tests covering all acceptance criteria:
- Pre-aborted signal → `poll_cancelled` immediately, no `getTransaction` call.
- Signal during backoff sleep → `poll_cancelled`, single poll.
- Signal after terminal SUCCESS → success returned, signal ignored.
- No signal → timeout, not `poll_cancelled`.
- `poll_cancelled` shape: `txHash` populated, `errorMessage` explains local-only semantics.
- `waitForTransaction` signal propagation.

The `WriteOptions.signal` field is defined in `circleUpClient.ts` with JSDoc explaining the semantics. The `TxFailure` type must include `"poll_cancelled"` as a valid `TxErrorCode` value.

### Gap

Confirm the `buildAndSend` implementation in `circleUpClient.ts` / `client.ts` actually:
1. Checks `signal.aborted` before entering the polling loop.
2. Uses a signal-aware sleep helper that rejects/resolves early when the signal fires.
3. Checks `signal.aborted` after each `getTransaction` response before sleeping again.
4. Returns `TxFailure { errorCode: "poll_cancelled", txHash, errorMessage }` in all cancelled paths.

If the implementation does not yet exist (the tests are written but the production code is a stub), implement the signal-aware sleep and wire the signal through the polling loop.

### Signal-aware sleep design

```ts
function signalAwareSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}
```

The helper resolves (never rejects) on abort so that the polling loop can distinguish "sleep ended" from "sleep cancelled" by checking `signal.aborted` afterward. It never leaks the timer or the event listener.

### Polling loop check points

After each of these points, the loop checks `signal?.aborted`:
1. Before the first poll (pre-loop guard).
2. After `getTransaction` resolves with `NOT_FOUND` (before sleeping).
3. After the sleep resolves (before the next `getTransaction` call).

Checking after (not before) the RPC call avoids races where the signal fires during the network round-trip and is correctly handled on the next iteration, while still bounding the number of "extra" polls to at most 1.

### `poll_cancelled` result shape

```ts
txFailure({
  errorCode: "poll_cancelled",
  txHash,
  errorMessage:
    "Polling was cancelled by the caller's AbortSignal. " +
    "This stops local observation only — the transaction may still confirm on-chain. " +
    "Look up the hash to check its final status.",
})
```

The message must not contain "not submitted" or "reversed".

### Files to modify / verify

| File | Action |
|------|--------|
| `sdk/src/circleUpClient.ts` | Verify / implement signal-aware sleep, pre-loop guard, post-RPC guard, `poll_cancelled` result |
| `sdk/src/client.ts` | Verify `buildAndSend` / `waitForTransaction` thread `WriteOptions.signal` through |
| `sdk/src/types.ts` | Confirm `"poll_cancelled"` is in `TxErrorCode` union |
| `sdk/src/__tests__/pollCancellation.test.ts` | Confirm tests pass against the production implementation |
| `sdk/README.md` or `docs/SDK_COMPATIBILITY.md` | Document cancellation semantics |

# Requirements — CircleUp Improvements

## Requirement 1: Concurrent Migration Safety

**User story:** As an operator deploying multiple indexer instances simultaneously (rolling deploy, crash-restart), I want migration execution to be serialized so the same migration is never applied twice, and a failure leaves the database in a known rollback-able state, not a falsely-clean state.

### Acceptance criteria

1. GIVEN two indexer processes start at the same time, WHEN both call `runMigrations`, THEN exactly one process applies each migration file and the other waits; `schema_migrations` contains each filename exactly once after both complete.
2. GIVEN a transactional migration's SQL fails mid-execution, WHEN the error is caught, THEN the migration SQL and its `schema_migrations` tracking row are both rolled back atomically; the file remains in the pending list on the next run.
3. GIVEN a process holds the advisory lock and another process cannot acquire it within `MIGRATION_LOCK_TIMEOUT_MS`, WHEN the timeout expires, THEN the waiting process exits with a clear error naming the timeout duration and advising the operator to wait or investigate a crashed holder.
4. GIVEN a non-transactional migration (marked `-- migrate:no-transaction`) fails, WHEN the error is thrown, THEN no tracking row is written and the error message names the file and warns about partial execution.
5. GIVEN the advisory lock is acquired, WHEN `runMigrations` finishes (success or failure), THEN the lock is explicitly released in the `finally` block and the pool client is returned.
6. GIVEN two concurrent runners both see a migration as pending at their initial health check, WHEN they compete inside the lock, THEN the second runner finds the row already in `schema_migrations` and skips the file without error.

---

## Requirement 2: Factory-to-Circle Integration Test Coverage

**User story:** As a contract developer, I want a factory integration test that creates a circle through the public factory entry point and verifies the resulting instance's exact configuration, so that argument-ordering mismatches between the factory and circle `initialize` are caught by tests rather than discovered on-chain.

### Acceptance criteria

1. GIVEN a valid set of members, amount, token, reputation contract, and deadline passed to `create_circle`, WHEN the circle is registered in the factory, THEN every read-only getter on the child (`get_config`, `get_status`, `get_admin`) returns values matching the exact inputs.
2. GIVEN a 4-member list supplied in a specific order, WHEN the circle is created, THEN `cfg.members` stores them in the identical rotation order with no reordering, deduplication, or implicit creator insertion.
3. GIVEN the factory contract address is used as the circle admin argument during initialization, WHEN `get_admin()` is called on the child, THEN it returns the factory address, not the creator wallet.
4. GIVEN `create_circle` completes successfully, WHEN `get_circles()` and `get_circle_count()` are called on the factory, THEN they reflect the new instance with the correct address and a count of 1.
5. GIVEN a member list containing a duplicate address, WHEN `create_circle` is called, THEN it returns `FactoryError::DuplicateMembers` and `get_circle_count()` remains 0 with no partial registry entry.
6. GIVEN a zero or negative `round_amount`, WHEN `create_circle` is called, THEN it returns `FactoryError::InvalidRoundAmount` and leaves the registry empty.
7. GIVEN a `round_deadline_ledgers` below `MIN_ROUND_DEADLINE_LEDGERS` or above `MAX_ROUND_DEADLINE_LEDGERS`, WHEN `create_circle` is called, THEN it returns the corresponding boundary error and leaves the registry empty.
8. GIVEN two circles are created in sequence, WHEN `get_circles()` is called, THEN the first circle is at index 0 and the second at index 1 (append-only ordering).

---

## Requirement 3: Shared API Types Between SDK and App

**User story:** As a frontend developer, I want to import API payload types from the canonical SDK definition rather than maintaining local copies in the app, so that a type change in the indexer surfaces as a compiler error in both the SDK and the app simultaneously.

### Acceptance criteria

1. GIVEN the SDK's `@circleup/sdk/api-types` sub-entry-point exports all `Api*` shapes, WHEN the app imports `import type { ApiCircleRow } from "@circleup/sdk/api-types"`, THEN the import resolves at compile time and emits zero runtime bytes.
2. GIVEN the `api-types` entry point exports only `type`/`interface` declarations, WHEN the app bundle is built with Next.js, THEN no server-only or Node-runtime code from the SDK is included in the browser bundle.
3. GIVEN a local type alias in the app duplicates an `Api*` shape from `sdk/src/types.ts`, WHEN the duplicate is removed and replaced with an SDK import, THEN the app still compiles cleanly (`tsc --noEmit` passes).
4. GIVEN an app-specific view model differs from the raw API shape (e.g. parsed fields, display-only fields), WHEN the duplicate is removed, THEN the view model is kept as an explicit adapter type that takes the canonical SDK type as input, not an unsafe cast.
5. GIVEN the SDK's `ApiCircleRow` gains a new required field, WHEN the monorepo is built, THEN the app's TypeScript compilation fails with a type error at the usage site, not silently at runtime.

---

## Requirement 4: AbortSignal Polling Cancellation in the SDK

**User story:** As an SDK consumer (a Next.js page or server action), I want to cancel in-progress transaction confirmation polling when my view unmounts or my request is abandoned, so that background timers and RPC calls stop without implying the already-broadcast transaction was reversed.

### Acceptance criteria

1. GIVEN an `AbortSignal` is passed via `WriteOptions.signal` and is already aborted before polling begins, WHEN `buildAndSend` enters the polling loop, THEN it returns a `TxFailure` with `errorCode: "poll_cancelled"` immediately without calling `getTransaction`.
2. GIVEN the signal fires during the backoff sleep between polls, WHEN the sleep resolves, THEN the loop exits and returns `TxFailure` with `errorCode: "poll_cancelled"` without scheduling another poll.
3. GIVEN the signal fires while a `getTransaction` RPC call is in-flight, WHEN the current poll resolves (the signal is checked after each RPC response), THEN the loop exits with `poll_cancelled` and does not schedule a subsequent poll.
4. GIVEN the signal fires after a terminal `SUCCESS` result has already been received, WHEN the loop is exiting with a `TxSuccess`, THEN the success result is returned; the late-arriving signal is ignored.
5. GIVEN no `signal` is supplied, WHEN the timeout expires, THEN the result is `TxFailure` with `errorCode: "timeout"`, not `"poll_cancelled"`.
6. GIVEN a `poll_cancelled` failure is returned, THEN `result.txHash` is populated with the submitted transaction hash so callers can look it up independently.
7. GIVEN a `poll_cancelled` failure is returned, THEN `result.errorMessage` explains that cancellation stops local observation only and does not cancel the network transaction, and does not contain the phrases "not submitted" or "reversed".
8. GIVEN `waitForTransaction` is called with a signal, WHEN the signal fires, THEN it propagates the same `poll_cancelled` semantics as `buildAndSend`.
9. GIVEN the signal-aware delay helper is used, WHEN the signal fires mid-sleep, THEN the sleep timer is cleared without leaking.

# Tasks — CircleUp Improvements

## Task 1: Verify and complete concurrent migration safety

- [ ] 1.1 Read `indexer/src/db/migrate.ts` and confirm `acquireMigrationLock`, `runMigrations`, and the `finally` block match every acceptance criterion in Requirement 1.
- [ ] 1.2 Read `indexer/src/db/migrate.test.ts` and confirm all six acceptance-criteria cases (concurrent runners, transactional rollback, timeout error message, non-transactional failure, lock release, idempotency inside lock) have test coverage. Add any missing unit tests.
- [ ] 1.3 Confirm `MIGRATION_LOCK_TIMEOUT_MS` and `MIGRATION_LOCK_KEY` are exported and tested for type and value stability.
- [ ] 1.4 Add or update a documentation section in `docs/INDEXER_RELIABILITY.md` (or create `docs/MIGRATION_CONCURRENCY.md`) covering: lock key derivation, timeout value, behavior when another process holds the lock, behavior when the holder crashes, and retry instructions for operators.

## Task 2: Verify factory-to-circle integration tests compile and pass

- [ ] 2.1 Read `contracts/circle_factory/tests/factory_circle_integration_tests.rs` and confirm the `FactoryIntegrationHarness` correctly simulates the factory's registry-commit step via `env.as_contract`.
- [ ] 2.2 Confirm all eight acceptance criteria (config round-trip, member order, admin, registry, duplicate rejection, invalid amount, invalid deadline, two-circle ordering) are covered by named tests.
- [ ] 2.3 Confirm that rejection tests assert both the specific `FactoryError` variant and that `get_circle_count()` returns 0 and `get_circles()` is empty.
- [ ] 2.4 Run `cargo test -p circle_factory` (or document the command) and confirm all tests in `factory_circle_integration_tests.rs` pass.

## Task 3: Replace local app API type duplicates with SDK canonical types

- [ ] 3.1 Audit `app/src/lib/circleTypes.ts`, `app/src/lib/circleDetailHelpers.ts`, `app/src/lib/circleDetailState.ts`, and any `app/src/app/**/*.tsx` files for local `type` or `interface` declarations that duplicate `Api*` shapes from `sdk/src/types.ts`.
- [ ] 3.2 For each identified duplicate, replace the local declaration with `import type { … } from "@circleup/sdk/api-types"`.
- [ ] 3.3 For any app-specific view model that extends or transforms an `Api*` shape, convert it to an explicit adapter interface that takes the canonical SDK type as input (not an `as` cast).
- [ ] 3.4 Run `tsc --noEmit` in `app/` and resolve any type errors introduced by the replacement.
- [ ] 3.5 Verify the `sdk/src/__tests__/apiTypesContract.test.ts` fixture still passes, confirming the `./api-types` entry point exports only types with no runtime values.
- [ ] 3.6 Add a note to `docs/SDK_COMPATIBILITY.md` documenting the `@circleup/sdk/api-types` sub-entry-point: its purpose, its browser-safe guarantee, and the rule that app-specific view models must be explicit adapters.

## Task 4: Implement and verify AbortSignal polling cancellation

- [ ] 4.1 Confirm `"poll_cancelled"` exists in the `TxErrorCode` union in `sdk/src/types.ts`.
- [ ] 4.2 Confirm or implement a `signalAwareSleep(ms, signal?)` helper in `sdk/src/circleUpClient.ts` that clears its timer and event listener when the signal fires, never leaks, and resolves (not rejects) on abort.
- [ ] 4.3 Confirm or implement the pre-loop `signal?.aborted` guard in the polling loop so a pre-aborted signal returns `poll_cancelled` before the first `getTransaction` call.
- [ ] 4.4 Confirm or implement the post-RPC `signal?.aborted` check after each `NOT_FOUND` response so the loop exits cleanly when the signal fires mid-flight.
- [ ] 4.5 Confirm the `poll_cancelled` `TxFailure` result carries `txHash` and an `errorMessage` matching the required text (mentions "local observation", "Look up the hash", does not say "not submitted" or "reversed").
- [ ] 4.6 Confirm `WriteOptions.signal` is threaded from `buildAndSend` down to `waitForTransaction` and into the polling loop.
- [ ] 4.7 Run `vitest --run sdk/src/__tests__/pollCancellation.test.ts` and confirm all 10 tests pass.
- [ ] 4.8 Add a documentation entry to `sdk/README.md` or `docs/SDK_COMPATIBILITY.md` explaining cancellation semantics: signal scope (post-submission polling only), `poll_cancelled` vs `timeout`, and the advice to look up `txHash` after cancellation.

# Soroban RPC Response Fixtures & Parsing Contracts

This directory contains versioned, sanitized response fixtures representing Soroban RPC payloads observed across supported Stellar network protocols (Protocol 21 and Protocol 22+).

> **Ownership & cross-package rules:** See the central [test-data and fixture ownership guide](../../../docs/fixture-ownership.md) for repository-wide rules on fixture ownership, generation, determinism, and redaction. This README covers the SDK-specific details for the versioned RPC fixtures.

## Ownership

- **Owner:** SDK maintainers (see `CODEOWNERS` for the current reviewer group).
- **Canonical source:** `versionedRpcFixtures.ts` in this directory is the single source of truth for versioned Soroban RPC response shapes. Do not duplicate these payloads inline in tests; import them from here.
- **Consumers:** SDK tests, the Indexer, and frontend applications rely on these fixtures. Changes that alter existing fields are breaking changes and require review from the owning maintainers.
- **Schema contract:** The RPC method inventory below is the contract these fixtures validate. Update it in the same change as any fixture that adds or removes a required field.

## RPC Method Inventory

The following RPC methods and field contracts are relied upon by the SDK, Indexer, and frontend applications:

| Method | Component | Key Fields Inspected | Handling / Tolerances |
|---|---|---|---|
| `getEvents` | Indexer, SDK | `events`, `latestLedger`, `events[].id`, `events[].ledger`, `events[].contractId`, `events[].topic`, `events[].value`, `events[].pagingToken` | Required: `events`, `latestLedger`, core event attributes.<br>Optional: `pagingToken`, `inSuccessfulContractCall`, `txHash`.<br>Additive: Unrecognized fields ignored. |
| `simulateTransaction` | SDK | `latestLedger`, `minResourceFee`, `cost` (`cpuInsns`, `memBytes`), `results`, `result`, `transactionData`, `events`, `error`, `restorePreamble` | Required: `latestLedger` and either `minResourceFee` (success) or `error` (rejection).<br>Optional: `cost`, `results`, `restorePreamble`. |
| `sendTransaction` | SDK | `status` (`PENDING`, `DUPLICATE`, `TRY_AGAIN_LATER`, `ERROR`), `hash`, `latestLedger`, `latestLedgerCloseTime`, `errorResult` | Required: `status`, `hash`.<br>Optional: `errorResult`, `diagnosticEvents`. |
| `getTransaction` | SDK | `status` (`SUCCESS`, `NOT_FOUND`, `FAILED`), `latestLedger`, `ledger`, `resultXdr`, `resultMetaXdr`, `diagnosticEventsXdr` | Required: `status`, `latestLedger`. `ledger` required on `SUCCESS`.<br>Optional: `resultXdr`, `diagnosticEventsXdr` (absent on `NOT_FOUND`). |
| `getLatestLedger` | Indexer, SDK | `sequence`, `id`, `protocolVersion`, `ledgerCloseTime` | Required: `sequence`, `id`.<br>Optional: `protocolVersion`, `ledgerCloseTime`. |

## Sanitization Guarantees

Every fixture in `versionedRpcFixtures.ts` conforms to strict sanitization rules:
1. **Zero Secrets**: No private keys, seed phrases, or sensitive hashes.
2. **Deterministic StrKeys**: Public addresses use deterministic test strkeys derived from constant byte sequences (e.g. `CAAA...` and `GAAA...`).
3. **Fixed Transaction Identifiers**: Transaction hashes use constant hex patterns (`0000...0001`).

### Redaction Rules

- All fixtures MUST use synthetic addresses and identifiers. Never commit real account IDs, contract IDs, transaction hashes, or ledger data captured from Mainnet.
- When capturing a payload from Testnet/Futurenet, replace every address, hash, account key, memo, and free-form string with deterministic test constants before committing.
- No credential material of any kind (private keys, seed phrases, API tokens, RPC auth headers) may appear in fixtures or in test code that loads them.
- Reviewers must confirm that any new or modified fixture contains only synthetic data before approving.

### Determinism Rules

- Fixtures must be byte-for-byte reproducible: no timestamps derived from the current clock, no random values, and no ordering that depends on map iteration.
- Ledger sequences, close times, and paging tokens must be fixed constants so snapshot and equality assertions remain stable across runs.
- Regenerating a fixture without an intentional schema change should produce no diff. If it does, treat the diff as a bug in the generator or capture process.

## Version Association

- **Protocol 21 (`V21_RPC_FIXTURES`)**:
  - Baseline Soroban RPC release on Mainnet and Testnet.
  - Standard simulation structure with single and multi-result return values.
- **Protocol 22+ (`V22_RPC_FIXTURES`)**:
  - Enhanced diagnostic payloads, `diagnosticEventsXdr`, `unrestoredPagingToken`, and extended transaction metadata.

## Fixture Update Procedure

When upgrading to a new Stellar Core or Soroban RPC version:
1. Inspect new or modified response fields in the official Stellar Soroban RPC specification.
2. Capture a sanitized response payload from the Testnet/Futurenet RPC endpoint.
3. Replace all addresses, hashes, and account keys with deterministic test constants (see Redaction Rules above).
4. Add the fixture entry under the corresponding protocol version in `versionedRpcFixtures.ts`.
5. Run the schema test suite:
   ```bash
   npm test --workspace=sdk -- src/__tests__/versionedRpcFixtures.test.ts
   ```
6. Ensure new optional fields pass without breaking existing consumers (safe additive changes).

### Regeneration vs. Intentional Updates

- **Regeneration** (no schema change): re-running the capture/sanitization process must yield an identical fixture. Any diff indicates non-deterministic data (clock-derived values, random IDs) and must be fixed before merge.
- **Intentional updates** (schema change): update the fixture, the RPC method inventory table above, and any affected consumer tests in the same change. Call out the schema delta in the pull request description.

### Reviewer Checklist

- [ ] New or changed fixtures use only synthetic addresses, hashes, and identifiers.
- [ ] No secrets, tokens, or production-derived data are present.
- [ ] Fixtures are deterministic (no clock- or random-derived values).
- [ ] The RPC method inventory reflects any added or removed fields.
- [ ] `src/__tests__/versionedRpcFixtures.test.ts` passes and no unrelated fixture diffs appear.
- [ ] Cross-package rules in [docs/fixture-ownership.md](../../../docs/fixture-ownership.md) were followed.

# Contract Upgrade Compatibility

This policy applies to upgrades of the factory, circle, and reputation
contracts. Soroban code upgrades replace executable WASM; they do not rewrite
existing contract storage. Existing instances keep their stored keys and
serialized values and execute them using the new code.

## Compatibility snapshot

The machine-checked inventory is
[`sdk/src/__tests__/contractStorageCompatibility.test.ts`](../sdk/src/__tests__/contractStorageCompatibility.test.ts).
It pins ordered storage-key variants, persisted struct fields and types,
circle status variants, and all declared numeric error discriminants. SDK wire
fixtures additionally pin public method arguments and return shapes; see
[`CONTRACT_FIXTURES.md`](./CONTRACT_FIXTURES.md).

Historical storage-layout fixtures run against candidate contract code, and
the per-key scope/initialization/upgrade-path inventory, are in
[`STORAGE_COMPATIBILITY.md`](./STORAGE_COMPATIBILITY.md) (#867).

Persisted state currently includes:

| Contract | Keys and values | Compatibility concern |
|---|---|---|
| Circle | `Config: CircleConfig`, `Status: CircleStatus`, `CurrentRound: RoundState`, `RoundsCompleted: u32`, `UsdcToken: Address`, `Admin: Address`, `Paused: bool`, `Closed: bool`; persistent member collateral, contribution, default-count, and per-round default records | Key names/arguments and the serialized fields/types must remain readable by upgraded code. |
| Factory | Admin, circle WASM hash, reputation and token addresses, circle address vector/count, initialization flag | Circle ordering and count invariant must survive upgrades; do not reset or reorder the registry. |
| Reputation | Per-member score, admin, authorized caller vector, revoked caller vector, initialization flag | Scores and revocations are durable history; revocation must not be cleared by an upgrade. |

Error values are API state too. `InitError` codes `1–14`, `PauseError` codes
`1–4`, `CloseError` codes `1–4`, `ContractError` codes `1–14`, and
`ReputationError` codes `1–8` are in use and must not be renumbered or reused. New values are append-only within their error enum.
Factory validation uses the separate `FactoryError` range `100–111`.

## New deployments and deployed instances

The same change can be safe for one and unsafe for the other, so every storage
change is classified twice (#1037).

| | New deployment | Already deployed instance |
|---|---|---|
| Starting state | Empty; `initialize` writes the new layout | Entries written by older code |
| Layout constraints | None from old state, but the SDK, indexer and scripts must still read both layouts | Every stored key and value must keep its meaning under the new code |
| Today | How all three contracts ship changes | Keeps its original WASM. No contract calls `update_current_contract_wasm`, so new code never runs over old state |
| If an upgrade entrypoint is added | Unchanged | The rules below become a hard gate for every instance that can be upgraded |

"New deployments only" is a valid compatibility plan. It must be written down,
and it must say how clients tell the layouts apart and what happens to state
left behind (for example, reputation scores).

## Stability classes

The per-key inventory is in
[`STORAGE_COMPATIBILITY.md`](./STORAGE_COMPATIBILITY.md#storage-inventory).

| Class | Applies to | Allowed without a migration | Needs a migration plan |
|---|---|---|---|
| **Append-only** | `DataKey` variants in all contracts; error enums | Add a variant whose absence has a safe, documented default | Remove, rename or change the arguments of a variant; reuse an error code |
| **Append-only data** | Factory `Circles` (creation order, length equals `CircleCount`); reputation `RevokedCallers` and `Score` | Append entries; increase scores | Reorder, truncate or reset; clear a revocation |
| **Versioned** | Stored structs: `CircleConfig`, `RoundState` | Add an `Option<T>` field, with a fixture proving old values decode | Add a required field; remove, rename or retype a field |
| **Unsafe to reinterpret** | `CircleStatus`; amounts (`Collateral`, `round_amount`: `i128` stroops); ledgers (`deadline_ledger`: absolute `u64`); round indices (zero-based `u32`); `Contributed` / `Defaulted` / `Defaults` | Nothing | Any change of unit, base, type or meaning, even if the type still decodes; adding a `CircleStatus` variant that older code or clients would read |
| **Transient** | `Initializing` | Change freely if it is never present at rest | Persisting it after `initialize` |

A change of meaning is the most dangerous kind because nothing fails. Storing
`deadline_ledger` as a relative offset, for example, still decodes as `u64`.

### How the encoding behaves

This is the behaviour of `soroban-sdk` 29.0.1, the version pinned in the
manifests. Re-check it when the SDK is upgraded.

- **Structs** are maps keyed by field name. Declaration order is not encoded.
- **Enums with `#[contracttype]` and no numeric values** (`DataKey`,
  `CircleStatus`) are encoded by variant name, so renaming breaks old entries.
  Reordering does not change the bytes, but it still needs review because the
  snapshot test pins the order.
- **A struct field missing from a stored value** is read as void. `Option<T>`
  decodes to `None`; any other type fails to decode.
- **A stored field unknown to the reading code** is ignored. Older code that
  then rewrites the struct drops it, so a rollback can lose data silently.

## Supported migration strategies

| Strategy | Use when | Requirements |
|---|---|---|
| **1. Additive key** (preferred) | New data can live under a new `DataKey` | Safe default when absent; fixture for the old layout |
| **2. Optional field** | The data belongs in an existing struct | `Option<T>`; explicit handling of `None`; old-layout fixture; rollback note on dropped fields |
| **3. Versioned key** | An existing shape must change | New key (for example `ConfigV2`); read new, then fall back to old; never write the old type under the new key or the reverse |
| **4. Migration entrypoint** | Old entries must be rewritten | Admin-only, bounded, idempotent, version marker written in the same invocation; tested on serialized old state |
| **5. New deployment** | State cannot be enumerated or safely transformed | Old instances keep running; clients support both; plan for state left behind |

Persistent keys cannot be listed on-chain. A migration that touches
`Collateral`, `Contributed`, `Defaults`, `Defaulted` or `Score` must derive the
keys from `Config.members` or an off-chain event archive.

## Storage compatibility review

Complete this record in the PR for any change to a `DataKey`, a stored type, a
storage scope, or a `get` / `set` / `has` / `remove` / `extend_ttl` call. It is
required again at release sign-off
([`RELEASE_SMOKE_TEST_MATRIX.md`](./RELEASE_SMOKE_TEST_MATRIX.md#sign-off-criteria)).

```text
Storage compatibility review
Contract and keys/types changed:
Stability class of each:
Effect on new deployments:
Effect on deployed instances:       safe | needs migration | new deployments only
Migration strategy (1-5):
Version marker, or why none is needed:
Rollback: can the previous WASM read state written by the new code?
          What data would it drop or misread?
Old-layout fixture ids:
SDK / indexer / script readers updated:
```

Decide in this order. Stop at the first match:

1. Does an existing key or value change name, type, scope, unit or meaning?
   **Incompatible**: strategy 3, 4 or 5.
2. Is a required field added to a stored struct? **Incompatible**: use
   strategy 1 or 2 instead, or 3, 4 or 5.
3. Is a new key or `Option<T>` field added, and is its absence safe in every
   entry point that reads it? **Compatible** once an old-layout fixture proves it.
4. Not sure? Treat it as **incompatible**.

An incompatible change without a completed migration or new-deployment plan
must not be merged or released.

### Worked example: compatible

*Add `DataKey::PausedAtLedger: u32` to the circle contract, written by `pause`.*

- Rules 1 and 2 do not match. Rule 3 does: a circle paused by older code has no
  entry, and views report "unknown".
- New deployments: no effect. Deployed instances: safe.
- Strategy 1. Rollback: older code never reads the key, so it stays unused.
- Fixture: `circle.L3.active-paused` still resumes, plus a new case for the
  absent key.
- **Not** compatible if `resume` requires the key: paused circles could then
  never resume.

### Worked example: incompatible

*Add a required `grace_ledgers: u32` field to `CircleConfig`.*

- It compiles, and tests that call `initialize` first all pass.
- Rule 2 matches. A stored `CircleConfig` has no `grace_ledgers`, so every
  entry point that loads `Config` fails on a deployed circle. Its funds would
  be stuck, because `close` loads `Config` too.
- New deployments: safe. Deployed instances: needs migration.
- Options: a separate `GraceLedgers` key that defaults to `0` (strategy 1),
  `Option<u32>` (strategy 2), or new deployments only (strategy 5).
- Defaulting the value to `0` changes nothing for existing members. Any other
  default would change terms they already agreed to.

These examples are reviewed on paper. They change no contract code or deployed
state.

## Required review for a change

Before merging a contract change, reviewers must:

1. Complete the [storage compatibility review](#storage-compatibility-review)
   when the change touches stored state.
2. Run the SDK contract fixture suite and the Soroban contract tests against
   the checked-in compatibility snapshot.
3. Compare any changed key name/argument, enum variant, persisted field/type,
   error code, public method signature, or return type against deployed state
   and clients.
4. Update the snapshot and this inventory in the same change. A snapshot update
   records an intentional decision; it does not by itself make a change safe.
5. Describe the migration or deployment limitation in the PR and release
   notes. Removed keys, reordered variants, changed field types, and reused or
   renumbered error codes require explicit approval and a tested migration plan.

Never remove a key or variant, reorder an existing variant, change a stored
value's type/field shape, or reuse an error number as incidental cleanup.
Prefer adding new keys and variants while retaining old representations until
all deployed state and supported clients have moved forward.

## Migration and rollback constraints

An in-place migration is possible only when an upgraded contract can still
read the old representation and can atomically write the new representation.
Use an explicit version marker or a bounded, idempotent migration entrypoint;
test it with serialized pre-upgrade values, not only fresh contract instances.
If the old value cannot be decoded by the new code, or if the full state cannot
be enumerated and transformed safely, deploy a replacement contract and
provide an explicit state/event migration path. Do not assume that a WASM code
rollback restores data written in the new format.

Rollback is straightforward only while the upgraded code has not committed
state that the previous WASM cannot decode or safely ignore. Before upgrading,
record the old WASM hash and take a verified off-chain state/event archive.
After any migration write, test both the new code and the documented recovery
path against a copy of the migrated state. If old WASM is incompatible with the
new representation, recovery must be a forward fix or a separately tested
reverse migration, not a blind code rollback.

## Deployment gate

Use the staged upgrade and health checks in
[`DEPLOYMENT_LIFECYCLE.md`](./DEPLOYMENT_LIFECYCLE.md). Do not upgrade a
deployed instance until the new WASM hash, compatibility test results,
migration/rollback decision, backup/archive verification, and operator approval
are recorded. This policy does not imply that currently deployed contracts are
upgradeable; the instance's admin and network deployment setup must support
the Soroban upgrade operation.
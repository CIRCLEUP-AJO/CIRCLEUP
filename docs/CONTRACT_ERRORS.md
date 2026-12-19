# Contract Error Codes

Soroban contract errors are numeric and stable only in context: consumers must
use the target contract and method along with the discriminant. Several
entrypoints intentionally use separate error enums whose numbers overlap.
Never branch on a numeric code without that context, and never renumber or
reuse an existing discriminant.

The SDK exposes decoded simulation failures as `TxFailure.contractError` with
`contract`, `method`, `code`, `category`, and a stable `message`. The original
simulation detail remains in `TxFailure.errorMessage`; unknown numeric codes
have category `unknown` and retain the generic `Contract error code N` text.
The structured field is additive; `errorCode` remains `simulation_failed` for
backward compatibility.

## Supported typed categories

| Contract and method | Codes | Categories |
|---|---:|---|
| Circle `initialize` | 1–14 (`InitError`) | Initialization and deterministic configuration validation |
| Factory `create_circle` | 100–107 (`FactoryError`) | Member count/uniqueness, amount/overflow, deadline bounds |
| Factory `initialize` | 108–109 (`FactoryError`) | Already initialized / initialization in progress |
| Factory `get_circles_paginated` | 110–111 (`FactoryError`) | Zero page limit / cursor past the end of the registry |
| Circle `join`, `cancel`, `contribute`, `payout`, `mark_default`, `settle_round` | 4–14 (`ContractError`) | Membership, action/state guards, strict deadline, settlement eligibility |
| Circle `pause`, `resume` | 1–4 (`PauseError`) | Authorization, initialized state, pause state |
| Circle `close` | 1–4 (`CloseError`) | Terminal state, authorization, settlement completion |
| Reputation `increment`, `add_authorized_caller`, `remove_authorized_caller` | 1–6 (`ReputationError`) | Authorization, caller state, initialization, score overflow |
| Reputation `initialize` | 7–8 (`ReputationError`) | Already initialized / initialization in progress |

The existing circle read-view errors (`ContractError` 1–3) and pre-existing
error ranges remain unchanged. See
[`UPGRADE_COMPATIBILITY.md`](./UPGRADE_COMPATIBILITY.md) and the machine-checked
[`contractStorageCompatibility.test.ts`](../sdk/src/__tests__/contractStorageCompatibility.test.ts)
snapshot for exact names and discriminants.

## Explicitly untyped failures

Authorization failures raised by Soroban `require_auth`, RPC/network failures,
storage corruption or missing state, token-contract errors, and host traps are
not represented as these application validation codes. The SDK preserves the
host diagnostic and uses `contractError.category = "unknown"` when a numeric
contract error is not recognized. Integrators must not reinterpret an unknown
host error as a successful validation or retry it blindly.

---

## Stable Discriminant Guarantee

The numeric discriminants below are **frozen**. No existing code may be
renumbered. The table is the authoritative source; the
[`contractStorageCompatibility.test.ts`](../sdk/src/__tests__/contractStorageCompatibility.test.ts)
snapshot enforces it in CI.

| Contract | Enum | Discriminants frozen |
|---|---|---|
| Circle | `InitError` | 1–14 |
| Circle | `ContractError` | 1–14 |
| Circle | `PauseError` | 1–4 |
| Circle | `CloseError` | 1–4 |
| Circle Factory | `FactoryError` | 100–111 |
| Reputation | `ReputationError` | 1–8 |

---

## Adding New Error Codes

When adding a new typed error:

1. **Pick a new discriminant** — never reuse or renumber an existing value. Use
   the next available integer in the enum's range (or start a new range if the
   enum is full).
2. **Update this document** — add a row to the relevant table above.
3. **Add a SDK category mapping** — update `sdk/src/simulationHelpers.ts` (or
   wherever `ContractErrorDiagnostic` is decoded) to map the new code to a
   stable category.
4. **Add a fixture** — add a test case to
   [`sdk/src/__tests__/contractErrorFixtures.test.ts`](../sdk/src/__tests__/contractErrorFixtures.test.ts)
   that asserts the new code produces `code: "contract_error"` and carries the
   expected `category` and `message`.
5. **Update `CHANGELOG.md`** — record the new code, its discriminant, and the
   contract/enum it belongs to.

A PR that adds a new error code without steps 2–4 fails CI.

## Stable Discriminant Guarantee

The following numeric discriminants are **immutable**. They are encoded in the
XDR simulation response returned by the Soroban host and can be observed on any
network. Renumbering a variant breaks any client that has cached a failure, any
off-chain log filter, and any test fixture. When a variant is retired, its number
must be **reserved** (not reused).

| Enum | Variants and codes |
|------|--------------------|
| `InitError` (circle `initialize`) | `AlreadyInitialized=1`, `TooFewMembers=2`, `TooManyMembers=3`, `DuplicateMembers=4`, `InvalidRoundAmount=5`, `RoundAmountPotOverflow=6`, `RoundAmountPenaltyOverflow=7`, `DeadlineBelowMinimum=8`, `DeadlineAboveMaximum=9`, `InvalidTokenAddress=10`, `InvalidReputationAddress=11`, `InconsistentRotation=12`, `UnusableTokenContract=13`, `InitializeInProgress=14` |
| `PauseError` (circle `pause`/`resume`) | `Unauthorized=1`, `AlreadyPaused=2`, `NotPaused=3`, `NotInitialized=4` |
| `CloseError` (circle `close`) | `AlreadyClosed=1`, `NotTerminalState=2`, `Unauthorized=3`, `RoundsIncomplete=4` |
| `ContractError` (circle mutations) | `NotInitialized=1`, `CircleNotActive=2`, `PotOverflow=3`, `NotMember=4`, `DuplicateAction=5`, `WrongStatus=6`, `CirclePaused=7`, `DeadlinePassed=8`, `DeadlineNotPassed=9`, `AlreadyPaidOut=10`, `IncompleteRound=11`, `MemberNotJoined=12`, `AlreadyDefaulted=13`, `MemberContributed=14` |
| `FactoryError` (factory `create_circle` and `initialize`) | `TooFewMembers=100`, `TooManyMembers=101`, `DuplicateMembers=102`, `InvalidRoundAmount=103`, `PotOverflow=104`, `PenaltyOverflow=105`, `DeadlineBelowMinimum=106`, `DeadlineAboveMaximum=107`, `AlreadyInitialized=108`, `InitializeInProgress=109`, `InvalidPageLimit=110`, `CursorOutOfRange=111` |
| `ReputationError` (reputation contract) | `UnauthorizedCaller=1`, `NotAdmin=2`, `CallerNotFound=3`, `NotInitialized=4`, `CallerRevoked=5`, `ScoreOverflow=6`, `AlreadyInitialized=7`, `InitializeInProgress=8` |

These discriminants are machine-checked by
[`contractStorageCompatibility.test.ts`](../sdk/src/__tests__/contractStorageCompatibility.test.ts)
on every CI run. That snapshot reads the Rust source directly and will fail if any
numeric assignment changes.

## Adding New Codes

When a new contract error variant is needed:

1. **New number, never reused.** Assign the next available discriminant in that
   enum's range. Do not recycle a retired number, even if the old variant is
   gone — cached logs and off-chain tools may still reference it.

2. **Update the SDK category mapping.** Add the new code and its `category` and
   `message` to the SDK's decoding logic (see `sdk/src/simulationHelpers.ts`).
   The `classifyTxFailure` path in `sdk/src/errors.ts` will automatically
   return `code: "contract_error"` for any `simulation_failed` failure that
   carries a `contractError`; only the category and message fields need to be
   mapped.

3. **Add a fixture.** Add the new code to `sdk/src/__tests__/contractErrorFixtures.test.ts`
   (and to the coverage table in `errorTaxonomy.test.ts`) so CI catches any
   future divergence between the numeric discriminant and the documented category.

4. **Update this document.** Add the variant to the "Stable Discriminant
   Guarantee" table above and to the relevant row of the "Supported typed
   categories" table at the top of this file.

5. **Update the snapshot.** The `contractStorageCompatibility.test.ts` snapshot
   will fail on the new variant — update its expectation to include the new
   `Name=N` entry in the correct enum.
# USDC Amount Precision Specification

This document defines the accepted decimal precision for USDC amounts across the
SDK, app, and scripts. Every layer that accepts monetary input or displays it to
users must follow this spec. The parity test at
`app/src/__tests__/usdc-parity.test.ts` enforces that the app copy and SDK copy
behave identically for every rule below.

---

## Representations

Three distinct representations of a USDC amount are used in this codebase:

| Representation | Example | Use |
|---|---|---|
| **Stroops (bigint)** | `15_000_000n` | Write paths, contract arguments, storage |
| **Exact decimal string** | `"1.5"`, `"0.0000001"` | User input, SDK argument validation |
| **Display label** | `"1.50"` | UI only — lossy, must never enter a write path |

`1 USDC = 10_000_000 stroops` (`USDC_DECIMALS = 7`).

---

## Accepted Precision

Exact amounts must have **at most 7 fractional digits** (one stroop = 0.0000001 USDC).
A string with 8 or more significant fractional places is rejected with a `TypeError`
before any transaction is encoded.

```
"1.5000000"  → 15_000_000n  ✓  (trailing zeros are stripped before counting)
"1.2345678"  → 12_345_678n  ✓  (7 significant decimals — exactly one stroop)
"1.23456789" → TypeError    ✗  (8 fractional digits — cannot represent without truncation)
```

---

## String Format Rules

The canonical helper (`usdcToStroops` / `usdcStringToStroops` / `validateExactAmount`)
accepts strings that satisfy every rule below. Any violation throws `TypeError` with
a message that names the rejected input and states the fix.

| Rule | Accepted | Rejected |
|---|---|---|
| **Positive or zero** | `"1.5"`, `"0"` | `"-1"`, `"-0.5"` |
| **Non-empty after trim** | `"1.5"`, `" 1.5 "` (trimmed) | `""`, `"   "` |
| **Plain decimal only** | `"1.5"`, `"0.01"` | `"1,000"`, `"$1.50"` |
| **No leading zeros on integer part** | `"0.5"`, `"0"` | `"01.5"`, `"00.5"`, `"007"` |
| **Exponent notation: well-formed** | `"1e-7"`, `"5e-1"`, `"1.5e3"` | `"1e"`, `"1e2e3"`, `"e5"` |
| **At most 7 fractional digits** | `"1.2345678"` | `"1.23456789"` |
| **No NaN / Infinity** (number inputs) | `1`, `0.5` | `NaN`, `Infinity`, `-Infinity` |
| **Non-negative** | `0`, `"0"` | `-1`, `"-0.0000001"` |
| **i128 max not exceeded** | up to `"170141183460469213.3486..." ` | amounts > i128 max stroops |

### Leading zeros

A single `"0"` before the decimal point is always valid — `"0.5"` is `0.5 USDC`.
Any multi-digit integer part starting with `"0"` is rejected: `"00.5"` and `"01.5"`
are ambiguous and cannot round-trip through `stroopsToUsdc`.

### Exponent notation

Well-formed exponent strings are expanded to a plain decimal before conversion:

```
"1e-7"  → "0.0000001"  → 1n  stroop
"5e-1"  → "0.5"         → 5_000_000n
"1.5e3" → "1500"        → 15_000_000_000n
```

Malformed exponent strings (`"1e"`, `"1e2e3"`, `"e5"`) are rejected.

---

## Number Inputs

JavaScript `number` values are accepted by `usdcToStroops` only (not by
`validateExactAmount`). The number is converted to its shortest round-tripping
string via `String(value)` without floating-point arithmetic. Only values that
produce a valid exact decimal string after that conversion are accepted.

```
usdcToStroops(1.5)      → 15_000_000n  ✓
usdcToStroops(0.1)      → 1_000_000n   ✓  (String(0.1) = "0.1", exact)
usdcToStroops(NaN)      → TypeError    ✗
usdcToStroops(Infinity) → TypeError    ✗
```

Write paths that call `validateExactAmount` explicitly reject `number` to prevent
floating-point amounts from silently reaching contracts. Callers must use a `bigint`
(stroops) or an exact decimal string.

---

## Display vs. Exact Amounts

`formatUsdc` / `stroopsToUsdc` produce display strings. These are **lossy at 2 decimal
places** and must never be fed back into a write path.

```
formatUsdc(12_345_678n)  → "1.23"      // display only — 1.2345678 USDC truncated
stroopsToUsdc(1n)        → "0.0000001" // exact — full 7-decimal representation

// WRONG — do not do this:
usdcToStroops(formatUsdc(12_345_678n)) → 12_300_000n  ≠  12_345_678n
```

The parity tests in `app/src/__tests__/usdc-parity.test.ts` (issue #919) pin this
contract in both copies.

---

## Overflow

Stroop values must fit in `i128` (the on-chain integer width). Any string whose exact
decimal representation converts to a stroop value greater than `(2^127) - 1` is
rejected with a `TypeError` before the value reaches contract encoding.

---

## Implementation Locations

| Location | Function | Notes |
|---|---|---|
| `sdk/src/validators.ts` | `usdcStringToStroops` | Canonical exact-string parser |
| `sdk/src/validators.ts` | `validateExactAmount` | Write-path validator (bigint or exact string) |
| `sdk/src/validators.ts` | `validateExactAmountNonZero` | Like `validateExactAmount` but also rejects zero |
| `sdk/src/utils.ts` | `usdcToStroops` | Convenience wrapper (also accepts `number`) |
| `app/src/lib/config.ts` | `usdcToStroops` | App copy — must stay behaviourally identical to SDK copy |
| `app/src/lib/config.ts` | `stroopsToUsdc`, `formatUsdc` | Display helpers — lossy at 2 dp |

Both copies implement the same rules. If the two copies diverge, the parity test
at `app/src/__tests__/usdc-parity.test.ts` fails in CI.

---

## Parity Testing

`app/src/__tests__/usdc-parity.test.ts` (issue #460, #619, #919) asserts that
every input produces the same output from both copies, including:

- Valid string and number inputs
- Invalid inputs (negatives, NaN, Infinity, >7 decimals, leading zeros, malformed exponents)
- Zero spellings (`"0"`, `"0.0"`, `"0.0000000"`)
- Round-trips: `usdcToStroops(stroopsToUsdc(v)) === v`
- Sub-cent truncation: `formatUsdc(99_999n) === "0.00"`, `formatUsdc(100_000n) === "0.01"`
- Lossiness: `usdcToStroops(formatUsdc(12_345_678n)) ≠ 12_345_678n`

---

## Review Expectations

Any PR that changes `usdcToStroops`, `stroopsToUsdc`, `formatUsdc`, `validateExactAmount`,
or the `USDC_DECIMALS` constant in either copy must:

1. Update this document if the accepted format changes.
2. Add a parity test for any new accepted or rejected input.
3. Confirm both app and SDK copies agree on the new behavior.

If the app and SDK copies diverge, `usdc-parity.test.ts` will catch it in CI before
the change reaches production.

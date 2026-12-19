// ─── Utility helpers ──────────────────────────────────────────────────────────

import { USDC_DECIMALS, STROOPS_PER_USDC } from "./constants";

export { USDC_DECIMALS };

/**
 * Stroops per whole USDC: `10 ** USDC_DECIMALS` (10_000_000).
 *
 * Units & precision — the single source of truth for money math in the SDK:
 *
 *   • On-chain, every amount is an integer number of **stroops** (Soroban i128).
 *     A stroop is the smallest indivisible unit; USDC has {@link USDC_DECIMALS}
 *     (7) decimal places, so 1 USDC = 10_000_000 stroops.
 *   • Off-chain, humans enter **decimal USDC** ("12.50"). Converting between the
 *     two is done *exactly*, on strings and bigint only — never through a
 *     JavaScript `number` / floating point, which cannot represent most decimal
 *     fractions (e.g. `0.1`) and would silently corrupt balances.
 *
 * {@link usdcToStroops} and {@link stroopsToUsdc} are exact inverses for any
 * value with ≤ 7 decimals. {@link formatUsdc} and {@link formatPot} are
 * display-only (fixed 2 dp) and are documented as lossy at their definitions.
 */
export const STROOP = BigInt(STROOPS_PER_USDC);

/**
 * Exact decimal USDC input for write paths.  Only strings are accepted so a
 * JavaScript floating-point value can never silently corrupt an amount.
 */
export type ExactUsdcInput = string;

/**
 * Raw base-unit (stroop) input.  Prefer `bigint` or a decimal integer string;
 * `number` is tolerated for legacy callers but must be a safe integer.
 */
export type StroopsInput = bigint | string | number;

/**
 * Coerce a stroop input to `bigint`, rejecting non-integer / unsafe numbers so
 * a floating-point value cannot be mistaken for a base-unit amount.
 */
function toStroopsBigInt(stroops: StroopsInput): bigint {
  if (typeof stroops === "number") {
    if (!Number.isSafeInteger(stroops)) {
      throw new TypeError(
        `stroops must be a safe integer, got ${String(stroops)}. ` +
          `Pass a bigint or decimal integer string for exact base units.`,
      );
    }
    return BigInt(stroops);
  }
  return BigInt(stroops.toString());
}

// ─── USDC / stroops conversion ────────────────────────────────────────────────

/**
 * Convert a human-readable USDC amount to stroops (bigint), **losslessly**.
 *
 * Parsing is done entirely on strings — the value is never routed through
 * floating point — so any amount with at most {@link USDC_DECIMALS} (7) decimal
 * places converts exactly:
 *
 *   usdcToStroops(10)          → 100_000_000n
 *   usdcToStroops("1.5")       → 15_000_000n
 *   usdcToStroops("0.01")      → 100_000n
 *   usdcToStroops("0.0000001") → 1n            // one stroop
 *   usdcToStroops("1.5000000") → 15_000_000n   // trailing zeros are fine
 *
<<<<<<< HEAD
 * Only `string` input is accepted: JavaScript `number` values are floating
 * point and cannot represent most decimal fractions exactly, so they are
 * rejected outright rather than silently corrupted. Exponent notation
 * ("1e-7") is expanded to a plain decimal string first (see
 * {@link toPlainDecimalString}).
=======
 * `string` input is recommended for exact values. A `number` is accepted for
 * convenience and converted via its shortest round-tripping decimal
 * representation (`String(n)`); JavaScript renders very small or very large
 * magnitudes in exponent notation ("1e-7", "1e+21"), which is expanded to a
 * plain decimal string first (see {@link toPlainDecimalString}). A `number`
 * literal such as `0.1 + 0.2` is already an inexact double
 * (`0.30000000000000004`) before it ever reaches this function; that is
 * rejected below rather than silently truncated.
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
 *
 * @throws `TypeError` — with a specific message — for:
 *   - Negative amounts.
 *   - Empty, non-numeric, or malformed strings.
<<<<<<< HEAD
 *   - JavaScript `number` (floating-point) inputs.
=======
 *   - Non-finite numbers (`NaN`, `Infinity`).
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
 *   - Malformed exponent notation ("1e", "1e2e3").
 *   - More than {@link USDC_DECIMALS} significant decimal places (silent
 *     precision loss is never performed; the caller must round or truncate
 *     deliberately).
 */
<<<<<<< HEAD
export function usdcToStroops(usdc: ExactUsdcInput): bigint {
=======
export function usdcToStroops(usdc: number | string): bigint {
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  const str = toPlainDecimalString(usdc);

  if (!/^\d+(\.\d+)?$/.test(str)) {
    throw new TypeError(
      `usdcToStroops: invalid USDC amount "${str}". ` +
        `Expected a non-negative decimal, e.g. "1.50" or "0.0000001".`,
    );
  }

  const [whole, fracRaw = ""] = str.split(".");
  // Trailing fractional zeros carry no value, so drop them before counting
  // precision: "1.5000000" and "10e-8" (→ "0.00000010") are the exact values
  // they represent, not 8-decimal-place inputs.
  const frac = fracRaw.replace(/0+$/, "");

  if (frac.length > USDC_DECIMALS) {
    throw new TypeError(
      `usdcToStroops: "${str}" has ${frac.length} significant decimal places but USDC ` +
        `supports at most ${USDC_DECIMALS}. Round or truncate before converting — this ` +
        `function refuses to drop digits silently.`,
    );
  }

  const fracPadded = frac.padEnd(USDC_DECIMALS, "0");
  return BigInt(whole) * STROOP + BigInt(fracPadded);
}

/**
 * Normalise a USDC amount to a plain (non-exponent) decimal string, without any
 * floating-point round-trip. Used by {@link usdcToStroops} so that both `string`
 * and `number` inputs — including JS exponent notation for extreme magnitudes —
 * flow through one exact code path.
 *
 * Does not enforce the 7-decimal limit; that is the caller's job.
 *
 * @throws `TypeError` for non-finite numbers, empty strings, negative amounts,
 *   or malformed exponent notation.
 */
<<<<<<< HEAD
function toPlainDecimalString(usdc: ExactUsdcInput): string {
  let str: string;

  if (typeof usdc === "number") {
    // Exact user input must never travel through a JavaScript double: most
    // decimal fractions (0.1, 0.07, …) are not representable and would be
    // silently corrupted before we ever see them.
    throw new TypeError(
      `usdcToStroops: floating-point numbers are not accepted for exact amounts ` +
        `(got ${String(usdc)}). Pass a decimal string instead, e.g. "1.50".`,
    );
=======
function toPlainDecimalString(usdc: number | string): string {
  let str: string;

  if (typeof usdc === "number") {
    if (!Number.isFinite(usdc)) {
      throw new TypeError(
        `usdcToStroops: amount must be a finite number, got ${String(usdc)}.`,
      );
    }
    // String(number) is the shortest decimal that round-trips to the same
    // double; it uses exponent notation only for very small/large magnitudes.
    str = String(usdc);
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  } else {
    str = usdc.trim();
  }

  if (str === "") {
    throw new TypeError(`usdcToStroops: amount is empty.`);
  }

  if (str.startsWith("-")) {
    throw new TypeError(`usdcToStroops: amount must be non-negative, got "${str}".`);
  }

  const exp = /^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(str);
  if (exp) {
    return expandScientificNotation(exp[1], exp[2] ?? "", parseInt(exp[3], 10));
  }
  if (/[eE]/.test(str)) {
    // Resembled exponent notation but did not parse (e.g. "1e", "1e2e3").
    throw new TypeError(
      `usdcToStroops: "${str}" is not a valid amount. Exponent notation must look ` +
        `like "1e-7": digits, a single e/E, then an integer exponent.`,
    );
  }

  return str;
}

/**
 * Expand `<intPart>[.<fracPart>]e<exp>` into a plain decimal string by shifting
 * the decimal point `exp` places — pure string manipulation, no rounding, no
 * floating point.
 *
 *   ("1", "",  -7) → "0.0000001"
 *   ("1", "5",  3) → "1500"
 *   ("5", "",  -1) → "0.5"
 */
function expandScientificNotation(intPart: string, fracPart: string, exp: number): string {
  const digits = intPart + fracPart;
  const pointFromLeft = intPart.length + exp;

  if (pointFromLeft <= 0) {
    return "0." + "0".repeat(-pointFromLeft) + digits;
  }
  if (pointFromLeft >= digits.length) {
    return digits + "0".repeat(pointFromLeft - digits.length);
  }
  return `${digits.slice(0, pointFromLeft)}.${digits.slice(pointFromLeft)}`;
}

/**
 * Convert stroops to a compact human-readable USDC string.
 *
 * This is the exact inverse of {@link usdcToStroops}: it prints every one of the
 * 7 fractional digits and strips only *trailing* zeros, so no precision is lost
 * and `usdcToStroops(stroopsToUsdc(n)) === n` for any non-negative `n`.
 *
 * Accepts `bigint | string | number` so callers don't need to cast database
 * values (which arrive as strings) or contract values (which arrive as bigint).
 *
 * Trailing fractional zeros are stripped:
 *   100_000_000n → "10"
 *   15_000_000n  → "1.5"
 *   100_000n     → "0.01"
 *
 * Returns `"0"` for invalid / falsy input rather than throwing, because this
 * function is frequently used in render paths where a fallback display value
 * is preferable to an uncaught exception.
 */
export function stroopsToUsdc(stroops: StroopsInput): string {
  let n: bigint;
  try {
    n = toStroopsBigInt(stroops);
  } catch {
    return "0";
  }

  if (n < 0n) {
    // Negative stroops are not valid in CircleUp; surface as "0" rather than
    // a confusing negative display value.
    return "0";
  }

  const whole = n / STROOP;
  const frac = (n % STROOP).toString().padStart(USDC_DECIMALS, "0");
  return `${whole}.${frac}`.replace(/\.?0+$/, "") || "0";
}

/**
 * Format a stroops value for currency display: always 2 decimal places.
 *
 *   100_000_000n → "10.00"
 *   15_000_000n  → "1.50"
 *   100_000n     → "0.01"
 *
 * Display-only and deliberately lossy: it **truncates** to 2 dp rather than
 * rounding, so the shown value never *overstates* the true balance
 * (12_349_999n → "1.23", never "1.24"). Use this for consistent dollar-amount
 * display (UI labels, summaries, card stats) and reserve {@link stroopsToUsdc}
<<<<<<< HEAD
 * for the exact, lossless value.  The result must **never** be passed back
 * into a write path — see {@link formatUsdcForDisplay} and
 * {@link assertWritableStroops}.
=======
 * for the exact, lossless value.
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
 */
export function formatUsdc(stroops: StroopsInput): string {
  let n: bigint;
  try {
    n = toStroopsBigInt(stroops);
  } catch {
    return "0.00";
  }

  if (n < 0n) return "0.00";

  const whole = n / STROOP;
  // Keep only the first 2 of the 7 fractional digits (truncate, do not round).
  const frac = (n % STROOP).toString().padStart(USDC_DECIMALS, "0").slice(0, 2);
  return `${whole}.${frac}`;
}

/**
 * Calculate the total pot for a round given the per-member amount (in stroops)
 * and member count.  Returns a formatted USDC string with 2 decimal places.
 *
 * Display-only and lossy (truncates to 2 dp) — never reuse the result as a
 * transferable amount.
 *
 *   potPerRound("10000000", 4) → "4.00"
 */
export function formatPot(
  roundAmountStroops: StroopsInput,
  memberCount: number,
): string {
  if (!Number.isInteger(memberCount) || memberCount < 0) {
    return "0.00";
  }

  let n: bigint;
  try {
    n = toStroopsBigInt(roundAmountStroops);
  } catch {
    return "0.00";
  }
  return formatUsdc(n * BigInt(memberCount));
}

<<<<<<< HEAD
/**
 * Display-only alias of {@link formatUsdc} whose name makes the lossiness
 * explicit.  Truncates to 2 decimal places and must **never** be fed back into
 * a write path (transaction construction, API mutation, CSV round-trip).
 */
export const formatUsdcForDisplay = formatUsdc;

/**
 * Display-only alias of {@link formatPot} whose name makes the lossiness
 * explicit.  Truncates to 2 decimal places; never reuse the result as an
 * amount to transfer.
 */
export const formatPotForDisplay = formatPot;

// ─── Amount unit labels ───────────────────────────────────────────────────────

/**
 * Unit label constants for monetary amounts.
 *
 * Every user-visible or exported amount must carry an unambiguous unit so that
 * a decimal string cannot be mistaken for a raw token integer, or vice versa.
 *
 * Usage guide:
 *
 *   UNIT_STROOPS      Append to raw on-chain / wire amounts:
 *                     `"${amount} ${UNIT_STROOPS}"` → "15000000 stroops"
 *                     Use for: API wire fields, DB values, CSV amount_stroops.
 *
 *   UNIT_USDC         Append to human-readable USDC display strings produced
 *                     by stroopsToUsdc() or formatUsdc():
 *                     `"${formatUsdc(n)} ${UNIT_USDC}"` → "1.50 USDC"
 *                     Use for: UI card stats, round-detail amounts, receipts.
 *
 *   UNIT_USDC_EXACT   Append to full-precision (7 dp) USDC strings that must
 *                     round-trip exactly (CSV export, audit logs, SDK responses
 *                     where the caller needs to re-convert to stroops):
 *                     `"${csvFormatUsdc(n)} ${UNIT_USDC_EXACT}"` → "1.5000000 USDC (exact)"
 *
 * These are intentionally short constants rather than a formatting wrapper so
 * existing call-sites can adopt them incrementally without changing the type
 * of existing fields.
 */

/** Unit suffix for raw stroop integers: the smallest on-chain unit. */
export const UNIT_STROOPS = "stroops" as const;

/** Unit suffix for 2-decimal-place USDC display strings (display-only, truncated). */
export const UNIT_USDC = "USDC" as const;

/**
 * Unit suffix for exact 7-decimal-place USDC strings (full precision, no
 * rounding).  Distinguishes archival/round-trip values from 2-dp display.
 */
export const UNIT_USDC_EXACT = "USDC (exact)" as const;

export type AmountUnit = typeof UNIT_STROOPS | typeof UNIT_USDC | typeof UNIT_USDC_EXACT;

/**
 * A monetary value paired with its unit label.
 *
 * Used in contexts where the value and unit must travel together — e.g. SDK
 * response objects, structured log entries, and receipt objects — so the
 * receiver cannot accidentally treat a stroop integer as a USDC display string
 * or vice versa.
 *
 *   { amount: "15000000", unit: "stroops" }     raw wire value
 *   { amount: "1.50",     unit: "USDC" }        display (2 dp, truncated)
 *   { amount: "1.5000000", unit: "USDC (exact)" } archival (7 dp, exact)
 */
export interface TaggedAmount {
  amount: string;
  unit: AmountUnit;
}

/**
 * Tag a raw stroop string (as returned by the indexer API) with the stroops
 * unit label.  The value is validated to be a decimal integer string; any
 * other input throws TypeError so a mis-labelled float is caught at the point
 * of tagging rather than at an unexpected downstream failure.
 *
 * @throws TypeError when `stroops` is not a decimal integer string.
 */
export function tagStroops(stroops: string): TaggedAmount {
  if (!/^-?\d+$/.test(stroops.trim())) {
    throw new TypeError(
      `tagStroops: expected a decimal integer string, got ${JSON.stringify(stroops)}. ` +
        `Did you pass a USDC display string by mistake?`,
    );
  }
  return { amount: stroops.trim(), unit: UNIT_STROOPS };
}

/**
 * Assert that a tagged amount is safe to use in a write path: it must carry
 * the raw `stroops` unit.  Display-only (`USDC`) labels are rejected so a
 * truncated 2-dp string can never be reused as a transferable amount.
 *
 * @throws `TypeError` when the amount is not a tagged stroop value.
 */
export function assertWritableStroops(amount: TaggedAmount): bigint {
  if (amount.unit !== UNIT_STROOPS) {
    throw new TypeError(
      `assertWritableStroops: refusing to use a "${amount.unit}" amount ` +
        `(${JSON.stringify(amount.amount)}) in a write path. ` +
        `Display formatting is lossy — convert the exact value to stroops first.`,
    );
  }
  if (!/^-?\d+$/.test(amount.amount)) {
    throw new TypeError(
      `assertWritableStroops: expected a decimal integer string, got ${JSON.stringify(amount.amount)}.`,
    );
  }
  return BigInt(amount.amount);
}

/**
 * Convert a stroop integer (bigint | string | number) to a tagged 2-dp USDC
 * display value.  Uses {@link formatUsdcForDisplay} internally (truncates,
 * never rounds up).  Returns `{ amount: "0.00", unit: "USDC" }` for invalid
 * inputs.  The result is display-only and must not be reused in a write path.
 */
export function toDisplayUsdc(stroops: StroopsInput): TaggedAmount {
  return { amount: formatUsdcForDisplay(stroops), unit: UNIT_USDC };
}

/**
 * Convert a stroop integer (bigint | string | number) to a tagged exact
 * 7-dp USDC string suitable for archival, CSV export, or round-trip conversion.
 * Uses {@link stroopsToUsdc} then pads to 7 decimal places.
 * Returns `{ amount: "0.0000000", unit: "USDC (exact)" }` for invalid inputs.
 * The result round-trips exactly through {@link usdcToStroops}.
 */
export function toExactUsdc(stroops: StroopsInput): TaggedAmount {
  let n: bigint;
  try {
    n = toStroopsBigInt(stroops);
  } catch {
    return { amount: "0.0000000", unit: UNIT_USDC_EXACT };
  }
  if (n < 0n) return { amount: "0.0000000", unit: UNIT_USDC_EXACT };

  // Build exact 7-dp string using pure BigInt arithmetic (no float).
  const scale = 10n ** BigInt(USDC_DECIMALS);
  const whole = n / scale;
  const fraction = (n % scale).toString().padStart(USDC_DECIMALS, "0");
  return { amount: `${whole}.${fraction}`, unit: UNIT_USDC_EXACT };
}

// ─── Ledger / time helpers ────────────────────────────────────────────────────
//
// UTC / rounding policy (single source of truth for schedule → ledger math):
//
//   • A "day" is always a fixed 86_400-second UTC day. It is NOT a local
//     calendar day, so midnight, leap days, and daylight-saving transitions
//     never shift the result — the conversion is pure arithmetic and is
//     therefore independent of the host timezone.
//   • Stellar produces one ledger approximately every 5 seconds, so a day is
//     86_400 / 5 = 17_280 ledgers.
//   • Fractional ledgers are rounded to the nearest whole ledger
//     (`Math.round`), so identical inputs always yield identical, deterministic
//     ledger deadlines.
//   • The minimum meaningful interval is 1 ledger (~5 s). A sub-ledger input
//     (e.g. 0.00001 days) rounds to 0 ledgers, which is treated as "no
//     deadline" by callers; use `daysToLedgers` with a value of at least
//     `1 / 17_280` to request a non-zero window.
//   • The result must fit in an unsigned 32-bit integer (the contract's ledger
//     range). Non-finite, negative, sub-ledger, oversized, and overflowing
//     inputs are rejected *before* any transaction is encoded, so a floating
//     point overflow can never wrap into a valid-looking `u32`.

/** Seconds in one fixed UTC day. */
const SECONDS_PER_DAY = 86_400;
/** Approximate seconds per Stellar ledger. */
const SECONDS_PER_LEDGER = 5;
/** Ledgers in one fixed UTC day: 86_400 / 5 = 17_280. */
export const LEDGERS_PER_DAY = SECONDS_PER_DAY / SECONDS_PER_LEDGER;
/** Largest ledger count representable as an unsigned 32-bit integer. */
export const MAX_LEDGER_COUNT = 0xffff_ffff;
/** Largest duration (in days) that still maps to a valid `u32` ledger count. */
export const MAX_DAYS = MAX_LEDGER_COUNT / LEDGERS_PER_DAY;

/**
 * Convert a duration in days to a ledger count (Stellar: ~5 s/ledger).
 *
 * Policy (authoritative — app, SDK, and contract must agree):
 *   - `days` must be a finite, non-negative number.
 *   - Fractional ledgers are rounded to the nearest whole ledger.
 *   - The result must be at least 1 ledger and at most {@link MAX_LEDGER_COUNT}
 *     (`u32` max). Sub-ledger, oversized, and overflowing inputs throw rather
 *     than silently producing `0` or a wrapped value.
 *
 * @throws `RangeError` for non-finite, negative, sub-ledger, oversized, or
 *   overflowing inputs.
 */
export function daysToLedgers(days: number): number {
  if (typeof days !== "number" || !Number.isFinite(days)) {
    throw new RangeError(`daysToLedgers: days must be a finite number, got ${String(days)}`);
  }
  if (days < 0) {
    throw new RangeError(`daysToLedgers: days must be >= 0, got ${days}`);
  }
  if (days > MAX_DAYS) {
    throw new RangeError(
      `daysToLedgers: ${days} days exceeds the maximum supported duration of ` +
        `${MAX_DAYS} days (${MAX_LEDGER_COUNT} ledgers).`,
    );
  }

  const ledgers = Math.round(days * LEDGERS_PER_DAY);
  if (!Number.isFinite(ledgers) || ledgers > MAX_LEDGER_COUNT) {
    throw new RangeError(
      `daysToLedgers: ${days} days overflows the ledger range (max ${MAX_LEDGER_COUNT}).`,
    );
  }
  if (ledgers < 1) {
    throw new RangeError(
      `daysToLedgers: ${days} days is shorter than one ledger (~5 s); ` +
        `use at least ${1 / LEDGERS_PER_DAY} days.`,
    );
  }
  return ledgers;
}

/** Approximate days for a given number of ledgers. */
export function ledgersToDays(ledgers: number): number {
  if (typeof ledgers !== "number" || !Number.isFinite(ledgers)) {
    throw new RangeError(`ledgersToDays: ledgers must be a finite number, got ${String(ledgers)}`);
  }
  if (ledgers < 0) throw new RangeError(`ledgersToDays: ledgers must be >= 0, got ${ledgers}`);
  return Math.round((ledgers * SECONDS_PER_LEDGER) / SECONDS_PER_DAY);
=======
// ─── Ledger / time helpers ────────────────────────────────────────────────────
//
// UTC / rounding policy (single source of truth for schedule → ledger math):
//
//   • A "day" is always a fixed 86_400-second UTC day. It is NOT a local
//     calendar day, so midnight, leap days, and daylight-saving transitions
//     never shift the result — the conversion is pure arithmetic and is
//     therefore independent of the host timezone.
//   • Stellar produces one ledger approximately every 5 seconds, so a day is
//     86_400 / 5 = 17_280 ledgers.
//   • Fractional ledgers are rounded to the nearest whole ledger
//     (`Math.round`), so identical inputs always yield identical, deterministic
//     ledger deadlines.
//   • The minimum meaningful interval is 1 ledger (~5 s). A sub-ledger input
//     (e.g. 0.00001 days) rounds to 0 ledgers, which is treated as "no
//     deadline" by callers; use `daysToLedgers` with a value of at least
//     `1 / 17_280` to request a non-zero window.

/** Approximate ledgers for a given number of days (Stellar: ~5 s/ledger). */
export function daysToLedgers(days: number): number {
  if (days < 0) throw new RangeError(`daysToLedgers: days must be >= 0, got ${days}`);
  return Math.round((days * 24 * 60 * 60) / 5);
}

/** Approximate days for a given number of ledgers. */
export function ledgersToDays(ledgers: number): number {
  if (ledgers < 0) throw new RangeError(`ledgersToDays: ledgers must be >= 0, got ${ledgers}`);
  return Math.round((ledgers * 5) / (24 * 60 * 60));
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
}

// ─── Address helpers ──────────────────────────────────────────────────────────

/** Format a Stellar address for display: first 4 + … + last 4 */
export function shortAddress(address: string): string {
  if (!address || address.length < 8) return address ?? "";
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

// ─── Misc ─────────────────────────────────────────────────────────────────────

/** Sleep for ms milliseconds */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

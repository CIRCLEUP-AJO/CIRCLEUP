/**
 * Arguments for the factory's `create_circle` (#873).
 *
 * Contract signature (contracts/circle_factory/src/lib.rs):
 *
 * ```text
 * create_circle(creator: Address, members: Vec<Address>,
 *               round_amount: i128, round_deadline_ledgers: u32) -> Address
 * ```
 *
 * - `members` is forwarded unchanged to the circle's `initialize` and becomes
 *   the payout rotation: `members[0]` receives round 1's pot, and so on.
 *   This helper never sorts or de-duplicates; validation happens before.
 * - `creator` authorizes and pays for the call. The factory does **not** add
 *   the creator as a member — they participate only if listed in `members`.
 * - The circle name is display-only and is not sent on-chain (the factory
 *   has no name parameter).
 */
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";

/** Largest value representable by the contract's `u32` deadline parameter. */
export const MAX_DEADLINE_LEDGERS = 0xffff_ffff;

export interface CreateCircleArgsInput {
  creator: string;
  /** Validated member addresses, in the order shown in the form. */
  members: readonly string[];
  /**
   * Exact base-unit (stroop) amount. Must be a `bigint` — JavaScript numbers
   * are rejected because they cannot represent exact amounts and may carry
   * lossy display formatting.
   */
  amountStroops: bigint;
  /**
   * Exact ledger count produced by the centralized duration policy. Must be a
   * non-negative integer within the contract's `u32` range.
   */
  deadlineLedgers: number;
}

/**
 * Validate an exact base-unit amount before it reaches transaction encoding.
 * Rejects non-bigint values (including floats and display strings) and
 * non-positive amounts.
 */
export function assertExactStroops(amountStroops: unknown): asserts amountStroops is bigint {
  if (typeof amountStroops !== "bigint") {
    throw new TypeError(
      "amountStroops must be an exact bigint base-unit value; " +
        "do not pass numbers or display-formatted strings",
    );
  }
  if (amountStroops <= 0n) {
    throw new RangeError("amountStroops must be greater than zero");
  }
}

/**
 * Validate a ledger count produced by the centralized duration policy.
 * Rejects non-integers, negative values, and values outside the `u32` range.
 */
export function assertValidDeadlineLedgers(deadlineLedgers: unknown): asserts deadlineLedgers is number {
  if (typeof deadlineLedgers !== "number" || !Number.isFinite(deadlineLedgers)) {
    throw new TypeError("deadlineLedgers must be a finite number");
  }
  if (!Number.isInteger(deadlineLedgers)) {
    throw new RangeError("deadlineLedgers must be an integer ledger count");
  }
  if (deadlineLedgers < 0) {
    throw new RangeError("deadlineLedgers must not be negative");
  }
  if (deadlineLedgers > MAX_DEADLINE_LEDGERS) {
    throw new RangeError(
      `deadlineLedgers exceeds the contract u32 maximum (${MAX_DEADLINE_LEDGERS})`,
    );
  }
}

export function buildCreateCircleArgs(input: CreateCircleArgsInput): xdr.ScVal[] {
  assertExactStroops(input.amountStroops);
  assertValidDeadlineLedgers(input.deadlineLedgers);
  return [
    new Address(input.creator).toScVal(),
    xdr.ScVal.scvVec(input.members.map((m) => new Address(m).toScVal())),
    nativeToScVal(input.amountStroops, { type: "i128" }),
    nativeToScVal(input.deadlineLedgers, { type: "u32" }),
  ];
}

/** The rotation the form will create, for preview: round number → address. */
export function previewRotation(members: readonly string[]): Array<{ round: number; address: string }> {
  return members.map((address, i) => ({ round: i + 1, address }));
}

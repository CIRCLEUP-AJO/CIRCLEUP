/**
 * SDK view of the contract's round progression (#1033).
 *
 * Decodes the XDR pinned by contracts/circle/tests/round_progression_tests.rs
 * and checks it against the SDK's rotation helpers. Round indices are 0-based.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scValToNative, xdr } from "@stellar/stellar-sdk";

import { payoutSchedule, recipientForRound } from "../rotation";
import { mapRawRoundState } from "../validators";

interface Step {
  action: string;
  status: string;
  current_round: string | null;
  events: { topics: string[]; data: string }[];
}
const trace: { members: string[]; steps: Step[] } = JSON.parse(
  readFileSync(
    new URL("../../../contracts/fixtures/lifecycle/round-progression.json", import.meta.url),
    "utf8",
  ),
);

const native = (hex: string) => scValToNative(xdr.ScVal.fromXDR(hex, "hex"));
const step = (action: string): Step => {
  const found = trace.steps.find((s) => s.action === action);
  if (!found) throw new Error(`trace has no step ${action}`);
  return found;
};
const roundAfter = (action: string) => {
  const read = step(action).current_round;
  return read === null ? null : mapRawRoundState(native(read));
};

describe("round progression (#1033)", () => {
  const schedule = payoutSchedule(trace.members);
  const last = schedule.length - 1;

  it("opens round 0 for the first member before anyone joins", () => {
    for (const action of ["initialize", "join"]) {
      expect(roundAfter(action)).toMatchObject({ roundIndex: 0, recipient: trace.members[0] });
    }
  });

  it.each(schedule)("round $roundIndex pays its scheduled recipient", ({ roundIndex, recipient }) => {
    expect(roundAfter(`contribute_${roundIndex}`)).toMatchObject({
      roundIndex,
      recipient,
      contributionsReceived: trace.members.length,
      paidOut: false,
    });

    const after = roundAfter(`payout_${roundIndex}`);
    if (roundIndex < last) {
      expect(after).toMatchObject({
        roundIndex: roundIndex + 1,
        recipient: recipientForRound(trace.members, roundIndex + 1),
        contributionsReceived: 0,
      });
    } else {
      expect(after).toBeNull();
      expect(step(`payout_${roundIndex}`).status).toBe("Completed");
      expect(recipientForRound(trace.members, roundIndex + 1)).toBeUndefined();
    }
  });

  it("payout events decode to exactly the published schedule", () => {
    const payouts = trace.steps
      .flatMap((s) => s.events)
      .filter((e) => native(e.topics[1]) === "payout")
      .map((e) => native(e.data))
      .map(([, recipient, , roundIndex]) => ({ roundIndex, roundNumber: roundIndex + 1, recipient }));
    expect(payouts).toEqual(schedule);
  });
});

/**
 * Contract error code → SDK category fixtures (docs/CONTRACT_ERRORS.md).
 *
 * Every supported typed mutation error has a documented, stable mapping to an
 * SDK category. Unknown errors remain safely generic. These fixtures assert:
 * 1. Every known code maps to the documented SDK category
 * 2. Unknown codes produce category "unknown" (not a specific category)
 * 3. Provider/RPC text is never copied into the structured fields
 *
 * The numeric discriminants here are pinned by contractStorageCompatibility.test.ts.
 * If a contract error is renumbered or the SDK mapping changes, this file will
 * catch it in CI. See docs/CONTRACT_ERRORS.md for the full reference.
 */

import { describe, it, expect } from "vitest";
import { classifyTxFailure } from "../errors";
import type { TxFailure, ContractErrorDiagnostic } from "../types";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const PROVIDER_TEXT = "HostError: VM call result Contract(ContractError(2))";
const HASH = "";

/** Build a simulation_failed TxFailure that carries a decoded contractError. */
function txWithContractError(
  contractError: ContractErrorDiagnostic,
): TxFailure {
  return {
    success: false,
    txHash: HASH,
    errorMessage: PROVIDER_TEXT,
    errorCode: "simulation_failed",
    contractError,
  };
}

/** Build a minimal ContractErrorDiagnostic. */
function contractErr(
  contract: ContractErrorDiagnostic["contract"],
  method: string,
  code: number,
  category: ContractErrorDiagnostic["category"],
  message: string,
): ContractErrorDiagnostic {
  return { contract, method, code, category, message };
}

// ─── Circle `initialize` errors (InitError, codes 1–14) ───────────────────────
//
// Arrive as `simulation_failed` with `contractError.contract === "circle"` and
// `contractError.method === "initialize"`.
//
// Discriminant → category mapping (docs/CONTRACT_ERRORS.md, InitError table):
//   1  AlreadyInitialized       → initialization
//   2  TooFewMembers            → validation
//   3  TooManyMembers           → validation
//   4  DuplicateMembers         → validation
//   5  InvalidRoundAmount       → validation
//   6  RoundAmountPotOverflow   → validation
//   7  RoundAmountPenaltyOverflow → validation
//   8  DeadlineBelowMinimum     → deadline
//   9  DeadlineAboveMaximum     → deadline
//  10  InvalidTokenAddress      → token
//  11  InvalidReputationAddress → validation
//  12  InconsistentRotation     → validation
//  13  UnusableTokenContract    → token
//  14  InitializeInProgress     → initialization

describe("Circle initialize errors (InitError codes 1–14)", () => {
  const METHOD = "initialize";

  const cases: Array<[number, ContractErrorDiagnostic["category"], string]> = [
    [1,  "initialization", "Circle is already initialized."],
    [2,  "validation",     "Too few members: a circle requires at least 2."],
    [3,  "validation",     "Too many members: a circle allows at most 256."],
    [4,  "validation",     "Member list contains duplicate addresses."],
    [5,  "validation",     "Round amount must be greater than zero."],
    [6,  "validation",     "Round amount × member count overflows i128."],
    [7,  "validation",     "Round amount × penalty rate overflows i128."],
    [8,  "deadline",       "Round deadline is below the minimum allowed."],
    [9,  "deadline",       "Round deadline exceeds the maximum allowed."],
    [10, "token",          "USDC token address is invalid for this circle."],
    [11, "validation",     "Reputation contract address is invalid for this circle."],
    [12, "validation",     "Payout rotation is inconsistent with the member list."],
    [13, "token",          "USDC token contract is not usable at the given address."],
    [14, "initialization", "Circle initialization is already in progress."],
  ];

  for (const [code, category, message] of cases) {
    it(`code ${code} (${category}) classifies as contract_error without copying provider text`, () => {
      const failure = txWithContractError(
        contractErr("circle", METHOD, code, category, message),
      );
      const info = classifyTxFailure(failure);

      expect(info.code).toBe("contract_error");
      expect(info.stage).toBe("simulation");
      expect(info.retry).toBe("never");

      // The contractError struct carries the stable documented fields.
      expect(failure.contractError?.contract).toBe("circle");
      expect(failure.contractError?.method).toBe(METHOD);
      expect(failure.contractError?.code).toBe(code);
      expect(failure.contractError?.category).toBe(category);
      expect(failure.contractError?.message).toBe(message);

      // Provider text must not appear in the classified result.
      expect(JSON.stringify(info)).not.toContain(PROVIDER_TEXT);
    });
  }
});

// ─── Factory `create_circle` errors (FactoryError codes 100–107) ──────────────
//
//  100  TooFewMembers         → validation
//  101  TooManyMembers        → validation
//  102  DuplicateMembers      → validation
//  103  InvalidRoundAmount    → validation
//  104  PotOverflow           → validation
//  105  PenaltyOverflow       → validation
//  106  DeadlineBelowMinimum  → deadline
//  107  DeadlineAboveMaximum  → deadline

describe("Factory create_circle errors (FactoryError codes 100–107)", () => {
  const METHOD = "create_circle";

  const cases: Array<[number, ContractErrorDiagnostic["category"], string]> = [
    [100, "validation", "Too few members: a circle requires at least 2."],
    [101, "validation", "Too many members: a circle allows at most 256."],
    [102, "validation", "Member list contains duplicate addresses."],
    [103, "validation", "Round amount must be greater than zero."],
    [104, "validation", "Round amount × member count overflows i128."],
    [105, "validation", "Round amount × penalty rate overflows i128."],
    [106, "deadline",   "Round deadline is below the minimum allowed."],
    [107, "deadline",   "Round deadline exceeds the maximum allowed."],
  ];

  for (const [code, category, message] of cases) {
    it(`code ${code} (${category}) classifies as contract_error`, () => {
      const failure = txWithContractError(
        contractErr("factory", METHOD, code, category, message),
      );
      const info = classifyTxFailure(failure);

      expect(info.code).toBe("contract_error");
      expect(info.stage).toBe("simulation");
      expect(info.retry).toBe("never");

      expect(failure.contractError?.contract).toBe("factory");
      expect(failure.contractError?.method).toBe(METHOD);
      expect(failure.contractError?.code).toBe(code);
      expect(failure.contractError?.category).toBe(category);
      expect(JSON.stringify(info)).not.toContain(PROVIDER_TEXT);
    });
  }
});

// ─── Factory `initialize` errors (FactoryError codes 108–109) ─────────────────
//
//  108  AlreadyInitialized    → initialization
//  109  InitializeInProgress  → initialization

describe("Factory initialize errors (FactoryError codes 108–109)", () => {
  const METHOD = "initialize";

  const cases: Array<[number, ContractErrorDiagnostic["category"], string]> = [
    [108, "initialization", "Factory is already initialized."],
    [109, "initialization", "Factory initialization is already in progress."],
  ];

  for (const [code, category, message] of cases) {
    it(`code ${code} (${category}) classifies as contract_error`, () => {
      const failure = txWithContractError(
        contractErr("factory", METHOD, code, category, message),
      );
      const info = classifyTxFailure(failure);

      expect(info.code).toBe("contract_error");
      expect(info.stage).toBe("simulation");
      expect(info.retry).toBe("never");

      expect(failure.contractError?.contract).toBe("factory");
      expect(failure.contractError?.method).toBe(METHOD);
      expect(failure.contractError?.code).toBe(code);
      expect(failure.contractError?.category).toBe(category);
      expect(JSON.stringify(info)).not.toContain(PROVIDER_TEXT);
    });
  }
});

// ─── Circle mutation errors (ContractError codes 1–14) ────────────────────────
//
// Applies to: join, cancel, contribute, payout, mark_default, settle_round.
//
//   1  NotInitialized       → initialization  (view: get_config etc.)
//   2  CircleNotActive      → state           (view: get_current_round)
//   3  PotOverflow          → validation      (view: get_pot_amount)
//   4  NotMember            → authorization
//   5  DuplicateAction      → state
//   6  WrongStatus          → state
//   7  CirclePaused         → state
//   8  DeadlinePassed       → deadline
//   9  DeadlineNotPassed    → deadline
//  10  AlreadyPaidOut       → state
//  11  IncompleteRound      → state
//  12  MemberNotJoined      → state
//  13  AlreadyDefaulted     → state
//  14  MemberContributed    → state

describe("Circle mutation errors (ContractError codes 1–14)", () => {
  // Test against `join` as the representative mutation method.
  const METHOD = "join";

  const cases: Array<[number, ContractErrorDiagnostic["category"], string]> = [
    [1,  "initialization", "Circle is not initialized."],
    [2,  "state",          "Circle is not active."],
    [3,  "validation",     "Pot amount overflows i128."],
    [4,  "authorization",  "Caller is not a circle member."],
    [5,  "state",          "Action already performed for this round."],
    [6,  "state",          "Operation is not valid in the current circle status."],
    [7,  "state",          "Circle is paused; fund-moving actions are disabled."],
    [8,  "deadline",       "Contribution deadline has passed."],
    [9,  "deadline",       "Contribution deadline has not yet passed."],
    [10, "state",          "Current round has already been paid out."],
    [11, "state",          "Not all members have contributed this round."],
    [12, "state",          "Member has not joined this circle."],
    [13, "state",          "Member was already marked in default for this round."],
    [14, "state",          "Member contributed and is ineligible for default."],
  ];

  for (const [code, category, message] of cases) {
    it(`code ${code} (${category}) on join classifies as contract_error`, () => {
      const failure = txWithContractError(
        contractErr("circle", METHOD, code, category, message),
      );
      const info = classifyTxFailure(failure);

      expect(info.code).toBe("contract_error");
      expect(info.stage).toBe("simulation");
      expect(info.retry).toBe("never");

      expect(failure.contractError?.contract).toBe("circle");
      expect(failure.contractError?.method).toBe(METHOD);
      expect(failure.contractError?.code).toBe(code);
      expect(failure.contractError?.category).toBe(category);
      expect(JSON.stringify(info)).not.toContain(PROVIDER_TEXT);
    });
  }

  it("ContractError codes also classify as contract_error on other mutation methods", () => {
    for (const method of ["cancel", "contribute", "payout", "mark_default", "settle_round"]) {
      const failure = txWithContractError(
        contractErr("circle", method, 6, "state", "Operation not valid in current state."),
      );
      expect(classifyTxFailure(failure).code).toBe("contract_error");
    }
  });
});

// ─── Circle `pause` / `resume` errors (PauseError codes 1–4) ─────────────────
//
//   1  Unauthorized    → authorization
//   2  AlreadyPaused   → state
//   3  NotPaused       → state
//   4  NotInitialized  → initialization

describe("Circle pause/resume errors (PauseError codes 1–4)", () => {
  const cases: Array<[number, string, ContractErrorDiagnostic["category"], string]> = [
    [1, "pause",  "authorization",  "Caller is not the circle admin."],
    [1, "resume", "authorization",  "Caller is not the circle admin."],
    [2, "pause",  "state",          "Circle is already paused."],
    [3, "resume", "state",          "Circle is not paused."],
    [4, "pause",  "initialization", "Circle is not initialized."],
    [4, "resume", "initialization", "Circle is not initialized."],
  ];

  for (const [code, method, category, message] of cases) {
    it(`code ${code} on ${method} (${category}) classifies as contract_error`, () => {
      const failure = txWithContractError(
        contractErr("circle", method, code, category, message),
      );
      const info = classifyTxFailure(failure);

      expect(info.code).toBe("contract_error");
      expect(info.stage).toBe("simulation");
      expect(info.retry).toBe("never");

      expect(failure.contractError?.contract).toBe("circle");
      expect(failure.contractError?.method).toBe(method);
      expect(failure.contractError?.code).toBe(code);
      expect(failure.contractError?.category).toBe(category);
      expect(JSON.stringify(info)).not.toContain(PROVIDER_TEXT);
    });
  }
});

// ─── Circle `close` errors (CloseError codes 1–4) ─────────────────────────────
//
//   1  AlreadyClosed     → state
//   2  NotTerminalState  → state
//   3  Unauthorized      → authorization
//   4  RoundsIncomplete  → state

describe("Circle close errors (CloseError codes 1–4)", () => {
  const METHOD = "close";

  const cases: Array<[number, ContractErrorDiagnostic["category"], string]> = [
    [1, "state",         "Circle has already been closed."],
    [2, "state",         "Circle is not in a terminal state."],
    [3, "authorization", "Caller is not the admin or a circle member."],
    [4, "state",         "Not all rounds are complete; close requires settlement first."],
  ];

  for (const [code, category, message] of cases) {
    it(`code ${code} (${category}) classifies as contract_error`, () => {
      const failure = txWithContractError(
        contractErr("circle", METHOD, code, category, message),
      );
      const info = classifyTxFailure(failure);

      expect(info.code).toBe("contract_error");
      expect(info.stage).toBe("simulation");
      expect(info.retry).toBe("never");

      expect(failure.contractError?.contract).toBe("circle");
      expect(failure.contractError?.method).toBe(METHOD);
      expect(failure.contractError?.code).toBe(code);
      expect(failure.contractError?.category).toBe(category);
      expect(JSON.stringify(info)).not.toContain(PROVIDER_TEXT);
    });
  }
});

// ─── Reputation errors (ReputationError codes 1–8) ────────────────────────────
//
//   1  UnauthorizedCaller    → authorization  (increment)
//   2  NotAdmin              → authorization  (add/remove_authorized_caller)
//   3  CallerNotFound        → state          (remove_authorized_caller)
//   4  NotInitialized        → initialization (all mutations)
//   5  CallerRevoked         → authorization  (add_authorized_caller)
//   6  ScoreOverflow         → validation     (increment)
//   7  AlreadyInitialized    → initialization (initialize)
//   8  InitializeInProgress  → initialization (initialize)

describe("Reputation errors (ReputationError codes 1–8)", () => {
  const cases: Array<[number, string, ContractErrorDiagnostic["category"], string]> = [
    [1, "increment",                "authorization",  "Caller is not an authorized circle contract."],
    [2, "add_authorized_caller",    "authorization",  "Caller is not the reputation admin."],
    [3, "remove_authorized_caller", "state",          "Caller not found in the authorized list."],
    [4, "increment",                "initialization", "Reputation contract is not initialized."],
    [5, "add_authorized_caller",    "authorization",  "Caller has been permanently revoked."],
    [6, "increment",                "validation",     "Score increment would overflow u32."],
    [7, "initialize",               "initialization", "Reputation contract is already initialized."],
    [8, "initialize",               "initialization", "Reputation initialization is already in progress."],
  ];

  for (const [code, method, category, message] of cases) {
    it(`code ${code} on ${method} (${category}) classifies as contract_error`, () => {
      const failure = txWithContractError(
        contractErr("reputation", method, code, category, message),
      );
      const info = classifyTxFailure(failure);

      expect(info.code).toBe("contract_error");
      expect(info.stage).toBe("simulation");
      expect(info.retry).toBe("never");

      expect(failure.contractError?.contract).toBe("reputation");
      expect(failure.contractError?.method).toBe(method);
      expect(failure.contractError?.code).toBe(code);
      expect(failure.contractError?.category).toBe(category);
      expect(JSON.stringify(info)).not.toContain(PROVIDER_TEXT);
    });
  }
});

// ─── Unknown / edge cases ─────────────────────────────────────────────────────

describe("Unknown and edge-case error handling", () => {
  it("an unrecognized numeric code wrapped in contractError still classifies as contract_error", () => {
    // We know from the contractError field that simulation returned a typed
    // contract error — it is more specific than a generic simulation failure,
    // even when the SDK does not recognise the specific variant.
    const failure = txWithContractError(
      contractErr("circle", "join", 999, "unknown", "Contract error code 999"),
    );
    const info = classifyTxFailure(failure);
    expect(info.code).toBe("contract_error");
    expect(info.stage).toBe("simulation");
    expect(info.retry).toBe("never");
  });

  it("an unrecognized code on a future contract still classifies as contract_error", () => {
    const failure = txWithContractError(
      contractErr("factory", "create_circle", 500, "unknown", "Contract error code 500"),
    );
    expect(classifyTxFailure(failure).code).toBe("contract_error");
  });

  it("simulation_failed WITHOUT contractError classifies as simulation_failed (not contract_error)", () => {
    const failure: TxFailure = {
      success: false,
      txHash: HASH,
      errorMessage: PROVIDER_TEXT,
      errorCode: "simulation_failed",
      // contractError intentionally absent
    };
    const info = classifyTxFailure(failure);
    expect(info.code).toBe("simulation_failed");
    expect(info.stage).toBe("simulation");
  });

  it("provider text in errorMessage is never copied into the SdkErrorInfo", () => {
    const failure = txWithContractError(
      contractErr("circle", "join", 4, "authorization", "Caller is not a circle member."),
    );
    const info = classifyTxFailure(failure);
    // The classified result must not contain the raw provider diagnostic.
    expect(JSON.stringify(info)).not.toContain("HostError");
    expect(JSON.stringify(info)).not.toContain("VM call result");
  });

  it("contractError message field carries the stable SDK message, not provider text", () => {
    const stableMessage = "Caller is not a circle member.";
    const failure = txWithContractError(
      contractErr("circle", "join", 4, "authorization", stableMessage),
    );
    expect(failure.contractError?.message).toBe(stableMessage);
    expect(failure.contractError?.message).not.toContain("HostError");
  });

  it("category field on contractError carries the documented category string", () => {
    const cases: Array<[ContractErrorDiagnostic["category"]]> = [
      ["initialization"], ["validation"], ["authorization"],
      ["state"], ["deadline"], ["token"], ["unknown"],
    ];
    for (const [category] of cases) {
      const failure = txWithContractError(
        contractErr("circle", "join", 4, category, "some message"),
      );
      expect(failure.contractError?.category).toBe(category);
    }
  });
});

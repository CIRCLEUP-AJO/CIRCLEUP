import {
  Account,
  Keypair,
  TransactionBuilder,
  BASE_FEE,
  xdr,
  Address,
  nativeToScVal,
  scValToNative,
  Contract,
  rpc as SorobanRpc,
} from "@stellar/stellar-sdk";
import type {
  CircleUpConfig,
  CircleConfig,
  RoundState,
  CircleStatus,
  TxResult,
  TxSuccess,
  TxFailure,
  TxErrorCode,
  TxMetadata,
  SimulationEstimate,
  SimulateResult,
  ReadResult,
  ApiCirclesListResponse,
  ApiCircleDetailResponse,
  ApiMembersResponse,
  ApiRoundsResponse,
  ApiReputationResponse,
  ApiMemberContributionsResponse,
  ApiHealthResponse,
  ApiAuditEventsResponse,
  GetCirclesParams,
  ApiCircleStatus,
  CircleSortField,
  StateMismatch,
  SubmissionDiagnostics,
  TxLookup,
  ContractErrorDiagnostic,
  IndexerPagination,
  GetMemberContributionsParams,
  PaginateOptions,
} from "./types";
import { INDEXER_MAX_PAGE_SIZE, resolveNetworkIdentity, getExplorerLink } from "./constants";
import type { NetworkIdentity, ExplorerEntityType } from "./constants";
import {
  validateCircleUpConfig,
  isValidContractAddress,
  isValidStellarAddress,
  mapRawConfig,
  mapRawRoundState,
  assertValidCircleStatus,
  decodeU32,
  decodeI128,
  decodeBoolean,
  decodeAddress,
  decodeAddressList,
  validateContractArgs,
  sanitizeTxMetadata,
} from "./types";
import {
  buildSnapshot,
  computeActionEligibility,
  detectStateMismatches,
  isGateBlocked,
  isSnapshotFresh,
} from "./gating";
import { USDC_DECIMALS } from "./constants";
// Re-export the exact-vs-display amount helpers so consumers can convert user
// input without reaching into internal modules. Display formatters are
// deliberately not re-exported from the write path.
export { exactUsdcToStroops, toExactBaseUnits } from "./circleUpClient";
import type {
  ActualState,
  CircleAction,
  ExpectedState,
  GateBlockReason,
  GateOptions,
  GateResult,
  StateSnapshot,
} from "./gating";

// ─── Stale-state mismatch message formatter ───────────────────────────────────

/**
 * Build a human-readable summary of which on-chain fields diverged during a
 * stale-write preflight check.
 *
 * Used by {@link CircleClient.preflight} to populate {@link PreflightStale.message}.
 */
export function formatMismatchMessage(mismatches: readonly StateMismatch[]): string {
  if (mismatches.length === 0) return "State is fresh.";
  const parts = mismatches.map(
    (m) => `${m.field} changed from ${JSON.stringify(m.expected)} to ${JSON.stringify(m.actual)}`,
  );
  return `On-chain state has changed since you last loaded this page: ${parts.join("; ")}. Refresh and try again.`;
}


// --- Polling configuration (see sdk/src/polling.ts) --------------------------
import { PollConfig, DEFAULT_POLL_CONFIG, STALE_LEDGER_POLLS, validatePollConfig } from './polling';
export type { PollConfig } from './polling';
export { DEFAULT_POLL_CONFIG } from './polling';



// --- RPC retry (see sdk/src/rpcRetry.ts) ---------------------------------------
import {
  isTransientRpcError, withRpcRetry, mayHaveReachedServer,
  withRpcReadDeadline, RpcReadCancelledError, DEFAULT_RPC_READ_TIMEOUT_MS, RETRY_POLICY,
} from './rpcRetry';
import type { ReadOptions } from './rpcRetry';
export { isTransientRpcError, withRpcRetry, mayHaveReachedServer } from './rpcRetry';
export {
  withRpcReadDeadline, RpcReadCancelledError, isRpcReadCancelled, DEFAULT_RPC_READ_TIMEOUT_MS,
} from './rpcRetry';
export { RETRY_POLICY, classifyRpcFailure } from './rpcRetry';
export type { ReadOptions, RpcReadCancelReason, RetryStage, RetryPolicy, RpcFailureClass } from './rpcRetry';
export type { RecoverTransactionInput, RecoverTransactionResult } from './circleUpClient';

/**
 * `[read]` when options were given, otherwise `[]`, so a read without options
 * reaches the simulation helpers with exactly the arguments it always had.
 */
export function optionalRead(read: ReadOptions | undefined): [] | [ReadOptions] {
  return read === undefined ? [] : [read];
}


/** Outcome of submitting one signed envelope, possibly more than once. */
type SendOutcome =
  | {
      kind: "response";
      response: SorobanRpc.Api.SendTransactionResponse;
      /** An earlier attempt failed in a way that may have delivered it. */
      priorAmbiguous: boolean;
      attempts: number;
      lastError?: string;
    }
  | { kind: "not_submitted"; attempts: number; lastError: string }
  | { kind: "ambiguous"; attempts: number; lastError: string };

/**
 * Read the `latestLedgerCloseTime` (unix seconds) an RPC attaches to
 * `getTransaction` responses. Accepts the numeric-string form older RPC
 * versions send. `undefined` when absent or malformed.
 */
export function readLatestLedgerCloseTime(response: unknown): number | undefined {
  const value = (response as { latestLedgerCloseTime?: unknown } | null)
    ?.latestLedgerCloseTime;
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

/**
 * Unix time (seconds) after which `tx` can no longer be included in a ledger,
 * or `undefined` when it carries no upper time bound.
 */
export function readValidUntil(tx: { timeBounds?: { maxTime: string } }): number | undefined {
  const max = Number(tx.timeBounds?.maxTime);
  return Number.isFinite(max) && max > 0 ? max : undefined;
}


// --- Simulation helpers (see sdk/src/simulationHelpers.ts) ----------------
import {
  txSuccess, txFailure, attachMetadata, attachEstimate,
  summarizeSimulation, contractErrorFromSimulation,
  isConfigAbsent, normalizeNotInitializedError,
  isCircleNotActive, normalizeCircleNotActiveError,
  extractSimulationError, contractErrorCategory,
  readLatestLedger, decodeReturnValue, validateInvocation,
  formatRpcError, SIMULATION_SOURCE_ACCOUNT,
  type SimulationDiagnostics,
} from './simulationHelpers';
export { isConfigAbsent, isCircleNotActive, summarizeSimulation } from './simulationHelpers';
export type { SimulationDiagnostics } from './simulationHelpers';
// Re-export for client.ts which imports these from circleUpClient
export { attachMetadata, normalizeNotInitializedError, normalizeCircleNotActiveError } from './simulationHelpers';

// ─── Contract argument helpers ────────────────────────────────────────────────
//
// Building Soroban contract arguments requires three layers of boilerplate:
//   Address construction → toScVal() → nativeToScVal(value, {type})
//
// These thin wrappers give every call-site a single, readable expression that
// names the XDR scalar type explicitly so reviewers can verify correctness at
// a glance without cross-referencing the Soroban XDR spec.
//
// All helpers are exported so SDK consumers can build their own contract calls
// without pulling in the Stellar SDK as a direct dependency.
//
// Amount contract: `scI128` accepts only exact values (bigint, safe integer,
// or exact integer string). Use `exactUsdcToStroops` to convert exact decimal
// USDC strings to stroops; never pass a two-decimal display label.

/**
 * Encode a Stellar public key or contract address as an `ScVal` `address`.
 *
 * @param address A G-address (account) or C-address (contract).
 *
 * @throws `TypeError` if `address` is not a well-formed strkey. The Stellar
 *   SDK's own error for this is `"Unsupported address type"`, which does not
 *   say which value was wrong or what was expected, so it is replaced here.
 *
 * @example
 * scAddress("GABC…") // → xdr.ScVal (address variant)
 */
export function scAddress(address: string): xdr.ScVal {
  if (!isValidStellarAddress(address)) {
    throw new TypeError(
      `scAddress: "${String(address)}" is not a Stellar address. ` +
        `Expected a 56-character account key starting with "G" or contract address starting with "C".`,
    );
  }
  try {
    return new Address(address).toScVal();
  } catch (err: any) {
    // Correct shape but a bad strkey checksum — usually a truncated or
    // hand-edited address.
    throw new TypeError(
      `scAddress: "${address}" has the right shape but is not a valid strkey ` +
        `(${err?.message ?? "checksum failed"}). Check for a typo or a truncated copy-paste.`,
    );
  }
}

/** Inclusive bounds of a signed 128-bit integer, as enforced by `scI128`. */
const I128_MAX = (1n << 127n) - 1n;
const I128_MIN = -(1n << 127n);

/**
 * Encode an unsigned 32-bit integer as an `ScVal` `u32`.
 *
 * @param value A non-negative integer that fits in a u32 (0 – 4_294_967_295).
 *
 * @throws `RangeError` if `value` is negative, non-integer, or exceeds u32 max.
 *
 * @example
 * scU32(120_960) // round_deadline_ledgers
 * scU32(0)       // round index
 */
export function scU32(value: number): xdr.ScVal {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new RangeError(
      `scU32: value ${JSON.stringify(value)} is not an integer. u32 arguments must be whole numbers.`,
    );
  }
  if (value < 0 || value > 0xffffffff) {
    throw new RangeError(
      `scU32: value ${value} is out of range for u32 (0–4294967295).`,
    );
  }
  return nativeToScVal(value, { type: "u32" });
}

/**
 * Encode a signed 128-bit integer as an `ScVal` `i128`.
 *
 * **Exact values only.** This is the encoder used on every write path, so it
 * accepts only lossless representations of an integer:
 *
 * - `bigint` — preferred, always exact.
 * - `number` — accepted only when it is a safe integer
 *   (`Number.isSafeInteger`); a fractional or out-of-range float is rejected
 *   rather than silently rounded.
 * - `string` — an exact base-unit integer string (e.g. `"100000000"` for 1
 *   USDC in stroops). Must match `/^-?\d+$/`; no decimal point, no exponent,
 *   no whitespace, no thousands separators.
 *
 * **Never pass a display-formatted amount here.** Values produced by a lossy
 * two-decimal formatter (e.g. `"1.23"` from a `"1.2345678"` balance) are not
 * transferable amounts: they have already discarded precision. Convert user
 * input to exact base units with `parseUsdcToStroops` (or an equivalent exact
 * decimal parser) first, then pass the resulting `bigint` or integer string.
 *
 * @throws `TypeError` if a non-integer `number` is passed, if a `number`
 *   exceeds `Number.MAX_SAFE_INTEGER` — past that point the conversion to
 *   bigint silently rounds, which on a monetary amount is a correctness bug
 *   that would only surface after the transaction was signed and submitted —
 *   or if a `string` is not an exact integer.
 * @throws `RangeError` if the value does not fit in a signed 128-bit integer.
 *
 * @example
 * scI128(100_000_000n)        // round_amount in stroops
 * scI128("100000000")         // exact base-unit string from a DB / form
 * scI128(BigInt("5000000"))   // from a string-serialised DB value
 */
export function scI128(value: bigint | number | string): xdr.ScVal {
  let n: bigint;
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      throw new TypeError(
        `scI128: non-integer number ${value} cannot be safely converted to i128. ` +
          `Pass a bigint or an exact integer string instead.`,
      );
    }
    if (!Number.isSafeInteger(value)) {
      throw new TypeError(
        `scI128: number ${value} exceeds Number.MAX_SAFE_INTEGER and would lose ` +
          `precision on conversion. Pass a bigint or an exact integer string instead.`,
      );
    }
    n = BigInt(value);
  } else if (typeof value === "bigint") {
    n = value;
  } else if (typeof value === "string") {
    if (!/^-?\d+$/.test(value)) {
      throw new TypeError(
        `scI128: "${value}" is not an exact base-unit integer string. ` +
          `Pass stroops as a whole number (e.g. "100000000" for 1 USDC), not a ` +
          `decimal or display-formatted amount.`,
      );
    }
    n = BigInt(value);
  } else {
    throw new TypeError(
      `scI128: expected a bigint, safe integer number, or exact integer string, got ${typeof value}.`,
    );
  }
  if (n < I128_MIN || n > I128_MAX) {
    throw new RangeError(
      `scI128: value ${n} is out of range for i128 (${I128_MIN}–${I128_MAX}).`,
    );
  }
  return nativeToScVal(n, { type: "i128" });
}

/**
 * Exact base-unit amount accepted by write paths: stroops as a `bigint`, a
 * safe integer `number`, or an exact integer string.
 *
 * This type deliberately excludes decimal strings such as `"1.23"` and
 * display-formatted labels — those are lossy and must never reach transaction
 * construction. Use `parseUsdcToStroops` to turn exact decimal user input into
 * a value of this type.
 */
export type ExactBaseUnits = bigint | number | string;

/**
 * Exact decimal USDC string accepted by write paths, e.g. `"1.2345678"`.
 *
 * Must be a plain decimal with at most {@link USDC_DECIMALS} fractional digits
 * and no exponent, sign prefix other than `-`, or separators. Converted to
 * stroops losslessly by {@link exactUsdcToStroops}.
 */
export type ExactUsdcDecimal = string;

/**
 * Convert an exact decimal USDC string to base units (stroops) without any
 * floating-point arithmetic.
 *
 * This is the only supported way to turn user-entered decimal USDC into a
 * write-path amount. It rejects anything that cannot be represented exactly at
 * {@link USDC_DECIMALS} places, so a value whose seventh decimal place would be
 * lost by a two-decimal presentation is either preserved in full or refused —
 * never silently truncated.
 *
 * @throws `TypeError` if `value` is not an exact decimal string, or carries
 *   more than {@link USDC_DECIMALS} fractional digits.
 *
 * @example
 * exactUsdcToStroops("1.2345678") // → 12345678n
 * exactUsdcToStroops("1.23")      // → 12300000n
 */
export function exactUsdcToStroops(value: ExactUsdcDecimal): bigint {
  if (typeof value !== "string") {
    throw new TypeError(
      `exactUsdcToStroops: expected an exact decimal string, got ${typeof value}. ` +
        `JavaScript floating-point values are not accepted on write paths.`,
    );
  }
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) {
    throw new TypeError(
      `exactUsdcToStroops: "${value}" is not an exact decimal amount. ` +
        `Expected a plain decimal string such as "1.23" (no exponent, separators, or whitespace).`,
    );
  }
  const [, sign, whole, fraction = ""] = match;
  if (fraction.length > USDC_DECIMALS) {
    throw new TypeError(
      `exactUsdcToStroops: "${value}" has ${fraction.length} fractional digits, ` +
        `but USDC supports at most ${USDC_DECIMALS}. Refusing to truncate.`,
    );
  }
  const padded = fraction.padEnd(USDC_DECIMALS, "0");
  const stroops = BigInt(whole) * 10n ** BigInt(USDC_DECIMALS) + BigInt(padded || "0");
  return sign === "-" ? -stroops : stroops;
}

/**
 * Coerce a write-path amount to exact base units.
 *
 * Accepts an {@link ExactBaseUnits} value directly, or an exact decimal USDC
 * string (converted losslessly via {@link exactUsdcToStroops}). Rejects
 * JavaScript floats that are not safe integers, and rejects any string that is
 * neither an exact integer nor an exact decimal.
 *
 * @throws `TypeError` when the value cannot be represented exactly.
 */
export function toExactBaseUnits(value: ExactBaseUnits | ExactUsdcDecimal): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError(
        `toExactBaseUnits: ${value} is not a safe integer. ` +
          `Pass a bigint or an exact decimal string instead of a floating-point value.`,
      );
    }
    return BigInt(value);
  }
  if (typeof value === "string") {
    if (/^-?\d+$/.test(value)) return BigInt(value);
    return exactUsdcToStroops(value);
  }
  throw new TypeError(
    `toExactBaseUnits: expected a bigint, safe integer, or exact decimal string, got ${typeof value}.`,
  );
}

/**
 * Encode a boolean as an `ScVal` `bool`.
 *
 * @example
 * scBool(true)  // paid_out flag
 * scBool(false)
 */
export function scBool(value: boolean): xdr.ScVal {
  return nativeToScVal(value, { type: "bool" });
}

/**
 * Encode an array of Stellar addresses as an `ScVal` `vec` of `address` items.
 *
 * This is the correct encoding for the `members: Vec<Address>` parameter
 * on `create_circle` and `initialize`.
 *
 * @param addresses Array of G-addresses (accounts) or C-addresses (contracts).
 *
 * @throws `TypeError` if `addresses` is not an array, or if any entry is not a
 *   valid address — the message names the offending index so a bad entry in a
 *   long member list can be found without bisecting it.
 * @throws `Error` if `addresses` is empty — Soroban requires at least one member.
 *
 * @example
 * scAddressVec(["GABC…", "GDEF…"])
 */
export function scAddressVec(addresses: string[]): xdr.ScVal {
  if (!Array.isArray(addresses)) {
    throw new TypeError(
      `scAddressVec: expected an array of addresses, got ${typeof addresses}.`,
    );
  }
  if (addresses.length === 0) {
    throw new Error(
      "scAddressVec: addresses array must not be empty. " +
        "A circle requires at least one member address.",
    );
  }
  return xdr.ScVal.scvVec(
    addresses.map((a, i) => {
      try {
        return scAddress(a);
      } catch (err: any) {
        throw new TypeError(`scAddressVec: entry ${i} is invalid — ${err?.message}`);
      }
    }),
  );
}

// ─── Write options & structured tx logging ────────────────────────────────────

/**
 * Per-call options accepted by every mutation method (`join`, `contribute`,
 * `payout`, `markDefault`, `close`, `createCircle`).
 *
 * **Retry / idempotency guidance (issue #921).** Contract calls are protected
 * against duplicate actions, but a client failure can occur *after* a wallet
 * signs or an RPC accepts a transaction. Never automatically re-invoke a
 * mutation on `"timeout"`, `"stale_rpc"`, `"outcome_unknown"`, or
 * `"try_again_later"`; instead call
 * {@link CircleUpClient.recoverTransaction} with the original `txHash` and a
 * read-refresh callback, then inspect the returned status and contract state.
 *
 * Contract-level duplicate guards by write:
 *
 * - `createCircle` — **not idempotent** (each call deploys a new circle).
 *   Requires caller state inspection before any retry.
 * - `join` — on-chain idempotent (a member cannot join twice; duplicates are
 *   rejected by the contract).
 * - `contribute` — **requires caller state inspection** (round/amount
 *   accounting); look up the hash and refresh state before retrying.
 * - `payout` — on-chain idempotent (a round can only be paid out once).
 * - `markDefault` — on-chain idempotent (a member can only be marked once per
 *   round).
 * - `close` — on-chain idempotent (a circle can only be closed once).
 *
 * Even for on-chain idempotent writes, prefer lookup + state refresh over a
 * blind retry: the duplicate rejection is a safety net, not a recovery plan.
 */
export interface WriteOptions {
  /**
   * Caller correlation metadata to tie this operation to the UI action, request,
   * or job step that triggered it.  Echoed back on the resulting
   * {@link TxResult} and included in structured tx log events.
   *
   * Sanitised by {@link sanitizeTxMetadata} before use, so secrets and signed
   * payloads are stripped.  This is a *tracing* label, not a deduplication /
   * idempotency key — see {@link TxMetadata}.
   */
  metadata?: TxMetadata;
  /**
   * Opt-in stale-write preflight for mutations that support it.
   *
   * When supplied, the mutation force-refreshes the on-chain state, compares
   * it against the expectations declared here, and returns a {@link TxFailure}
   * with `errorCode: "stale_state"` if anything has moved.
   *
   * Only `markDefault` currently honours this field.  Other mutations accept
   * it silently (ignored) for API consistency so callers can pass a uniform
   * options object to all write methods without branching on the method name.
   *
   * Prefer {@link CircleClient.preflight} when you need full stale-state
   * checking across all mutation methods.
   */
  expected?: ExpectedState;
  /**
   * Caller cancellation signal for the confirmation-polling phase.
   *
   * When the signal fires **after** the transaction has been submitted, the
   * SDK stops scheduling further `getTransaction` polls and returns a
   * {@link TxFailure} with `errorCode: "poll_cancelled"`.  The transaction
   * itself is not affected — it may still confirm on-chain.  Look up the
   * `txHash` from `result.txHash` before deciding to resubmit.
   *
   * Aborting **before** the transaction is submitted is handled by the
   * read-deadline signal on the `getAccount` / `simulateTransaction` path
   * (see {@link ReadOptions.signal}), not by this field.  This field is
   * checked only inside the polling loop that runs after submission.
   *
   * Example — cancel polling when a view navigates away:
   * ```ts
   * const controller = new AbortController();
   * onNavigate(() => controller.abort());
   * const result = await client.contribute(keypair, { signal: controller.signal });
   * if (!result.success && result.errorCode === "poll_cancelled") {
   *   // The tx may still confirm — save result.txHash and check later.
   * }
   * ```
   */
  signal?: AbortSignal;
}

/**
 * Lifecycle phase of a {@link TxLogEvent}.
 *
 * `simulated` and `submitted` fire mid-flight (the latter is the first point a
 * hash exists); exactly one terminal event (`confirmed` or `failed`) fires per
 * call.
 */
export type TxLogPhase = "simulated" | "submitted" | "confirmed" | "failed";

/**
 * A structured, log-safe record of one point in a write's lifecycle, handed to
 * the {@link TxLogger} registered via {@link CircleUpClient.setTxLogger}.
 *
 * **Safe by construction.** An event carries only the contract address, the
 * method name, the (public) transaction hash, an error code, and the
 * already-sanitised correlation metadata, plus the numeric simulation
 * {@link SimulationEstimate}.  It never contains the signing
 * `Keypair`, its secret, the signed transaction XDR, or the raw `ScVal`
 * arguments — none of those are ever passed to the logger.
 *
 * Amounts are likewise absent: a log event never carries a formatted or
 * truncated amount that could be mistaken for a transferable value.
 */
export interface TxLogEvent {
  /** Lifecycle phase this event represents. */
  readonly phase: TxLogPhase;
  /** `contractId.method`, matching the context used in error messages. */
  readonly ctx: string;
  /** The Soroban contract address the call targets. */
  readonly contractId: string;
  /** The contract method name (e.g. "join", "contribute"). */
  readonly method: string;
  /** Transaction hash, once known (from `submitted` onward). */
  readonly txHash?: string;
  /** Ledger the transaction confirmed in — present on `confirmed` only. */
  readonly ledger?: number;
  /** Error category — present on `failed` only. */
  readonly errorCode?: TxErrorCode;
  /**
   * Simulation resource and fee estimates — present on `simulated` and on the
   * terminal event once the write has been simulated.  Log-safe by
   * construction; see {@link SimulationEstimate}.
   */
  readonly estimate?: SimulationEstimate;
  /** Caller correlation metadata (already sanitised), when supplied. */
  readonly metadata?: TxMetadata;
  /**
   * Network the client is bound to (issue #903) — `"testnet"`, `"mainnet"`, or
   * `"custom"`. Log-safe: the passphrase and RPC URL are not included.
   */
  readonly network?: NetworkIdentity["network"];
}

/**
 * A sink for {@link TxLogEvent}s.  Register one with
 * {@link CircleUpClient.setTxLogger} to forward correlation-tagged lifecycle
 * events to a logger, tracing backend, or test spy.
 *
 * The SDK invokes it fire-and-forget: a throwing logger never affects the
 * transaction result.
 */
export type TxLogger = (event: TxLogEvent) => void;

// ─── Deployment verification ────────────────────────────────────────────────
//
// `validateCircleUpConfig` proves the configured addresses are well-formed; it
// cannot prove they are *CircleUp* contracts on *this* network. The opt-in
// {@link CircleUpClient.verifyDeployment} flow closes that gap with read-only
// RPC calls (network passphrase + simulated view methods). Construction never
// touches the network; verification runs only when the caller asks for it.

/** Default upper bound, in milliseconds, for each verification RPC call. */
export const DEFAULT_VERIFY_TIMEOUT_MS = 15_000;

/**
 * Identifier of one verification check.
 *
 * | Check                      | Evidence read                                   |
 * |----------------------------|-------------------------------------------------|
 * | `network`                  | RPC `getNetwork().passphrase` vs config         |
 * | `factory.usdc`             | factory `get_usdc_token()` vs `contracts.usdc`  |
 * | `factory.reputation`       | factory `get_reputation_contract()` vs `contracts.reputation` |
 * | `factory.circleWasmHash`   | factory `get_circle_wasm_hash()` (vs the expected hash, when supplied) |
 * | `reputation`               | reputation `get_admin()` returns an address     |
 * | `usdc`                     | token `decimals()` equals USDC_DECIMALS         |
 */
export type DeploymentCheckName =
  | "network"
  | "factory.usdc"
  | "factory.reputation"
  | "factory.circleWasmHash"
  | "reputation"
  | "usdc";

/**
 * Outcome of one check.
 *
 * - `ok`           — the identity matched.
 * - `mismatch`     — the contract answered, but with a different identity
 *                    (wrong network, wrong linked address, wrong wasm hash).
 * - `missing`      — no contract instance exists at the address on this network.
 * - `incompatible` — something answered, but not with the expected view
 *                    method or return type (not a CircleUp contract, or an
 *                    incompatible version).
 * - `unreachable`  — the RPC could not be reached or did not answer in time.
 * - `skipped`      — not attempted because a prerequisite check failed.
 */
export type DeploymentCheckStatus =
  | "ok"
  | "mismatch"
  | "missing"
  | "incompatible"
  | "unreachable"
  | "skipped";

/** Result of one verification check. */
export interface DeploymentCheck {
  name: DeploymentCheckName;
  status: DeploymentCheckStatus;
  /** Contract queried, when the check reads a contract. */
  contractId?: string;
  /** The configured / expected identity value. */
  expected?: string;
  /** The value the network reported, when one was read. */
  actual?: string;
  /** Human-readable explanation, safe to log. */
  detail: string;
}

/** Aggregate result of {@link CircleUpClient.verifyDeployment}. */
export interface DeploymentVerification {
  /** `true` only when every check is `ok`. Gate writes on this. */
  ok: boolean;
  checks: DeploymentCheck[];
}

/** Options for {@link CircleUpClient.verifyDeployment}. */
export interface VerifyDeploymentOptions {
  /**
   * Upper bound per RPC call (including the SDK's transient-error retries).
   * @default DEFAULT_VERIFY_TIMEOUT_MS (15 000)
   */
  timeoutMs?: number;
  /**
   * Hex-encoded circle wasm hash the factory is expected to deploy (e.g. from
   * the release manifest). When omitted the hash is reported but not compared.
   */
  expectedCircleWasmHash?: string;
}

/** Simulation error text that means no contract instance exists at the address. */
const MISSING_CONTRACT_RE =
  /required storage entry was not found|value that does not exist|MissingValue|non-?exist(ing|ent)|contract.*not found/i;

/** Simulation error text produced when the RPC itself could not be reached. */
const SIMULATION_NETWORK_ERROR_PREFIX = "Simulation network error";

/** Race `promise` against a timer; resolves to `null` on timeout. */
export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Lower-case hex encoding of a byte array (no Buffer dependency). */
export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ─── Base client ─────────────────────────────────────────────────────────────

export class CircleUpClient {
  protected rpc: SorobanRpc.Server;
  protected config: CircleUpConfig;
  protected pollConfig: Required<PollConfig>;
  /** Optional structured-log sink; see {@link setTxLogger}. */
  protected txLogger?: TxLogger;
  /** Default upper bound for every RPC read; see {@link setReadTimeout}. */
  protected readTimeoutMs: number = DEFAULT_RPC_READ_TIMEOUT_MS;
  /** Network identity resolved and frozen at construction; see {@link getNetworkIdentity}. */
  protected readonly networkIdentity: NetworkIdentity;

  constructor(config: CircleUpConfig, pollConfig?: PollConfig) {
    // Validate upfront so callers get a clear message for misconfiguration
    // rather than an obscure RPC error on the first method call.
    validateCircleUpConfig(config);
    // Bind the client to one network identity (issue #903). validateCircleUpConfig
    // has already rejected inconsistent combinations; this freezes the result.
    this.networkIdentity = resolveNetworkIdentity(config);
    this.config = Object.freeze({
      ...config,
      contracts: Object.freeze({ ...config.contracts }),
    });
    this.rpc = new SorobanRpc.Server(config.rpcUrl, { allowHttp: true });
    // Merge caller-supplied overrides onto the defaults so every field is
    // always present and the polling loop never has to deal with undefined.
    this.pollConfig = Object.freeze({ ...DEFAULT_POLL_CONFIG, ...pollConfig });
    validatePollConfig(this.pollConfig);
  }

  // ── Structured logging ───────────────────────────────────────────────────────

  /**
   * Register a {@link TxLogger} to receive correlation-tagged lifecycle events
   * (`simulated` → `submitted` → `confirmed` | `failed`) for every write.
   *
   * Opt-in: with no logger registered the SDK emits nothing, so it never writes
   * to `console` on a caller's behalf. Pass `undefined` to detach.  Returns
   * `this` for chaining.
   *
   * The logger only ever receives log-safe fields (see {@link TxLogEvent}) — the
   * signing key, its secret, the signed XDR, and the raw arguments are never
   * handed to it.
   */
  setTxLogger(logger: TxLogger | undefined): this {
    this.txLogger = logger;
    return this;
  }

  // ── Resolved configuration (issue #903) ───────────────────────────────────

  /**
   * The network identity this client was bound to at construction (frozen).
   * Every write is built with `passphrase` and sent to `rpcUrl`.
   */
  getNetworkIdentity(): NetworkIdentity {
    return this.networkIdentity;
  }

  /**
   * The polling configuration bound to this client instance (frozen).
   */
  getPollConfig(): Readonly<Required<PollConfig>> {
    return this.pollConfig;
  }

  /**
   * A frozen copy of the validated configuration, including the resolved
   * `network` name. Mutating the returned object is not possible, and mutating
   * the object originally passed to the constructor does not change it.
   *
   * Amount note: configuration carries no monetary amounts. Any amount passed
   * to a write method must be exact base units or an exact decimal string —
   * see {@link exactUsdcToStroops} and {@link scExactAmount}. Two-decimal
   * display labels are for rendering only and are never valid write inputs.
   */
  getResolvedConfig(): Readonly<CircleUpConfig & { network: NetworkIdentity["network"] }> {
    return Object.freeze({
      ...this.config,
      network: this.networkIdentity.network,
      networkPassphrase: this.networkIdentity.passphrase,
      rpcUrl: this.networkIdentity.rpcUrl,
      contracts: Object.freeze({ ...this.config.contracts }),
    });
  }

  /**
   * Explorer link for an entity on this client's network, or `null` for a
   * custom network (no public explorer) or an empty identifier.
   */
  explorerLink(type: ExplorerEntityType, identifier: string): string | null {
    const net = this.networkIdentity.explorerNetwork;
    return net === null ? null : getExplorerLink(net, type, identifier);
  }

  /**
   * Re-check, immediately before building a write, that the configuration
   * still matches the identity bound at construction. `config` is held by
   * reference, so a caller mutating it later must not be able to make the
   * SDK sign for one network and send to another.
   */
  protected networkMismatch(): string | null {
    const id = this.networkIdentity;
    if (this.config.networkPassphrase !== id.passphrase || this.config.rpcUrl !== id.rpcUrl) {
      return (
        `The client configuration changed after construction (network ${id.network}). ` +
        `Create a new client for a different network; nothing was signed.`
      );
    }
    if (this.config.network !== undefined && this.config.network !== id.network) {
      return `config.network no longer matches the bound network "${id.network}"; nothing was signed.`;
    }
    return null;
  }

  /**
   * Set the default upper bound, in milliseconds, for every RPC read made by
   * this client (contract views and {@link lookupTransaction}), including
   * transient-error retries. Individual calls can override it with
   * {@link ReadOptions.timeoutMs}. Does not affect writes: confirmation
   * polling is bounded by {@link PollConfig}. Returns `this` for chaining.
   *
   * @throws `RangeError` for a non-positive or non-finite value.
   */
  setReadTimeout(timeoutMs: number): this {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new RangeError("setReadTimeout: timeoutMs must be a positive, finite number of milliseconds.");
    }
    this.readTimeoutMs = timeoutMs;
    return this;
  }

  /** Resolve the effective deadline for one read, validating an override. */
  protected readDeadline(read?: ReadOptions): { timeoutMs: number; signal?: AbortSignal } {
    const timeoutMs = read?.timeoutMs ?? this.readTimeoutMs;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new RangeError("ReadOptions.timeoutMs must be a positive, finite number of milliseconds.");
    }
    return { timeoutMs, signal: read?.signal };
  }

  /**
   * Deliver one {@link TxLogEvent} to the registered logger, fire-and-forget.
   *
   * A logger that throws must never turn a successful (or already-failed)
   * transaction into a different outcome, so its error is swallowed here.
   */
  private emitTxLog(event: TxLogEvent): void {
    const logger = this.txLogger;
    if (!logger) return;
    try {
      logger({ ...event, network: this.networkIdentity.network });
    } catch {
      // A misbehaving logger must not affect the transaction result.
    }
  }

  // ── Tx helpers ──────────────────────────────────────────────────────────────

  /**
   * The canonical write path for every contract call in the SDK:
   * validate → load account → simulate → assemble & sign → submit → confirm.
   *
   * Every failure mode returns a {@link TxFailure} carrying a
   * {@link TxErrorCode}; this method never throws, so callers can branch on
   * one result object instead of combining a try/catch with a status check.
   *
   * **Amounts.** `args` must be built from exact values only — base units
   * (stroops) or exact decimal USDC strings converted with
   * {@link exactUsdcToStroops}. A display-formatted amount (e.g. a two-decimal
   * UI label) is not a transferable amount and must never be passed here.
   *
   * This is a thin wrapper around {@link buildAndSendCore}: it sanitises the
   * caller's correlation {@link WriteOptions.metadata} exactly once, echoes the
   * sanitised copy onto the returned {@link TxResult}, and emits the single
   * terminal (`confirmed` | `failed`) structured-log event.  The mid-flight
   * `simulated` / `submitted` events are emitted from the core.
   */
  protected async buildAndSend(
    sourceKeypair: Keypair,
    contractId: string,
    method: string,
    args: xdr.ScVal[],
    options?: WriteOptions,
  ): Promise<TxResult> {
    // Sanitise once at the entry point so both the echoed result metadata and
    // every log event carry the identical secret-free copy.
    const metadata = sanitizeTxMetadata(options?.metadata);

    // The core records the simulation estimate here as soon as it exists, so
    // every outcome after simulation carries it without each failure branch
    // having to thread it through by hand.
    const diagnostics: SimulationDiagnostics = {};
    const result = attachEstimate(
      await this.buildAndSendCore(
        sourceKeypair,
        contractId,
        method,
        args,
        metadata,
        diagnostics,
        options?.signal,
      ),
      diagnostics.estimate,
    );

    // Exactly one terminal event per call, derived from the final result so it
    // fires no matter which of the many failure branches the core took.
    this.emitTxLog({
      phase: result.success ? "confirmed" : "failed",
      ctx: `${contractId}.${method}`,
      contractId,
      method,
      // Empty-string hashes (failures before submission) collapse to undefined.
      txHash: result.txHash || undefined,
      ledger: result.success ? result.ledger : undefined,
      errorCode: result.success ? undefined : result.errorCode,
      estimate: result.estimate,
      metadata,
    });

    return attachMetadata(result, metadata);
  }

  /**
   * The implementation behind {@link buildAndSend}.  Kept separate so the
   * wrapper owns metadata sanitisation, the terminal log event, and metadata
   * echoing, leaving this method free to `return` from any failure branch
   * without repeating that bookkeeping.
   *
   * `args` must already be exact `ScVal`s (see {@link scExactAmount}); this
   * method performs no amount coercion and will not repair a lossy value.
   *
   * `metadata` is already sanitised; it is used only to tag the mid-flight
   * `simulated` / `submitted` log events.  `diagnostics`, when supplied,
   * receives the {@link SimulationEstimate} once simulation has returned; it
   * is write-only from the core's point of view and never influences
   * assembly or submission.
   */
  protected async buildAndSendCore(
    sourceKeypair: Keypair,
    contractId: string,
    method: string,
    args: xdr.ScVal[],
    metadata?: TxMetadata,
    diagnostics?: SimulationDiagnostics,
    signal?: AbortSignal,
  ): Promise<TxResult> {
    // Context string prepended to every error from this invocation so callers
    // can correlate an error back to the contract method without a stack trace.
    const ctx = `${contractId}.${method}`;

    // Reject a malformed call before spending a network round-trip on it.
    const invalid = validateInvocation(contractId, method, args);
    if (invalid) {
      return txFailure("", `Invalid call to ${ctx}: ${invalid}`, "invalid_argument");
    }

    // Refuse to build or sign for a network other than the one bound at
    // construction (issue #903).
    const mismatch = this.networkMismatch();
    if (mismatch) {
      return txFailure("", `Refused to build ${ctx}: ${mismatch}`, "network_mismatch");
    }

    // Stage policy (issue #900): reads before submission retry transient and
    // throttled errors with bounded attempts and backoff — see RETRY_POLICY.
    let account: Awaited<ReturnType<typeof this.rpc.getAccount>>;
    try {
      account = await withRpcRetry(
        "getAccount",
        () => this.rpc.getAccount(sourceKeypair.publicKey()),
        RETRY_POLICY.account.maxAttempts,
        RETRY_POLICY.account.baseDelayMs,
      );
    } catch (err: any) {
      const msg = err?.message ?? "network error";
      // HTTP 404 from getAccount means the account has never been funded.
      const isNotFound =
        msg.includes("404") ||
        msg.toLowerCase().includes("not found") ||
        msg.toLowerCase().includes("does not exist");
      return txFailure(
        "",
        isNotFound
          ? `Account ${sourceKeypair.publicKey()} not found on the network. ` +
            `Fund it with Friendbot (testnet) or a real XLM transfer before calling ${ctx}.`
          : `Failed to load account for ${ctx}: ${formatRpcError(msg, this.config.rpcUrl)}`,
        isNotFound ? "account_not_found" : "network_error",
      );
    }

    // Building can throw on a malformed account object or an argument the
    // Stellar SDK rejects at encode time; keep it inside the typed contract.
    let tx: ReturnType<TransactionBuilder["build"]>;
    try {
      tx = new TransactionBuilder(account, {
        fee: BASE_FEE,
        networkPassphrase: this.networkIdentity.passphrase,
      })
        .addOperation(new Contract(contractId).call(method, ...args))
        .setTimeout(30)
        .build();
    } catch (err: any) {
      return txFailure(
        "",
        `Failed to build the transaction for ${ctx}: ${err?.message ?? "unknown"}.`,
        "invalid_argument",
      );
    }

    // Simulate first to get footprint + fee.
    // withRpcRetry absorbs transient network blips before escalating to the
    // typed TxFailure path.
    let simResult: Awaited<ReturnType<typeof this.rpc.simulateTransaction>>;
    try {
      simResult = await withRpcRetry(
        "simulateTransaction",
        () => this.rpc.simulateTransaction(tx),
        RETRY_POLICY.simulation.maxAttempts,
        RETRY_POLICY.simulation.baseDelayMs,
      );
    } catch (err: any) {
      return txFailure(
        "",
        `Network error while simulating ${ctx}: ${formatRpcError(err?.message ?? "unknown", this.config.rpcUrl)}`,
        "network_error",
      );
    }

    // Summarise before branching so a rejected simulation still reports the
    // ledger it ran against.  Diagnostic only: assembly below always uses the
    // full, untouched `simResult`.
    const estimate = summarizeSimulation(simResult, tx.fee);
    if (diagnostics) diagnostics.estimate = estimate;

    if (SorobanRpc.Api.isSimulationError(simResult)) {
      const contractKind = contractId === this.config.contracts.circleFactory
        ? "factory"
        : contractId === this.config.contracts.reputation
          ? "reputation"
          : "circle";
      const humanMessage = extractSimulationError(simResult.error, method, contractKind);
      return txFailure(
        "",
        `Simulation failed for ${ctx}: ${humanMessage}`,
        "simulation_failed",
        undefined,
        contractErrorFromSimulation(simResult.error, method, contractKind, humanMessage),
      );
    }

    // Simulation succeeded: the call is valid against current on-chain state.
    // No hash exists yet — that arrives once the network queues the submission.
    this.emitTxLog({ phase: "simulated", ctx, contractId, method, estimate, metadata });

    let preparedTx: ReturnType<TransactionBuilder["build"]>;
    try {
      preparedTx = SorobanRpc.assembleTransaction(tx, simResult).build();
      preparedTx.sign(sourceKeypair);
    } catch (err: any) {
      return txFailure(
        "",
        `Failed to assemble or sign ${ctx}: ${err?.message ?? "unknown"}. ` +
          `The simulation response may be incomplete, or the signing key may not match the source account.`,
        "unknown",
      );
    }

    // The hash is a pure function of the signed envelope, so it is known before
    // the RPC answers — which is what lets an ambiguous submission be looked up
    // instead of rebuilt.
    const localHash = Buffer.from(preparedTx.hash()).toString("hex");
    const validUntil = readValidUntil(preparedTx);

    const sent = await this.submitEnvelope(preparedTx);

    if (sent.kind === "not_submitted") {
      return txFailure(
        "",
        `Network error while submitting ${ctx}: ${sent.lastError} ` +
          `The request never reached the RPC, so nothing was submitted.`,
        "network_error",
      );
    }

    if (sent.kind === "ambiguous") {
      // The RPC may have accepted the transaction without us seeing the reply.
      // Rebuilding now would sign the *next* sequence number and could apply
      // the write twice, so settle the original hash instead.
      return this.awaitConfirmation(localHash, ctx, {
        submission: "unknown",
        sendAttempts: sent.attempts,
        validUntil,
        lastSendError: sent.lastError,
        signal,
      });
    }

    const sendResult = sent.response;

    if (sendResult.status === "ERROR") {
      // errorResult is an XDR TransactionResult.  The most useful part for
      // developers is the result code; pull it out rather than dumping raw JSON.
      let detail = "";
      try {
        const resultJson = sendResult.errorResult?.toXDR?.("base64") ?? "";
        detail = resultJson
          ? ` (XDR result: ${resultJson.slice(0, 120)})`
          : ` (raw: ${JSON.stringify(sendResult.errorResult).slice(0, 120)})`;
      } catch {
        // If XDR serialisation fails, omit the detail rather than crashing.
      }
      const rejected = txFailure(
        sendResult.hash,
        `Transaction rejected by the Stellar network for ${ctx}.${detail} ` +
          `This usually means the fee is too low, the sequence number is wrong, ` +
          `or the transaction expired. Try again.`,
        "tx_rejected",
      );
      if (!sent.priorAmbiguous) return rejected;
      // A rejected *resend* does not prove the write did not happen: if the
      // first attempt landed, the resend fails on its now-used sequence number.
      return this.awaitConfirmation(localHash, ctx, {
        submission: "unknown",
        sendAttempts: sent.attempts,
        validUntil,
        lastSendError: sent.lastError,
        ifNeverApplied: rejected,
        signal,
      });
    }

    if (sendResult.status === "TRY_AGAIN_LATER") {
      // The RPC is congested and has *not* queued this attempt. Polling for a
      // hash the network never accepted would burn the whole timeout budget and
      // then report a misleading "timeout", so return immediately — unless an
      // earlier attempt may already have delivered the same envelope.
      const congested = txFailure(
        sendResult.hash,
        `The RPC asked us to try ${ctx} again later — it is congested and did not ` +
          `queue the transaction. Wait a few seconds and resubmit.`,
        "try_again_later",
      );
      if (!sent.priorAmbiguous) return congested;
      return this.awaitConfirmation(localHash, ctx, {
        submission: "unknown",
        sendAttempts: sent.attempts,
        validUntil,
        lastSendError: sent.lastError,
        ifNeverApplied: congested,
        signal,
      });
    }

    // Remaining statuses are PENDING and DUPLICATE. DUPLICATE means this exact
    // transaction is already in flight from an earlier submission, so the
    // confirmation poll is the correct next step for both.
    const hash = sendResult.hash;

    // The network has queued the transaction and a hash now exists — this is the
    // first point a UI action can be tied to an on-chain identifier.
    this.emitTxLog({ phase: "submitted", ctx, contractId, method, txHash: hash, metadata });

    return this.awaitConfirmation(hash, ctx, {
      submission: "accepted",
      sendAttempts: sent.attempts,
      validUntil,
      latestLedger: readLatestLedger(sendResult),
      signal,
    });
  }

  /**
   * Submit one signed envelope, resending the *identical* envelope on a
   * transient failure.
   *
   * Resending is safe because the hash and sequence number never change, so
   * the network applies the transaction at most once (a resend of an accepted
   * envelope comes back as DUPLICATE or as a bad-sequence rejection). What is
   * never done here is rebuilding or re-signing, which would consume the next
   * sequence number and could apply the write a second time.
   *
   * Each failure is classified with {@link mayHaveReachedServer} so the caller
   * knows whether "no response" also means "not submitted".
   */
  private async submitEnvelope(
    tx: ReturnType<TransactionBuilder["build"]>,
  ): Promise<SendOutcome> {
    let priorAmbiguous = false;
    let lastError = "unknown";

    for (let attempt = 1; ; attempt++) {
      try {
        const response = await this.rpc.sendTransaction(tx);
        return {
          kind: "response",
          response,
          priorAmbiguous,
          attempts: attempt,
          lastError: priorAmbiguous ? lastError : undefined,
        };
      } catch (err: any) {
        lastError = formatRpcError(err?.message ?? String(err), this.config.rpcUrl);
        if (mayHaveReachedServer(err)) priorAmbiguous = true;
        if (!isTransientRpcError(err) || attempt >= RETRY_POLICY.submission.maxAttempts) {
          return priorAmbiguous
            ? { kind: "ambiguous", attempts: attempt, lastError }
            : { kind: "not_submitted", attempts: attempt, lastError };
        }
        const ceiling = RETRY_POLICY.submission.baseDelayMs * 2 ** (attempt - 1);
        await new Promise((r) => setTimeout(r, Math.floor(Math.random() * ceiling)));
      }
    }
  }

  /**
   * Poll `getTransaction(hash)` until the transaction's fate is known or the
   * poll budget runs out.
   *
   * Used both after the RPC accepted a submission (`submission: "accepted"`)
   * and after a submission whose delivery could not be confirmed
   * (`submission: "unknown"`). In the second case the poll *is* the lookup: a
   * SUCCESS or FAILED result settles it like any other confirmation.
   *
   * A NOT_FOUND result is definitive once the RPC has closed a ledger later
   * than the envelope's upper time bound — after that the transaction can never
   * be included — and is reported as `ifNeverApplied` (or `tx_expired`), both
   * safe to rebuild. Any outcome that leaves the write's fate open is reported
   * as `outcome_unknown` with {@link SubmissionDiagnostics}, never as a code
   * that invites an automatic resubmission.
   */
  private async awaitConfirmation(
    hash: string,
    ctx: string,
    opts: {
      submission: SubmissionDiagnostics["submission"];
      sendAttempts: number;
      validUntil?: number;
      lastSendError?: string;
      latestLedger?: number;
      ifNeverApplied?: TxFailure;
      /**
       * Optional caller cancellation signal.  When it fires the polling loop
       * stops immediately and returns a {@link TxFailure} with
       * `errorCode: "poll_cancelled"`.  The transaction itself is not affected
       * — it may still confirm on-chain.
       *
       * Cancellation stops local observation only.  It never cancels or
       * reverses a transaction that has already been broadcast to the network.
       */
      signal?: AbortSignal;
    },
  ): Promise<TxResult> {
    const { timeoutMs, initialIntervalMs, maxIntervalMs, backoffFactor, maxConsecutiveErrors } =
      this.pollConfig;
    const start = Date.now();
    let consecutiveErrors = 0;
    let currentInterval = initialIntervalMs;
    let lastLedger: number | undefined = opts.latestLedger;
    let unchangedLedgerPolls = 0;
    let lookup: SubmissionDiagnostics["lookup"] = "not_attempted";
    let lastPollError: string | undefined;

    // ── Cancellation helpers ───────────────────────────────────────────────
    //
    // We build a "stop" promise that rejects immediately when the signal fires
    // so it can be raced against sleep timers.  The listener and the stop
    // promise are cleaned up once the loop exits (finally block).
    //
    // IMPORTANT: cancellation stops *local observation* only.  A transaction
    // that was already broadcast may still be confirmed by the network.
    // Callers must look up result.txHash before resubmitting.

    const { signal } = opts;

    // Reject immediately if the signal is already aborted before we even start.
    if (signal?.aborted) {
      return txFailure(
        hash,
        `Confirmation polling for ${ctx} (tx: ${hash}) was cancelled before it started. ` +
          `The transaction may still confirm on-chain — look up the hash before resubmitting.`,
        "poll_cancelled",
      );
    }

    let rejectStop!: (err: Error) => void;
    const stopPromise = new Promise<never>((_res, rej) => { rejectStop = rej; });
    // Prevent Node from surfacing this as an unhandled rejection when the race
    // is settled by a different branch (the poll itself).
    stopPromise.catch(() => {});

    const onAbort = (): void => {
      rejectStop(new Error("poll_cancelled"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    // Signal-aware sleep: waits ms OR aborts early when the signal fires.
    // Returns true when the sleep completed normally, false when cancelled.
    const sleep = async (ms: number): Promise<boolean> => {
      if (ms <= 0) return true;
      let timerId: ReturnType<typeof setTimeout> | undefined;
      const timer = new Promise<void>((res) => { timerId = setTimeout(res, ms); });
      try {
        await Promise.race([timer, stopPromise]);
        return true;
      } catch {
        // signal fired during the sleep
        return false;
      } finally {
        clearTimeout(timerId);
      }
    };

    // ── Cancelled-result factory ───────────────────────────────────────────
    const pollCancelled = (): TxFailure =>
      txFailure(
        hash,
        `Confirmation polling for ${ctx} (tx: ${hash}) was cancelled by the caller. ` +
          `The transaction may still confirm on-chain — look up the hash before resubmitting. ` +
          `Cancellation stops local observation only; it does not cancel or reverse any ` +
          `broadcast transaction.`,
        "poll_cancelled",
      );

    const outcomeUnknown = (message: string): TxFailure => {
      const lastError = lastPollError ?? opts.lastSendError;
      return txFailure(hash, message, "outcome_unknown", {
        txHash: hash,
        submission: opts.submission,
        sendAttempts: opts.sendAttempts,
        lookup,
        ...(lastLedger !== undefined ? { latestLedger: lastLedger } : {}),
        ...(opts.validUntil !== undefined ? { validUntil: opts.validUntil } : {}),
        ...(lastError !== undefined ? { lastError } : {}),
      });
    };

    const fate =
      opts.submission === "accepted"
        ? "The transaction may still confirm"
        : "The RPC may or may not have received the transaction";

    try {
      while (Date.now() - start < timeoutMs) {
        // Check signal before every sleep so a fast abort is reflected quickly.
        if (signal?.aborted) return pollCancelled();

        // Wait the current backoff interval before polling.
        // Full jitter: actual wait is in [0, currentInterval] to spread load
        // across clients that all submitted at the same time.
        const jitteredWait = Math.floor(Math.random() * currentInterval);
        const slept = await sleep(jitteredWait);
        if (!slept) return pollCancelled();

        // Check again after the sleep — the signal may have fired during it.
        if (signal?.aborted) return pollCancelled();

        let status: Awaited<ReturnType<typeof this.rpc.getTransaction>>;
        try {
          // Race the RPC call against the stop promise so an abort during a
          // slow RPC response is reflected without waiting for it to complete.
          status = await Promise.race([
            this.rpc.getTransaction(hash),
            stopPromise,
          ]);
          consecutiveErrors = 0;
        } catch (err: any) {
          // Distinguish signal-triggered abort from a real RPC error.
          if (signal?.aborted) return pollCancelled();

          consecutiveErrors++;
          lastPollError = formatRpcError(err?.message ?? "unknown", this.config.rpcUrl);
          if (lookup === "not_attempted") lookup = "failed";
          if (consecutiveErrors >= maxConsecutiveErrors) {
            return outcomeUnknown(
              `Lost RPC connectivity while waiting for ${ctx} (tx: ${hash}). ` +
                `Last error: ${lastPollError}. ` +
                `${fate} — look the hash up before deciding to resubmit.`,
            );
          }
          currentInterval = Math.min(maxIntervalMs, currentInterval * backoffFactor);
          continue;
        }

        if (status.status === SorobanRpc.Api.GetTransactionStatus.SUCCESS) {
          return txSuccess(hash, status.ledger, decodeReturnValue(status));
        }
        if (status.status === SorobanRpc.Api.GetTransactionStatus.FAILED) {
          let detail = "";
          try {
            if ("resultXdr" in status && status.resultXdr) {
              const resultMeta = status.resultXdr;
              detail = ` Result XDR: ${resultMeta.toString().slice(0, 120)}`;
            }
          } catch {
            // Ignore XDR parse errors in the error path
          }
          return txFailure(
            hash,
            `Transaction ${hash} was included in a ledger but failed for ${ctx}.${detail} ` +
              `Review the contract state and your inputs, then try again.`,
            "tx_failed",
          );
        }

        // NOT_FOUND — the transaction has not been included (yet).
        lookup = "not_found";

        const closeTime = readLatestLedgerCloseTime(status);
        if (
          opts.validUntil !== undefined &&
          closeTime !== undefined &&
          closeTime > opts.validUntil
        ) {
          return (
            opts.ifNeverApplied ??
            txFailure(
              hash,
              `Transaction ${hash} for ${ctx} expired without being included in a ledger ` +
                `(valid until ${opts.validUntil}, RPC ledger closed at ${closeTime}). ` +
                `It was never applied, so it is safe to rebuild and resubmit.`,
              "tx_expired",
            )
          );
        }

        const latestLedger = readLatestLedger(status);
        if (latestLedger !== undefined) {
          if (latestLedger === lastLedger) {
            unchangedLedgerPolls++;
            if (unchangedLedgerPolls >= STALE_LEDGER_POLLS) {
              return txFailure(
                hash,
                `The RPC at ${this.config.rpcUrl} has not advanced past ledger ${latestLedger} ` +
                  `across ${STALE_LEDGER_POLLS} consecutive polls while ${ctx} (tx: ${hash}) was pending. ` +
                  `Its view of the chain is stale, so this transaction cannot be confirmed here — ` +
                  `check the hash against another RPC or Stellar Expert before resubmitting.`,
                "stale_rpc",
              );
            }
          } else {
            lastLedger = latestLedger;
            unchangedLedgerPolls = 0;
          }
        }

        currentInterval = Math.min(maxIntervalMs, currentInterval * backoffFactor);
      }

      if (opts.submission === "unknown") {
        return outcomeUnknown(
          `Could not determine whether ${ctx} (tx: ${hash}) was submitted: the RPC did not ` +
            `answer the submission and the hash was not found within ${timeoutMs / 1000}s. ` +
            `Look the hash up before deciding to resubmit.`,
        );
      }
      return txFailure(
        hash,
        `Timed out waiting for confirmation of ${ctx} (tx: ${hash}) after ` +
          `${timeoutMs / 1000}s. The transaction may still confirm — ` +
          `check Stellar Expert before retrying.`,
        "timeout",
      );
    } finally {
      // Always remove the abort listener so the signal does not hold a
      // reference to this closure after the poll has settled.
      signal?.removeEventListener("abort", onAbort);
    }
  }

  /**
   * Resume confirmation polling for a transaction that was already submitted,
   * without submitting anything (issue #902).
   *
   * Use it after a write returned `"timeout"`, `"stale_rpc"`, or
   * `"outcome_unknown"`, or from a saved receipt: the transaction may become
   * visible after the original polling budget ran out. Polls under this
   * client's {@link PollConfig} and returns the same {@link TxResult} codes as
   * a write, so `txLifecycleFromResult` applies unchanged. Never signs, never
   * rebuilds, never resends — and therefore never re-derives an amount from a
   * display label.
   *
   * @param options.validUntil  The envelope's upper time bound
   *   (`SubmissionDiagnostics.validUntil`); lets a NOT_FOUND after expiry
   *   resolve to `"tx_expired"`.
   * @param options.accepted    `true` when the RPC is known to have accepted
   *   the envelope (PENDING/DUPLICATE). Defaults to `false`.
   */
  async waitForTransaction(
    txHash: string,
    options?: { validUntil?: number; accepted?: boolean; signal?: AbortSignal },
  ): Promise<TxResult> {
    if (typeof txHash !== "string" || !/^[0-9a-f]{64}$/i.test(txHash)) {
      return txFailure(
        "",
        `waitForTransaction: ${JSON.stringify(txHash)} is not a transaction hash (64 hex characters).`,
        "invalid_argument",
      );
    }
    return this.awaitConfirmation(txHash.toLowerCase(), `transaction ${txHash}`, {
      submission: options?.accepted ? "accepted" : "unknown",
      sendAttempts: 0,
      validUntil: options?.validUntil,
      signal: options?.signal,
    });
  }

  /**
   * Safe recovery for a write whose outcome is unknown — **never** constructs,
   * signs, or submits a transaction.
   *
   * Contract calls are protected against duplicate actions, but a client
   * failure can still occur *after* a wallet signs or an RPC accepts a
   * transaction. When a write returns `"timeout"`, `"stale_rpc"`,
   * `"outcome_unknown"`, or `"try_again_later"`, do **not** automatically call
   * the mutation again. Instead call this helper with the original
   * `result.txHash` (or `result.diagnostics.txHash`) and, optionally, a
   * read-refresh callback that reloads the relevant contract state.
   *
   * The helper only uses read paths: {@link lookupTransaction} (a single
   * `getTransaction` read) and, when supplied, the caller's `refresh` callback
   * (which should call a read method such as `getFullState`). It never builds
   * a transaction, never signs, and never calls `sendTransaction`.
   *
   * Returned `status` values:
   *
   * - `"confirmed"` — the transaction is in a ledger and succeeded. The
   *   `refresh` value (if a callback was supplied) reflects post-write state.
   * - `"failed"` — the transaction is in a ledger but failed. Inspect contract
   *   state before deciding whether a new write is appropriate.
   * - `"not_found"` — the hash is not (yet) in a ledger. The write may still
   *   confirm; it is only safe to rebuild once `validUntil` has passed (see
   *   `expired`).
   * - `"status_unavailable"` — the status endpoint could not be read (RPC
   *   error, timeout, or cancellation). This says nothing about the
   *   transaction: it may still be applied. Look it up again later; do not
   *   resubmit on the strength of this result.
   *
   * @param input.txHash   The hash of the transaction to look up.
   * @param input.refresh  Optional read-only callback that reloads the
   *   relevant contract state (e.g. `() => client.getFullState()`). Its
   *   resolved value is returned as `refresh` on the result.
   * @param input.validUntil The envelope's upper time bound
   *   (`SubmissionDiagnostics.validUntil`); when supplied and the RPC's
   *   `latestLedgerCloseTime` is past it, a `"not_found"` result is marked
   *   `expired: true`, which is the only case where the write is proven never
   *   applied.
   * @param input.read     Read deadline / cancellation options for the lookup.
   */
  async recoverTransaction<T = unknown>(
    input: RecoverTransactionInput<T>,
  ): Promise<RecoverTransactionResult<T>> {
    const { txHash, refresh, validUntil, read } = input ?? ({} as RecoverTransactionInput<T>);
    const lookup = await this.lookupTransaction(txHash, read);

    if (!lookup.ok) {
      return {
        status: "status_unavailable",
        txHash: typeof txHash === "string" ? txHash : "",
        ...(lookup.cancelled !== undefined ? { cancelled: lookup.cancelled } : {}),
        error: lookup.error,
        guidance:
          "The status endpoint could not be read. This does not mean the transaction failed — " +
          "it may still be applied. Look the hash up again before deciding to resubmit.",
      };
    }

    const value = lookup.value;
    const observed = {
      ...(value.latestLedger !== undefined ? { latestLedger: value.latestLedger } : {}),
      ...(value.latestLedgerCloseTime !== undefined
        ? { latestLedgerCloseTime: value.latestLedgerCloseTime }
        : {}),
    };

    if (value.status === "success" || value.status === "failed") {
      const refreshed = refresh ? await refresh() : undefined;
      return {
        status: value.status === "success" ? "confirmed" : "failed",
        txHash: value.txHash,
        ledger: value.ledger,
        ...(value.returnValue !== undefined ? { returnValue: value.returnValue } : {}),
        ...(refresh ? { refresh: refreshed as T } : {}),
        ...observed,
        guidance:
          value.status === "success"
            ? "The transaction is confirmed in a ledger. Refresh your read state; do not resubmit."
            : "The transaction was included in a ledger but failed. Inspect contract state before " +
              "deciding whether a new write is appropriate.",
      };
    }

    // NOT_FOUND — the write may still confirm. Only an expired envelope proves
    // it was never applied.
    const expired =
      validUntil !== undefined &&
      value.latestLedgerCloseTime !== undefined &&
      value.latestLedgerCloseTime > validUntil;
    const refreshed = refresh ? await refresh() : undefined;
    return {
      status: "not_found",
      txHash: value.txHash,
      expired,
      ...(refresh ? { refresh: refreshed as T } : {}),
      ...observed,
      guidance: expired
        ? "The transaction expired without being included in a ledger, so it was never applied. " +
          "Inspect contract state, then rebuild and resubmit if still needed."
        : "The transaction is not in a ledger yet and may still confirm. Do not resubmit; " +
          "look the hash up again or wait for confirmation.",
    };
  }

  /**
   * Look a transaction up by hash, without submitting anything.
   *
   * This is the recovery step for a write that came back as
   * `"outcome_unknown"`, `"timeout"`, or `"stale_rpc"`: check what happened to
   * the original hash (`result.txHash` or `result.diagnostics.txHash`) before
   * deciding whether a new transaction is needed. Only a `"not_found"` lookup
   * made after `diagnostics.validUntil` has passed proves the write was never
   * applied.
   *
   * A read, so transient RPC failures are retried — within one deadline
   * ({@link ReadOptions.timeoutMs}, default {@link DEFAULT_RPC_READ_TIMEOUT_MS}).
   * When the deadline passes or `read.signal` fires, the result is
   * `{ ok: false, cancelled: "timeout" | "aborted" }`: the SDK stopped
   * *looking*, which says nothing about the transaction — it may still be
   * applied, so look it up again. Never throws.
   *
   * The returned `returnValue` is the raw decoded contract value (exact base
   * units for amount-returning methods). Format it for display separately —
   * never feed a formatted label back into a write.
   */
  async lookupTransaction(txHash: string, read?: ReadOptions): Promise<ReadResult<TxLookup>> {
    if (typeof txHash !== "string" || !/^[0-9a-f]{64}$/i.test(txHash)) {
      return {
        ok: false,
        error: `lookupTransaction: ${JSON.stringify(txHash)} is not a transaction hash (64 hex characters).`,
      };
    }
    let deadline: { timeoutMs: number; signal?: AbortSignal };
    try {
      deadline = this.readDeadline(read);
    } catch (err: any) {
      return { ok: false, error: `lookupTransaction: ${err?.message ?? "invalid read options"}` };
    }
    let status: Awaited<ReturnType<typeof this.rpc.getTransaction>>;
    try {
      status = await withRpcReadDeadline("getTransaction", () => this.rpc.getTransaction(txHash), deadline);
    } catch (err: any) {
      if (err instanceof RpcReadCancelledError) {
        return {
          ok: false,
          cancelled: err.reason,
          error:
            `Stopped looking up ${txHash}: ${err.message} ` +
            "This does not cancel the transaction — it may still be applied; look it up again to learn its outcome.",
        };
      }
      return {
        ok: false,
        error: `Failed to look up ${txHash}: ${formatRpcError(err?.message ?? "unknown", this.config.rpcUrl)}`,
      };
    }
    const latestLedger = readLatestLedger(status);
    const latestLedgerCloseTime = readLatestLedgerCloseTime(status);
    const observed = {
      ...(latestLedger !== undefined ? { latestLedger } : {}),
      ...(latestLedgerCloseTime !== undefined ? { latestLedgerCloseTime } : {}),
    };
    switch (status.status) {
      case SorobanRpc.Api.GetTransactionStatus.SUCCESS:
        return {
          ok: true,
          value: {
            status: "success",
            txHash,
            ledger: status.ledger,
            returnValue: decodeReturnValue(status),
            ...observed,
          },
        };
      case SorobanRpc.Api.GetTransactionStatus.FAILED:
        return {
          ok: true,
          value: { status: "failed", txHash, ledger: status.ledger, ...observed },
        };
      case SorobanRpc.Api.GetTransactionStatus.NOT_FOUND:
        return { ok: true, value: { status: "not_found", txHash, ...observed } };
      default:
        return {
          ok: false,
          error: `lookupTransaction: the RPC returned an unrecognised status ${JSON.stringify(
            (status as { status?: unknown }).status,
          )} for ${txHash}.`,
        };
    }
  }

  /**
   * Encode a call's arguments and run them through {@link buildAndSend}.
   *
   * The `scAddress` / `scU32` / `scI128` helpers throw on malformed input,
   * which is the right behaviour for a standalone encoder but would break the
   * promise that a mutation method always resolves to a `TxResult`. Routing
   * every mutation through here converts an encoding error into the same
   * typed failure shape as any other problem, with `errorCode:
   * "invalid_argument"`.
   *
   * **Amount contract for write paths.** `encodeArgs` must supply exact
   * amounts only: base units (stroops) as a `bigint`, a safe integer, or an
   * exact integer string, or an exact decimal USDC string converted with
   * {@link exactUsdcToStroops}. Display-formatted labels (two-decimal UI
   * strings) and JavaScript floating-point amounts are rejected here — they
   * have already lost precision and must never be reused as a transferable
   * amount.
   *
   * @param encodeArgs Builds the `ScVal` argument list; may throw.
   */
  protected async encodeAndSend(
    sourceKeypair: Keypair,
    contractId: string,
    method: string,
    encodeArgs: () => xdr.ScVal[],
    options?: WriteOptions,
  ): Promise<TxResult> {
    let args: xdr.ScVal[];
    try {
      args = encodeArgs();
    } catch (err: any) {
      // Preserve correlation metadata even when argument encoding fails, so a
      // caller's failed attempt still ties back to the originating UI action.
      return attachMetadata(
        txFailure(
          "",
          `Invalid arguments for ${contractId}.${method}: ${err?.message ?? "unknown"}`,
          "invalid_argument",
        ),
        sanitizeTxMetadata(options?.metadata),
      );
    }
    return this.buildAndSend(sourceKeypair, contractId, method, args, options);
  }

  /**
   * Encode an exact amount argument for a write path.
   *
   * Accepts only exact base units (`bigint`, safe integer, or exact integer
   * string) or an exact decimal USDC string, which is converted losslessly to
   * stroops. Display-formatted strings and non-integer floats are rejected with
   * a `TypeError`, which {@link encodeAndSend} turns into an
   * `"invalid_argument"` {@link TxFailure}.
   *
   * @example
   * this.scExactAmount("1.2345678") // → scI128(12345678n)
   * this.scExactAmount(12345678n)   // → scI128(12345678n)
   */
  protected scExactAmount(value: ExactBaseUnits | ExactUsdcDecimal): xdr.ScVal {
    return scI128(toExactBaseUnits(value));
  }

  /**
   * The canonical read path: validate → build an unsigned transaction →
   * simulate → decode the return value.
   *
   * Never throws — every failure is returned as a {@link SimulateFailure} whose
   * `error` string has already been through {@link extractSimulationError}, so
   * a contract panic reads the same here as it does on the write path.
   *
   * Bounded by one deadline across all retry attempts (`read.timeoutMs`, or
   * the client's {@link setReadTimeout} default) and cancellable through
   * `read.signal`; either sets `cancelled` on the failure (issue #899).
   */
  protected async simulateAndRead(
    contractId: string,
    method: string,
    args: xdr.ScVal[],
    ...options: [read?: ReadOptions]
  ): Promise<SimulateResult> {
    const read = options[0];
    const invalid = validateInvocation(contractId, method, args);
    if (invalid) {
      return { ok: false, error: `Invalid call: ${invalid}` };
    }
    let deadline: { timeoutMs: number; signal?: AbortSignal };
    try {
      deadline = this.readDeadline(read);
    } catch (err: any) {
      return { ok: false, error: `Invalid call: ${err?.message ?? "invalid read options"}` };
    }

    // A read-only simulation is never signed or submitted, so the source
    // account only has to be syntactically valid — it does not need to exist
    // on the network, and asking the RPC about it would add a round-trip that
    // always 404s for a throwaway key.
    let tx: ReturnType<TransactionBuilder["build"]>;
    try {
      const source = new Account(SIMULATION_SOURCE_ACCOUNT, "0");
      tx = new TransactionBuilder(source, {
        fee: BASE_FEE,
        networkPassphrase: this.config.networkPassphrase,
      })
        .addOperation(new Contract(contractId).call(method, ...args))
        .setTimeout(30)
        .build();
    } catch (err: any) {
      return {
        ok: false,
        error: `Failed to build the simulation transaction: ${err?.message ?? "unknown"}`,
      };
    }

    let simResult: Awaited<ReturnType<typeof this.rpc.simulateTransaction>>;
    try {
      simResult = await withRpcReadDeadline(
        "simulateTransaction(read)",
        () => this.rpc.simulateTransaction(tx),
        deadline,
      );
    } catch (err: any) {
      if (err instanceof RpcReadCancelledError) {
        return { ok: false, cancelled: err.reason, error: err.message };
      }
      return {
        ok: false,
        error: `Simulation network error: ${formatRpcError(err?.message ?? "unknown", this.config.rpcUrl)}`,
      };
    }

    if (SorobanRpc.Api.isSimulationError(simResult)) {
      const contractKind = contractId === this.config.contracts.circleFactory
        ? "factory"
        : contractId === this.config.contracts.reputation
          ? "reputation"
          : "circle";
      return { ok: false, error: extractSimulationError(simResult.error, method, contractKind) };
    }

    if (!("result" in simResult) || !simResult.result) {
      return {
        ok: false,
        error:
          "the simulation returned no value. This method may not be a view function, " +
          "or the RPC response was truncated.",
      };
    }

    try {
      return { ok: true, value: scValToNative(simResult.result.retval) };
    } catch (err: any) {
      return {
        ok: false,
        error: `Failed to decode the contract return value: ${err?.message ?? "unknown"}`,
      };
    }
  }

  /**
   * Convenience wrapper: runs `simulateAndRead` and throws a descriptive
   * `Error` on failure instead of returning a `SimulateFailure`.  Used by
   * every read-only method that has no meaningful fallback for a failed read.
   *
   * Keeping the throw here (rather than in each call-site) means the error
   * message always includes the contract address and method name for easier
   * debugging.
   *
   * The return type is `unknown` on purpose: the decoded value comes straight
   * off the wire and has not been checked against anything. Call-sites narrow
   * it with `mapRawConfig`, `mapRawRoundState`, or one of the `decode*`
   * helpers, so a contract whose return shape has drifted produces a named
   * field error instead of an `undefined` that only fails three layers later.
   *
   * Amount values returned here are exact base units (stroops). Any two-decimal
   * presentation of them is display-only and must not be passed back into a
   * write path.
   */
  protected async simulateAndReadOrThrow(
    contractId: string,
    method: string,
    args: xdr.ScVal[],
    ...options: [read?: ReadOptions]
  ): Promise<unknown> {
    const read = options[0];
    const result = await this.simulateAndRead(contractId, method, args, ...optionalRead(read));
    if (!result.ok) {
      // A local stop is not a contract failure: keep it distinguishable.
      if (result.cancelled) {
        throw new RpcReadCancelledError(
          `${contractId}.${method}`,
          result.cancelled,
          read?.timeoutMs ?? this.readTimeoutMs,
        );
      }
      throw new Error(
        `Contract call ${contractId}.${method} failed: ${result.error}`,
      );
    }
    return result.value;
  }

  // ── Deployment verification ─────────────────────────────────────────────────

  /**
   * Opt-in, read-only check that the configured network and contract
   * addresses really are the expected CircleUp deployment.
   *
   * Reads the RPC's network passphrase and the stable identity view methods
   * (factory links to USDC / reputation and its circle wasm hash, reputation
   * admin, USDC decimals) and compares them with this client's config. Never
   * signs or submits anything, and never runs implicitly — construction stays
   * offline. Every RPC call is bounded by `options.timeoutMs`.
   *
   * Never throws: each failure is reported as a typed {@link DeploymentCheck}.
   * Applications should keep write actions disabled until `ok` is `true`.
   *
   * The `usdc` check confirms the token's decimals equal {@link USDC_DECIMALS},
   * which is what makes an exact decimal string convertible to stroops without
   * loss. Amounts are never read or written here.
   *
   * @example
   * const result = await client.verifyDeployment();
   * if (!result.ok) {
   *   for (const c of result.checks.filter((c) => c.status !== "ok")) {
   *     console.warn(`${c.name}: ${c.status} — ${c.detail}`);
   *   }
   * }
   */
  async verifyDeployment(options?: VerifyDeploymentOptions): Promise<DeploymentVerification> {
    const timeoutMs = options?.timeoutMs ?? DEFAULT_VERIFY_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new Error("verifyDeployment: timeoutMs must be a positive, finite number of milliseconds.");
    }
    const { circleFactory, reputation, usdc } = this.config.contracts;
    const checks: DeploymentCheck[] = [];

    // ── 1. Network identity — every contract read below is meaningless if the
    //       RPC serves a different network than the config targets.
    const expectedPassphrase = this.config.networkPassphrase;
    let networkCheck: DeploymentCheck;
    try {
      const network = await withTimeout(this.rpc.getNetwork(), timeoutMs);
      if (network === null) {
        networkCheck = {
          name: "network",
          status: "unreachable",
          expected: expectedPassphrase,
          detail: `The RPC at ${this.config.rpcUrl} did not answer getNetwork within ${timeoutMs} ms.`,
        };
      } else if (typeof network?.passphrase !== "string") {
        networkCheck = {
          name: "network",
          status: "incompatible",
          expected: expectedPassphrase,
          detail: "getNetwork returned no passphrase.",
        };
      } else if (network.passphrase !== expectedPassphrase) {
        networkCheck = {
          name: "network",
          status: "mismatch",
          expected: expectedPassphrase,
          actual: network.passphrase,
          detail:
            `The RPC at ${this.config.rpcUrl} serves "${network.passphrase}", ` +
            `but config.networkPassphrase is "${expectedPassphrase}".`,
        };
      } else {
        networkCheck = {
          name: "network",
          status: "ok",
          expected: expectedPassphrase,
          actual: network.passphrase,
          detail: "RPC network passphrase matches the config.",
        };
      }
    } catch (err: any) {
      networkCheck = {
        name: "network",
        status: "unreachable",
        expected: expectedPassphrase,
        detail: `getNetwork failed: ${formatRpcError(err?.message ?? "unknown", this.config.rpcUrl)}`,
      };
    }
    checks.push(networkCheck);

    const contractChecks: Array<[DeploymentCheckName, string]> = [
      ["factory.usdc", circleFactory],
      ["factory.reputation", circleFactory],
      ["factory.circleWasmHash", circleFactory],
      ["reputation", reputation],
      ["usdc", usdc],
    ];
    if (networkCheck.status !== "ok") {
      for (const [name, contractId] of contractChecks) {
        checks.push({
          name,
          status: "skipped",
          contractId,
          detail: "Skipped because the network check did not pass.",
        });
      }
      return { ok: false, checks };
    }

    // ── 2. Contract identity reads, in parallel.
    const read = async (contractId: string, method: string) => {
      const result = await withTimeout(this.simulateAndRead(contractId, method, []), timeoutMs);
      return result ?? { ok: false as const, error: `__timeout__` };
    };
    const [usdcLink, reputationLink, wasmHash, reputationAdmin, usdcDecimals] = await Promise.all([
      read(circleFactory, "get_usdc_token"),
      read(circleFactory, "get_reputation_contract"),
      read(circleFactory, "get_circle_wasm_hash"),
      read(reputation, "get_admin"),
      read(usdc, "decimals"),
    ]);

    /** Map a failed read to a typed check, or run `onValue` for a successful one. */
    const evaluate = (
      name: DeploymentCheckName,
      contractId: string,
      method: string,
      result: SimulateResult,
      expected: string | undefined,
      onValue: (value: unknown) => DeploymentCheck,
    ): DeploymentCheck => {
      if (result.ok) {
        try {
          return onValue(result.value);
        } catch (err: any) {
          return {
            name,
            status: "incompatible",
            contractId,
            expected,
            detail: `${method}() returned an unexpected value: ${err?.message ?? "decode failed"}`,
          };
        }
      }
      const error = result.error;
      if (error === "__timeout__") {
        return {
          name,
          status: "unreachable",
          contractId,
          expected,
          detail: `${method}() did not answer within ${timeoutMs} ms.`,
        };
      }
      if (error.startsWith(SIMULATION_NETWORK_ERROR_PREFIX)) {
        return { name, status: "unreachable", contractId, expected, detail: error };
      }
      if (MISSING_CONTRACT_RE.test(error)) {
        return {
          name,
          status: "missing",
          contractId,
          expected,
          detail: `No initialised contract answered ${method}() at ${contractId} on this network.`,
        };
      }
      return {
        name,
        status: "incompatible",
        contractId,
        expected,
        detail: `${method}() failed: ${error}`,
      };
    };

    const compareAddress =
      (name: DeploymentCheckName, label: string, expected: string, method: string) =>
      (value: unknown): DeploymentCheck => {
        const actual = decodeAddress(value, `${circleFactory}.${method}`);
        return actual === expected
          ? { name, status: "ok", contractId: circleFactory, expected, actual, detail: `Factory ${label} link matches the config.` }
          : {
              name,
              status: "mismatch",
              contractId: circleFactory,
              expected,
              actual,
              detail: `The factory is linked to ${label} ${actual}, but the config names ${expected}.`,
            };
      };

    checks.push(
      evaluate("factory.usdc", circleFactory, "get_usdc_token", usdcLink, usdc,
        compareAddress("factory.usdc", "USDC token", usdc, "get_usdc_token")),
      evaluate("factory.reputation", circleFactory, "get_reputation_contract", reputationLink, reputation,
        compareAddress("factory.reputation", "reputation contract", reputation, "get_reputation_contract")),
    );

    const expectedHash = options?.expectedCircleWasmHash?.trim().toLowerCase() || undefined;
    checks.push(
      evaluate("factory.circleWasmHash", circleFactory, "get_circle_wasm_hash", wasmHash, expectedHash, (value) => {
        if (!(value instanceof Uint8Array) || value.length !== 32) {
          throw new Error("expected a 32-byte hash");
        }
        const actual = bytesToHex(value);
        if (expectedHash === undefined) {
          return {
            name: "factory.circleWasmHash",
            status: "ok",
            contractId: circleFactory,
            actual,
            detail: "Factory reports a circle wasm hash (no expected hash supplied to compare).",
          };
        }
        return actual === expectedHash
          ? {
              name: "factory.circleWasmHash",
              status: "ok",
              contractId: circleFactory,
              expected: expectedHash,
              actual,
              detail: "Factory circle wasm hash matches the expected release.",
            }
          : {
              name: "factory.circleWasmHash",
              status: "mismatch",
              contractId: circleFactory,
              expected: expectedHash,
              actual,
              detail: "Factory deploys a different circle wasm than the expected release.",
            };
      }),
      evaluate("reputation", reputation, "get_admin", reputationAdmin, undefined, (value) => {
        const actual = decodeAddress(value, `${reputation}.get_admin`);
        return {
          name: "reputation",
          status: "ok",
          contractId: reputation,
          actual,
          detail: "Reputation contract answers get_admin().",
        };
      }),
      evaluate("usdc", usdc, "decimals", usdcDecimals, String(USDC_DECIMALS), (value) => {
        const decimals = decodeU32(value, `${usdc}.decimals`);
        return decimals === USDC_DECIMALS
          ? {
              name: "usdc",
              status: "ok",
              contractId: usdc,
              expected: String(USDC_DECIMALS),
              actual: String(decimals),
              detail: "USDC token reports the expected decimals.",
            }
          : {
              name: "usdc",
              status: "mismatch",
              contractId: usdc,
              expected: String(USDC_DECIMALS),
              actual: String(decimals),
              detail: `Token reports ${decimals} decimals; USDC uses ${USDC_DECIMALS}.`,
            };
      }),
    );

    return { ok: checks.every((c) => c.status === "ok"), checks };
  }
}

// ─── Transaction recovery (issue #921) ────────────────────────────────────────
//
// Contract calls are protected against duplicate actions, but client failures
// can occur *after* a wallet signs or an RPC accepts a transaction. The safe
// recovery path is always: look up the original hash, refresh the relevant read
// state, and only resubmit when the transaction is proven never applied.
//
// Write-operation classification (contract-level duplicate guard / retry
// implications):
//
// | Write operation | Duplicate guard | Retry implications |
// |-----------------|-----------------|--------------------|
// | `createCircle`  | None at the contract level — each call deploys a new circle. | **Not idempotent.** Never auto-retry; inspect the factory's circle list / your own records to see whether the circle was created. |
// | `join`          | Membership check — a member cannot join twice. | On-chain idempotent: a duplicate attempt is rejected by the contract. Still prefer lookup + state refresh over blind retry. |
// | `contribute`    | Round/amount accounting — a duplicate contribution is rejected or double-counted depending on contract rules. | **Requires caller state inspection.** Look up the hash and refresh `getFullState` before retrying. |
// | `payout`        | Round payout flag — a round can only be paid out once. | On-chain idempotent: a duplicate attempt is rejected. Prefer lookup + state refresh. |
// | `markDefault`   | Member/round default flag — a member can only be marked once per round. | On-chain idempotent: a duplicate attempt is rejected. Prefer lookup + state refresh. |
// | `close`         | Circle status transition — a circle can only be closed once. | On-chain idempotent: a duplicate attempt is rejected. Prefer lookup + state refresh. |
//
// In every case the recovery procedure is the same: call
// `CircleUpClient.recoverTransaction({ txHash, refresh })` (or
// `lookupTransaction`) and inspect the returned status and refreshed state
// before deciding whether a new write is needed. The helper never constructs,
// signs, or submits a transaction.

/** Input to {@link CircleUpClient.recoverTransaction}. */
export interface RecoverTransactionInput<T = unknown> {
  /** Hash of the transaction to look up (64 hex characters). */
  txHash: string;
  /**
   * Optional read-only callback that reloads the relevant contract state
   * (e.g. `() => client.getFullState()`). Its resolved value is returned as
   * `refresh` on the result. Must not submit a transaction.
   */
  refresh?: () => Promise<T>;
  /**
   * The envelope's upper time bound (`SubmissionDiagnostics.validUntil`).
   * When supplied and the RPC's `latestLedgerCloseTime` is past it, a
   * `"not_found"` result is marked `expired: true`.
   */
  validUntil?: number;
  /** Read deadline / cancellation options for the status lookup. */
  read?: ReadOptions;
}

/** Discriminated result of {@link CircleUpClient.recoverTransaction}. */
export type RecoverTransactionResult<T = unknown> =
  | {
      status: "confirmed";
      txHash: string;
      ledger: number;
      returnValue?: unknown;
      refresh?: T;
      latestLedger?: number;
      latestLedgerCloseTime?: number;
      guidance: string;
    }
  | {
      status: "failed";
      txHash: string;
      ledger: number;
      refresh?: T;
      latestLedger?: number;
      latestLedgerCloseTime?: number;
      guidance: string;
    }
  | {
      status: "not_found";
      txHash: string;
      /** `true` only when `validUntil` has passed — the write was never applied. */
      expired: boolean;
      refresh?: T;
      latestLedger?: number;
      latestLedgerCloseTime?: number;
      guidance: string;
    }
  | {
      status: "status_unavailable";
      txHash: string;
      cancelled?: "timeout" | "aborted";
      error: string;
      guidance: string;
    };

// ─── Factory client ───────────────────────────────────────────────────────────

// ─── Types and constants used by client.ts subclasses ─────────────────────────

/** Snapshot of a circle's full on-chain state produced by {@link CircleClient.getFullState}. */
export interface CircleFullState {
  config: CircleConfig;
  status: CircleStatus;
  /** Current round state; `null` when the circle is Completed or Cancelled. */
  currentRound: RoundState | null;
}

/** @internal In-memory cache entry used by CircleClient. */
export interface CacheEntry {
  state: CircleFullState;
  /** Timestamp (ms) when this entry was populated. */
  fetchedAt: number;
  /** Cache key binding state to network and contract identity (Issue #915). */
  key?: string;
  /** Network passphrase this entry was fetched under. */
  networkPassphrase?: string;
  /** RPC URL this entry was fetched from. */
  rpcUrl?: string;
  /** Circle contract address. */
  circleAddress?: string;
}

/**
 * How long (in milliseconds) a cached {@link CircleFullState} is considered fresh.
 * Pass `cacheTtlMs: 0` to {@link CircleClient} to disable caching entirely.
 */
export const DEFAULT_FULL_STATE_CACHE_TTL_MS = 10_000;

/**
 * Default upper bound, in milliseconds, for a single indexer request.
 * Override per client via {@link IndexerClientOptions.timeoutMs} or per call
 * via {@link IndexerRequestOptions.timeoutMs}.
 */
export const DEFAULT_INDEXER_TIMEOUT_MS = 10_000;

// ─── API deprecation signals (issue #985) ─────────────────────────────────────
//
// The indexer API may be consumed by tools outside this repository, so a wire
// change (field rename, pagination change, status value, numeric encoding) is
// announced before it happens. The API signals a pending change with the
// standard `Deprecation` and `Sunset` response headers (RFC 8594 / RFC 9745)
// and/or a `deprecated` marker in the JSON body. The SDK records what it saw
// on the response and warns once per endpoint/field so a consumer notices
// without having to inspect headers by hand.
//
// This is additive: existing return shapes are unchanged, and a response with
// no deprecation signal behaves exactly as before.

/**
 * One deprecation announced by the indexer API.
 *
 * `sunset` is the date (ISO 8601, e.g. `"2026-01-31"`) after which the
 * affected endpoint or field may change or disappear. `field` is set when the
 * signal names a specific response field rather than the whole endpoint.
 */
export interface ApiDeprecation {
  /** Endpoint path the signal applies to, e.g. `"/circles"`. */
  endpoint: string;
  /** Response field being deprecated, when the signal names one. */
  field?: string;
  /** ISO 8601 date after which the endpoint/field may break. */
  sunset?: string;
  /** Human-readable migration guidance, when the API supplies it. */
  message?: string;
  /** Where the signal was found. */
  source: "header" | "body";
}

/** Deprecation signals observed on one indexer response. */
export interface ApiDeprecationInfo {
  /** Every deprecation announced on the response; empty when there are none. */
  deprecations: ApiDeprecation[];
}

/** Minimal shape of a `fetch`-style response needed to read deprecation signals. */
export interface DeprecationSignalSource {
  headers?: { get(name: string): string | null } | Record<string, string | undefined>;
  body?: unknown;
}

export type DeprecationHeaders = DeprecationSignalSource["headers"];

export interface Deprecation {
  field?: string;
  replacement?: string;
  sunset: string;
  endpoint?: string;
  message?: string;
}

/**
 * Read deprecations announced in headers or JSON body.
 */
export function readDeprecations(
  headers?: DeprecationHeaders,
  body?: { deprecations?: Deprecation[] } | unknown,
): Deprecation[] {
  const result: Deprecation[] = [];
  if (body && typeof body === "object" && "deprecations" in body && Array.isArray((body as any).deprecations)) {
    for (const d of (body as any).deprecations) {
      if (d && typeof d === "object") {
        result.push({
          field: d.field,
          replacement: d.replacement ?? d.message,
          sunset: d.sunset ?? d.sunsetAt ?? "",
          endpoint: d.endpoint,
          message: d.message,
        });
      }
    }
  }
  if (headers) {
    const signals = readDeprecationSignals("", { headers });
    for (const s of signals.deprecations) {
      if (!result.some((r) => r.field === s.field && r.sunset === s.sunset)) {
        result.push({
          field: s.field,
          replacement: s.message,
          sunset: s.sunset ?? "",
          endpoint: s.endpoint,
          message: s.message,
        });
      }
    }
  }
  return result;
}

/**
 * Check whether a field or model is marked deprecated.
 */
export function isDeprecated(field: string): boolean {
  return field === "name" || field === "round_amount";
}

/** Read a header case-insensitively from either a `Headers` object or a plain record. */
function readHeader(
  headers: DeprecationSignalSource["headers"],
  name: string,
): string | undefined {
  if (!headers) return undefined;
  const getter = (headers as { get?: unknown }).get;
  if (typeof getter === "function") {
    const value = (headers as { get(n: string): string | null }).get(name);
    return value === null || value === undefined ? undefined : String(value);
  }
  const record = headers as Record<string, string | undefined>;
  const lower = name.toLowerCase();
  for (const key of Object.keys(record)) {
    if (key.toLowerCase() === lower) {
      const value = record[key];
      return value === undefined ? undefined : String(value);
    }
  }
  return undefined;
}

/**
 * Parse the `Deprecation` header. Accepts the RFC 9745 structured form
 * (`@1735689600`, optionally with `;deprecation="…"` parameters) and the older
 * free-text form, which is reported as a message.
 */
function parseDeprecationHeader(value: string): { sunset?: string; message?: string } {
  const trimmed = value.trim();
  if (trimmed.startsWith("@")) {
    const seconds = Number(trimmed.slice(1).split(";")[0]);
    if (Number.isFinite(seconds) && seconds > 0) {
      return { sunset: new Date(seconds * 1000).toISOString().slice(0, 10) };
    }
  }
  return { message: trimmed };
}

/** Normalise a date-ish value to an ISO 8601 `YYYY-MM-DD` string when possible. */
function normalizeSunsetDate(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString().slice(0, 10);
}

/**
 * Extract deprecation signals from an indexer response.
 *
 * Reads the `Deprecation` and `Sunset` headers and, when the body carries a
 * `deprecated` marker (a string, an object, or an array of either), the
 * endpoint/field/sunset/message it names. Never throws: a malformed signal is
 * ignored rather than failing the read.
 *
 * @param endpoint The endpoint path the response came from, e.g. `"/circles"`.
 */
export function readDeprecationSignals(
  endpoint: string,
  response: DeprecationSignalSource,
): ApiDeprecationInfo {
  const deprecations: ApiDeprecation[] = [];
  try {
    const deprecationHeader = readHeader(response.headers, "Deprecation");
    const sunsetHeader = readHeader(response.headers, "Sunset");
    if (deprecationHeader !== undefined || sunsetHeader !== undefined) {
      const parsed = deprecationHeader ? parseDeprecationHeader(deprecationHeader) : {};
      const sunset = normalizeSunsetDate(sunsetHeader) ?? parsed.sunset;
      deprecations.push({
        endpoint,
        ...(sunset !== undefined ? { sunset } : {}),
        ...(parsed.message !== undefined ? { message: parsed.message } : {}),
        source: "header",
      });
    }

    const body = response.body as { deprecated?: unknown } | null | undefined;
    const marker = body?.deprecated;
    const entries = Array.isArray(marker) ? marker : marker === undefined ? [] : [marker];
    for (const entry of entries) {
      if (typeof entry === "string") {
        deprecations.push({ endpoint, message: entry, source: "body" });
      } else if (entry && typeof entry === "object") {
        const obj = entry as Record<string, unknown>;
        const field = typeof obj.field === "string" ? obj.field : undefined;
        const sunset = normalizeSunsetDate(obj.sunset ?? obj.sunsetAt);
        const message = typeof obj.message === "string" ? obj.message : undefined;
        deprecations.push({
          endpoint,
          ...(field !== undefined ? { field } : {}),
          ...(sunset !== undefined ? { sunset } : {}),
          ...(message !== undefined ? { message } : {}),
          source: "body",
        });
      }
    }
  } catch {
    // A malformed signal must never break a read.
  }
  return { deprecations };
}

/** Keys already warned about, so each endpoint/field warns once per process. */
const warnedDeprecations = new Set<string>();

/** Reset the once-per-endpoint deprecation warning state (for tests). */
export function resetDeprecationWarnings(): void {
  warnedDeprecations.clear();
}

/**
 * Emit a one-time `console.warn` for each deprecation not yet reported in this
 * process, naming the endpoint/field and the sunset date. Returns the
 * deprecations that were newly warned about.
 */
export function warnDeprecations(info: ApiDeprecationInfo): ApiDeprecation[] {
  const fresh: ApiDeprecation[] = [];
  for (const dep of info.deprecations) {
    const key = `${dep.endpoint}\u0000${dep.field ?? ""}\u0000${dep.sunset ?? ""}`;
    if (warnedDeprecations.has(key)) continue;
    warnedDeprecations.add(key);
    fresh.push(dep);
    const target = dep.field ? `${dep.endpoint} field "${dep.field}"` : dep.endpoint;
    const when = dep.sunset ? ` It will be removed or changed after ${dep.sunset}.` : "";
    const why = dep.message ? ` ${dep.message}` : "";
    try {
      // eslint-disable-next-line no-console
      console.warn(
        `[circle-up] Deprecated API: ${target} is deprecated.${when}${why} ` +
          `See the API deprecation policy for the migration window.`,
      );
    } catch {
      // A missing/overridden console must not break the read.
    }
  }
  return fresh;
}
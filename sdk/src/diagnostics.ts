// ─── Privacy-safe transaction diagnostics (issue #1047) ───────────────────────
//
// SDK consumers and support tooling need enough context to troubleshoot a
// failed write — which operation ran, on which network, against which hash,
// in which lifecycle phase, failing in which error category — without any
// risk of logging the material that makes a transaction replayable or a
// config secret readable: signing seeds, signed XDR envelopes, raw ScVal
// arguments, raw `CircleUpConfig`, RPC URLs, or full error strings that echo
// caller input.
//
// This module is the single serializer for that job. Its design rule is the
// opposite of a generic logger: it never walks an arbitrary object graph.
// It consumes a *typed* input whose fields it knows one by one, validates
// each against a strict shape, and emits a frozen {@link TxDiagnostic} whose
// key set is exactly {@link TX_DIAGNOSTIC_FIELDS}. Anything that fails
// validation is dropped and recorded as a fixed, caller-independent label in
// `redacted` — never as the offending value.
//
// Consumption path (nothing else is read):
//
//   TxResult / TxLogEvent / CircleUpConfig.networkPassphrase
//     → {@link diagnosticFromTxResult} / {@link diagnosticFromTxLogEvent}
//     → {@link buildTxDiagnostic} (validation + allowlist)
//     → {@link serializeTxDiagnostic} (stable-key JSON)
//
// Because every emitted value is individually shape-checked (hex-only hash,
// bounded operation label, enum error code, safe-integer ledger), a sentinel
// secret placed anywhere in the *input* — nested in `returnValue`, smuggled
// into `metadata`, embedded in `errorMessage` — cannot reach the output: those
// input fields are simply never read.

import type { TxErrorCode, TxResult } from "./types";

// ─── Constants ────────────────────────────────────────────────────────────────

/** Version of the diagnostic schema. Bump when the allowlist changes shape. */
export const TX_DIAGNOSTIC_SCHEMA_VERSION = 1;

/**
 * The complete, documented allowlist of fields a {@link TxDiagnostic} may
 * carry. Tests assert against this list; adding a field requires adding it
 * here and to `docs/DIAGNOSTICS.md`.
 */
export const TX_DIAGNOSTIC_FIELDS = [
  "schema",
  "phase",
  "network",
  "operation",
  "txHash",
  "ledger",
  "errorCode",
  "redacted",
] as const satisfies readonly string[];

/** Maximum length of the retained `operation` label. */
const MAX_OPERATION_LENGTH = 64;

/** A Stellar transaction hash: lowercase hex, bounded length. */
const TX_HASH_RE = /^[a-f0-9]{8,128}$/i;

/** A Stellar secret seed strkey (56 chars, `S…`) — never serialisable. */
const STELLAR_SECRET_SEED_RE = /^S[A-Z2-7]{55}$/;

/** A Stellar public account (G…) or contract (C…) strkey — not a label. */
const STELLAR_ADDRESS_RE = /^[GC][A-Z2-7]{55}$/;

/** An operation label: word characters plus . : - separators, bounded. */
const OPERATION_RE = /^[\w][\w.:-]{0,63}$/;

/** Every error category the SDK can report on a {@link TxResult}. */
const TX_ERROR_CODES: readonly TxErrorCode[] = [
  "invalid_argument",
  "account_not_found",
  "simulation_failed",
  "network_error",
  "try_again_later",
  "tx_rejected",
  "tx_failed",
  "stale_rpc",
  "stale_state",
  "timeout",
  "unknown",
];

// ─── Types ────────────────────────────────────────────────────────────────────

/** Network identifier derived from the config passphrase, never the passphrase. */
export type TxDiagnosticNetwork = "testnet" | "mainnet" | "unknown";

/**
 * Lifecycle phase of the write the diagnostic describes.  Mirrors the SDK's
 * `TxLogPhase` so support tooling can reconstruct `simulated → submitted →
 * confirmed | failed` funnels from diagnostics alone.
 */
export type TxDiagnosticPhase = "simulated" | "submitted" | "confirmed" | "failed";

/**
 * The safe-to-log diagnostic structure (issue #1047).
 *
 * Fields, by intent:
 *   • `schema`    — allows consumers to version-gate parsing.
 *   • `phase`     — identifies the action phase reached.
 *   • `network`   — `testnet` / `mainnet` identifier only; the passphrase and
 *                   `rpcUrl` are never included.
 *   • `operation` — short caller correlation label, when one was supplied and
 *                   it survived validation.
 *   • `txHash`    — the public transaction hash, when one exists.
 *   • `ledger`    — confirming ledger number, success only.
 *   • `errorCode` — the SDK's machine-readable error category, failure only.
 *   • `redacted`  — fixed labels naming which input fields were dropped
 *                   (e.g. `["operation", "txHash"]`). Labels come from this
 *                   module's own vocabulary, never from caller data.
 *
 * Excluded by construction: credentials, secret seeds, signed or unsigned
 * transaction XDR, ScVal arguments, raw `CircleUpConfig` contents (rpcUrl,
 * passphrase, contract addresses), correlation metadata beyond `operation`,
 * and raw error strings.
 */
export interface TxDiagnostic {
  readonly schema: typeof TX_DIAGNOSTIC_SCHEMA_VERSION;
  readonly phase: TxDiagnosticPhase;
  readonly network: TxDiagnosticNetwork;
  readonly operation?: string;
  readonly txHash?: string;
  readonly ledger?: number;
  readonly errorCode?: TxErrorCode;
  readonly redacted: readonly string[];
}

/** A sink receiving fully-serialised {@link TxDiagnostic}s. */
export type TxDiagnosticSink = (diagnostic: TxDiagnostic) => void;

/**
 * Typed input consumed by {@link buildTxDiagnostic}.
 *
 * Every field is `unknown` on purpose: the serializer validates rather than
 * trusts, and fields it does not recognise (anything outside this interface,
 * including inherited or injected properties) are never read.
 */
export interface TxDiagnosticInput {
  /** Lifecycle phase the diagnostic describes. */
  readonly phase: TxDiagnosticPhase;
  /**
   * The SDK config's network passphrase. Only mapped to a `testnet` /
   * `mainnet` identifier — the passphrase itself never reaches the output.
   */
  readonly networkPassphrase?: unknown;
  /** Caller correlation label, usually `metadata.operation`. */
  readonly operation?: unknown;
  /** Contract method name used when no operation label survives validation. */
  readonly fallbackOperation?: unknown;
  /** Transaction hash, when one exists. Hex-only; anything else is dropped. */
  readonly txHash?: unknown;
  /** Confirming ledger number. Safe integers only. */
  readonly ledger?: unknown;
  /** Error category. Only known {@link TxErrorCode} values pass. */
  readonly errorCode?: unknown;
}

// ─── Field validators ─────────────────────────────────────────────────────────

/**
 * Map a config passphrase to a network identifier.
 *
 * The passphrase is an environment-derived string that identifies a specific
 * deployment; only the coarse identifier leaves this function.
 */
export function networkIdentifier(passphrase: unknown): TxDiagnosticNetwork {
  if (typeof passphrase !== "string") return "unknown";
  if (passphrase.includes("Public Global Stellar Network")) return "mainnet";
  if (passphrase.includes("Test SDF Network")) return "testnet";
  return "unknown";
}

/** Validate the operation label; `undefined` when it must be dropped. */
function safeOperation(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_OPERATION_LENGTH) return undefined;
  if (!OPERATION_RE.test(trimmed)) return undefined;
  // A label that *is* a strkey (seed, account, contract) is never a label.
  if (STELLAR_SECRET_SEED_RE.test(trimmed) || STELLAR_ADDRESS_RE.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

/** Validate a transaction hash; `undefined` when it must be dropped. */
function safeTxHash(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!TX_HASH_RE.test(value)) return undefined;
  return value.toLowerCase();
}

/** Validate a ledger number; `undefined` when it must be dropped. */
function safeLedger(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    return undefined;
  }
  return value;
}

/** Validate an error category; `undefined` when it must be dropped. */
function safeErrorCode(value: unknown): TxErrorCode | undefined {
  return typeof value === "string" &&
    (TX_ERROR_CODES as readonly string[]).includes(value)
    ? (value as TxErrorCode)
    : undefined;
}

// ─── Serializer ──────────────────────────────────────────────────────────────

/**
 * Build a {@link TxDiagnostic} from typed input.
 *
 * This is the security boundary of issue #1047. Guarantees:
 *
 *  1. **Allowlist only** — the output object is assembled field by field in
 *     this function; unknown input properties are never copied, so injected
 *     keys (`__proto__`, `constructor`, …) cannot reach the output.
 *  2. **No recursion** — input objects are never traversed; nested values
 *     (a sentinel secret inside `returnValue`, inside `metadata`, inside a
 *     raw config) are invisible to the serializer because only the named
 *     scalar fields above are read.
 *  3. **Per-field validation** — hash must be hex, ledger a safe integer,
 *     error code a known category, operation a short label that is not a
 *     strkey or seed.
 *  4. **Fail-safe dropping** — a rejected field contributes only a fixed label
 *     to `redacted`; the rejected value itself is discarded.
 *
 * The input is never mutated; the output is frozen.
 */
export function buildTxDiagnostic(input: TxDiagnosticInput): TxDiagnostic {
  const redacted: string[] = [];

  const operation = safeOperation(input.operation);
  if (input.operation !== undefined && operation === undefined) {
    redacted.push("operation");
  }

  const fallback = operation ?? safeOperation(input.fallbackOperation);

  const txHash = safeTxHash(input.txHash);
  if (input.txHash !== undefined && txHash === undefined) redacted.push("txHash");

  const ledger = safeLedger(input.ledger);
  if (input.ledger !== undefined && ledger === undefined) redacted.push("ledger");

  const errorCode = safeErrorCode(input.errorCode);
  if (input.errorCode !== undefined && errorCode === undefined) {
    redacted.push("errorCode");
  }

  // Assembled key by key — never via spread/copy of any input object.
  const diagnostic: TxDiagnostic = Object.freeze({
    schema: TX_DIAGNOSTIC_SCHEMA_VERSION,
    phase: input.phase,
    network: networkIdentifier(input.networkPassphrase),
    ...(fallback !== undefined ? { operation: fallback } : {}),
    ...(txHash !== undefined ? { txHash } : {}),
    ...(ledger !== undefined ? { ledger } : {}),
    ...(errorCode !== undefined ? { errorCode } : {}),
    redacted: Object.freeze(redacted),
  });

  return diagnostic;
}

/**
 * Serialise a {@link TxDiagnostic} to JSON with a stable key order matching
 * {@link TX_DIAGNOSTIC_FIELDS}.
 *
 * As a last-line defence the serialised text is scanned for a Stellar secret
 * seed pattern; if one somehow appears (it cannot, given per-field
 * validation), the offending fields are dropped and the diagnostic is
 * rebuilt from its safe scalar subset rather than emitted.
 */
export function serializeTxDiagnostic(diagnostic: TxDiagnostic): string {
  const ordered: Record<string, unknown> = {
    schema: diagnostic.schema,
    phase: diagnostic.phase,
    network: diagnostic.network,
  };
  if (diagnostic.operation !== undefined) ordered.operation = diagnostic.operation;
  if (diagnostic.txHash !== undefined) ordered.txHash = diagnostic.txHash;
  if (diagnostic.ledger !== undefined) ordered.ledger = diagnostic.ledger;
  if (diagnostic.errorCode !== undefined) ordered.errorCode = diagnostic.errorCode;
  ordered.redacted = diagnostic.redacted;

  let text: string;
  try {
    text = JSON.stringify(ordered);
  } catch {
    // Frozen structures of scalars cannot fail to serialise; stay safe anyway.
    text = JSON.stringify({
      schema: TX_DIAGNOSTIC_SCHEMA_VERSION,
      phase: "failed",
      network: "unknown",
      redacted: ["unserializable"],
    });
  }

  if (STELLAR_SECRET_SEED_RE.test(text)) {
    // Defensive rebuild without any free-form string field.
    return JSON.stringify({
      schema: diagnostic.schema,
      phase: diagnostic.phase,
      network: diagnostic.network,
      errorCode: diagnostic.errorCode,
      redacted: [...diagnostic.redacted, "operation", "txHash"],
    });
  }
  return text;
}

// ─── Typed adapters ──────────────────────────────────────────────────────────

/**
 * Context the adapters accept alongside a result or log event.
 *
 * `operation` is an explicit caller label; `method` is the contract method
 * name used as a fallback label when no operation survived sanitisation.
 */
export interface TxDiagnosticContext {
  readonly operation?: unknown;
  readonly method?: unknown;
  readonly networkPassphrase?: unknown;
}

/**
 * Produce a {@link TxDiagnostic} from a {@link TxResult}.
 *
 * Consumed fields, and nothing else: `success`, `txHash`, `ledger`,
 * `errorCode`, and the already-sanitised `metadata.operation` as a label
 * fallback. `returnValue`, `errorMessage`, `mismatches`, and every other
 * result field are deliberately unread — `returnValue` may encode contract
 * state and `errorMessage` echoes raw RPC/host text.
 */
export function diagnosticFromTxResult(
  result: TxResult,
  context: TxDiagnosticContext = {},
): TxDiagnostic {
  // Typed read of the single permitted metadata key — never the whole bag.
  const metadataOperation =
    result.metadata && typeof result.metadata.operation === "string"
      ? result.metadata.operation
      : undefined;

  return buildTxDiagnostic({
    phase: result.success ? "confirmed" : "failed",
    networkPassphrase: context.networkPassphrase,
    operation: context.operation ?? metadataOperation,
    fallbackOperation: context.method,
    txHash: result.txHash || undefined,
    ledger: result.success ? result.ledger : undefined,
    errorCode: result.success ? undefined : result.errorCode,
  });
}

/** The minimal shape of a structured tx log event the adapter reads. */
interface DiagnosticLogEventLike {
  readonly phase: TxDiagnosticPhase;
  readonly method?: unknown;
  readonly txHash?: unknown;
  readonly ledger?: unknown;
  readonly errorCode?: unknown;
  readonly metadata?: { readonly operation?: unknown };
}

/**
 * Produce a {@link TxDiagnostic} from a structured tx log event.
 *
 * Reads only `phase`, `method`, `txHash`, `ledger`, `errorCode`, and the
 * `metadata.operation` label. `contractId` / `ctx` (raw addresses) are never
 * copied into a diagnostic.
 */
export function diagnosticFromTxLogEvent(
  event: DiagnosticLogEventLike,
  context: TxDiagnosticContext = {},
): TxDiagnostic {
  const metadataOperation =
    typeof event.metadata?.operation === "string"
      ? event.metadata.operation
      : undefined;

  return buildTxDiagnostic({
    phase: event.phase,
    networkPassphrase: context.networkPassphrase,
    operation: context.operation ?? metadataOperation,
    fallbackOperation: event.method ?? context.method,
    txHash: event.txHash,
    ledger: event.ledger,
    errorCode: event.errorCode,
  });
}

// ─── Type guard ───────────────────────────────────────────────────────────────

/**
 * Narrows an unknown value to {@link TxDiagnostic}.
 *
 * Structural check only — useful when a support payload arrives over the wire
 * and a consumer wants to validate it against the documented field set
 * before trusting it.
 */
export function isTxDiagnostic(value: unknown): value is TxDiagnostic {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    v.schema === TX_DIAGNOSTIC_SCHEMA_VERSION &&
    typeof v.phase === "string" &&
    ["simulated", "submitted", "confirmed", "failed"].includes(v.phase) &&
    typeof v.network === "string" &&
    ["testnet", "mainnet", "unknown"].includes(v.network) &&
    Array.isArray(v.redacted) &&
    Object.keys(v).every((key) =>
      (TX_DIAGNOSTIC_FIELDS as readonly string[]).includes(key),
    )
  );
}

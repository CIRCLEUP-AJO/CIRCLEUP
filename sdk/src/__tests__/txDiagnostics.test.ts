/**
 * Tests for the privacy-safe transaction diagnostic serializer (issue #1047).
 *
 * Two concerns are covered:
 *
 *   1. The pure serializer (`buildTxDiagnostic`,
 *      `diagnosticFromTxResult`, `diagnosticFromTxLogEvent`,
 *      `serializeTxDiagnostic`, `isTxDiagnostic`) — the allowlist contract
 *      itself: exact field set, per-field validation, network identifier
 *      mapping, and — the acceptance criterion — sentinel secret values
 *      planted in nested input proving they cannot appear in the serialized
 *      output.
 *
 *   2. The write path — that a sink registered via
 *      `CircleUpClient.setDiagnosticSink` receives exactly one diagnostic per
 *      lifecycle phase, that a throwing sink never changes the transaction
 *      result, and that secrets passed inside caller metadata never reach it.
 *
 * No real RPC calls are made — every network method is stubbed via vi.spyOn on
 * the prototype, mirroring txMetadata.test.ts.
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import { SorobanRpc, xdr } from "@stellar/stellar-sdk";
import { CircleUpClient, type PollConfig, type WriteOptions } from "../client";
import type { TxResult } from "../types";
import {
  TX_DIAGNOSTIC_FIELDS,
  TX_DIAGNOSTIC_SCHEMA_VERSION,
  buildTxDiagnostic,
  diagnosticFromTxLogEvent,
  diagnosticFromTxResult,
  isTxDiagnostic,
  networkIdentifier,
  serializeTxDiagnostic,
} from "../diagnostics";
import {
  CIRCLE_ADDR,
  FAST_POLL,
  MEMBER_A,
  MOCK_ACCOUNT,
  SDK_CONFIG,
  simulationError,
  simulationSuccess,
  testKeypair,
} from "./fixtures";

// ─── Sentinels ──────────────────────────────────────────────────────────────
//
// Secret-looking values planted in inputs. Every assertion below checks these
// exact strings are absent from serialized diagnostic output.

const SENTINEL_SEED = testKeypair(31).secret(); // real S… strkey shape
const SENTINEL_ENV = "SENTINEL_ENV_SECRET_9f1a";
const SENTINEL_SIGNED_XDR = "AAAAAgXAAAAC" + "SENTINEL_XDR_BLOB".repeat(40);

function expectNoSentinels(serialized: string): void {
  expect(serialized).not.toContain(SENTINEL_SEED);
  expect(serialized).not.toContain(SENTINEL_ENV);
  expect(serialized).not.toContain(SENTINEL_SIGNED_XDR.slice(0, 24));
  // Shape-level guard: no seed-shaped strkey anywhere in the payload.
  expect(serialized).not.toMatch(/S[A-Z2-7]{55}/);
}

// ─── buildTxDiagnostic — allowlist ──────────────────────────────────────────

describe("buildTxDiagnostic — documented safe field set", () => {
  it("emits only allowlisted keys for a confirmed diagnostic", () => {
    const d = buildTxDiagnostic({
      phase: "confirmed",
      networkPassphrase: SDK_CONFIG.networkPassphrase,
      operation: "ui-contribute",
      fallbackOperation: "contribute",
      txHash: "aabbccdd00112233445566778899aabbccdd0011",
      ledger: 4_321,
    });

    expect(Object.keys(d)).toEqual(
      expect.arrayContaining([...TX_DIAGNOSTIC_FIELDS]),
    );
    // Every emitted key is in the allowlist (no extras, no injected keys).
    for (const key of Object.keys(d)) {
      expect(TX_DIAGNOSTIC_FIELDS).toContain(key);
    }
    expect(d.schema).toBe(TX_DIAGNOSTIC_SCHEMA_VERSION);
    expect(d.phase).toBe("confirmed");
    expect(d.network).toBe("testnet");
    expect(d.operation).toBe("ui-contribute");
    expect(d.txHash).toBe("aabbccdd00112233445566778899aabbccdd0011");
    expect(d.ledger).toBe(4_321);
    expect(d.errorCode).toBeUndefined();
    expect(d.redacted).toEqual([]);
  });

  it("carries phase and error category on a failure — enough to troubleshoot", () => {
    const d = buildTxDiagnostic({
      phase: "failed",
      networkPassphrase: SDK_CONFIG.networkPassphrase,
      operation: "ui-join",
      fallbackOperation: "join",
      txHash: "ff00ff00ff00ff00",
      errorCode: "simulation_failed",
    });

    expect(d.phase).toBe("failed");
    expect(d.errorCode).toBe("simulation_failed");
    expect(d.ledger).toBeUndefined();
  });

  it("falls back to the contract method when no operation label is supplied", () => {
    const d = buildTxDiagnostic({
      phase: "submitted",
      networkPassphrase: SDK_CONFIG.networkPassphrase,
      fallbackOperation: "mark_default",
      txHash: "0123456789abcdef",
    });
    expect(d.operation).toBe("mark_default");
  });

  it("returns a frozen object", () => {
    const d = buildTxDiagnostic({ phase: "simulated" });
    expect(Object.isFrozen(d)).toBe(true);
    expect(Object.isFrozen(d.redacted)).toBe(true);
  });

  it("ignores unknown and injected input properties", () => {
    const input = {
      phase: "confirmed" as const,
      networkPassphrase: SDK_CONFIG.networkPassphrase,
      operation: "ui-close",
      // Junk that must never be copied through.
      extra: SENTINEL_ENV,
      __proto__: undefined,
      constructor: "should-not-appear",
      returnValue: { nested: SENTINEL_SIGNED_XDR },
      errorMessage: `raw ${SENTINEL_ENV} message`,
    } as unknown as Parameters<typeof buildTxDiagnostic>[0];

    const d = buildTxDiagnostic(input);
    const serialized = serializeTxDiagnostic(d);
    expectNoSentinels(serialized);
    expect(serialized).not.toContain("constructor");
    expect(Object.keys(d)).not.toContain("returnValue");
  });
});

// ─── Per-field validation ────────────────────────────────────────────────────

describe("buildTxDiagnostic — field validation and redaction labels", () => {
  it("maps the passphrase to a network identifier without leaking it", () => {
    expect(networkIdentifier("Test SDF Network ; September 2015")).toBe("testnet");
    expect(networkIdentifier("Public Global Stellar Network ; September 2015")).toBe("mainnet");
    expect(networkIdentifier(undefined)).toBe("unknown");

    // The raw passphrase itself — an environment-derived string — must never
    // appear in a serialized diagnostic, on either network.
    for (const passphrase of [
      "Test SDF Network ; September 2015",
      "Public Global Stellar Network ; September 2015",
    ]) {
      const d = buildTxDiagnostic({ phase: "confirmed", networkPassphrase: passphrase });
      const serialized = serializeTxDiagnostic(d);
      expect(serialized).not.toContain(passphrase);
      expect(serialized).not.toContain("stellar.org");
      expect(serialized).not.toContain("rpcUrl");
    }
  });

  it("drops a tx hash that is not hex", () => {
    const d = buildTxDiagnostic({
      phase: "failed",
      txHash: "not-a-hash-" + SENTINEL_SIGNED_XDR,
      errorCode: "tx_failed",
    });
    expect(d.txHash).toBeUndefined();
    expect(d.redacted).toContain("txHash");
  });

  it("drops a non-safe-integer ledger", () => {
    const d = buildTxDiagnostic({ phase: "confirmed", ledger: 1.5 });
    expect(d.ledger).toBeUndefined();
    expect(d.redacted).toContain("ledger");
  });

  it("drops an unknown error category", () => {
    const d = buildTxDiagnostic({ phase: "failed", errorCode: "made_up_code" });
    expect(d.errorCode).toBeUndefined();
    expect(d.redacted).toContain("errorCode");
  });

  it("drops an operation label that is a seed-shaped strkey", () => {
    const d = buildTxDiagnostic({ phase: "submitted", operation: SENTINEL_SEED });
    expect(d.operation).toBeUndefined();
    expect(d.redacted).toContain("operation");
  });

  it("drops an operation label that is an address (G… or C…)", () => {
    const address = testKeypair(32).publicKey();
    const d = buildTxDiagnostic({ phase: "submitted", operation: address });
    expect(d.operation).toBeUndefined();
    expect(d.redacted).toContain("operation");
  });

  it("drops an over-long operation label (likely a payload)", () => {
    const d = buildTxDiagnostic({ phase: "submitted", operation: "x".repeat(65) });
    expect(d.operation).toBeUndefined();
  });

  it("accepts every documented error category", () => {
    const codes = [
      "invalid_argument", "account_not_found", "simulation_failed", "network_error",
      "try_again_later", "tx_rejected", "tx_failed", "stale_rpc", "stale_state",
      "timeout", "unknown",
    ] as const;
    for (const code of codes) {
      const d = buildTxDiagnostic({ phase: "failed", errorCode: code });
      expect(d.errorCode).toBe(code);
    }
  });
});

// ─── diagnosticFromTxResult — sentinel secrets nested in the input ───────────

describe("diagnosticFromTxResult — nested sentinel inputs", () => {
  const context = { networkPassphrase: SDK_CONFIG.networkPassphrase };

  it("emits the safe field set for a success and reads no raw fields", () => {
    const result: TxResult = {
      success: true,
      txHash: "abcdef0123456789abcdef0123456789",
      ledger: 512,
      // returnValue may encode contract state — never read by the serializer.
      returnValue: { nested: { secret: SENTINEL_SEED, xdr: SENTINEL_SIGNED_XDR } },
      metadata: { operation: "ui-contribute", attempt: 2 },
    };

    const d = diagnosticFromTxResult(result, { ...context, method: "contribute" });

    expect(d.phase).toBe("confirmed");
    expect(d.txHash).toBe("abcdef0123456789abcdef0123456789");
    expect(d.ledger).toBe(512);
    // Only the `operation` key of metadata is consumed — never the whole bag.
    expect(d.operation).toBe("ui-contribute");
    expect(Object.keys(d)).not.toContain("attempt");
    expectNoSentinels(serializeTxDiagnostic(d));
  });

  it("emits phase failed plus the error category for a failure", () => {
    const result: TxResult = {
      success: false,
      txHash: "",
      errorMessage: `Account ${SENTINEL_SEED} not found — ${SENTINEL_ENV}`,
      errorCode: "account_not_found",
      metadata: { operation: "ui-join" },
    };

    const d = diagnosticFromTxResult(result, context);

    expect(d.phase).toBe("failed");
    expect(d.errorCode).toBe("account_not_found");
    // Pre-submission failure: empty hash collapses to an absent field.
    expect(d.txHash).toBeUndefined();
    expect(d.operation).toBe("ui-join");
    expectNoSentinels(serializeTxDiagnostic(d));
  });

  it("uses the failure's hash and category when a hash exists", () => {
    const result: TxResult = {
      success: false,
      txHash: "deadbeefdeadbeef",
      errorMessage: "Transaction failed on-chain",
      errorCode: "tx_failed",
      mismatches: undefined,
    };
    const d = diagnosticFromTxResult(result, context);
    expect(d.txHash).toBe("deadbeefdeadbeef");
    expect(d.errorCode).toBe("tx_failed");
  });

  it("falls back to metadata.operation then the method for the label", () => {
    const withMetadata = diagnosticFromTxResult(
      { success: true, txHash: "0011223344556677", ledger: 1 },
      { ...context, method: "payout" },
    );
    expect(withMetadata.operation).toBe("payout");

    const withOperation = diagnosticFromTxResult(
      { success: true, txHash: "0011223344556677", ledger: 1 },
      { ...context, operation: "batch-job", method: "payout" },
    );
    expect(withOperation.operation).toBe("batch-job");
  });

  it("never emits a stale_state diagnostic's mismatch payload", () => {
    const result: TxResult = {
      success: false,
      txHash: "",
      errorMessage: "stale",
      errorCode: "stale_state",
      mismatches: [{ field: "roundIndex", expected: 2, actual: 3 }],
      metadata: { operation: "ui-contribute" },
    };
    const d = diagnosticFromTxResult(result, context);
    const serialized = serializeTxDiagnostic(d);
    expect(serialized).not.toContain("roundIndex");
    expect(serialized).not.toContain("mismatches");
  });
});

// ─── diagnosticFromTxLogEvent ────────────────────────────────────────────────

describe("diagnosticFromTxLogEvent", () => {
  const context = { networkPassphrase: SDK_CONFIG.networkPassphrase };

  it("maps a log event onto the diagnostic allowlist without contract context", () => {
    const d = diagnosticFromTxLogEvent(
      {
        phase: "failed",
        method: "contribute",
        contractId: CIRCLE_ADDR, // raw address — must not survive
        ctx: `${CIRCLE_ADDR}.contribute`,
        txHash: "cafebabecafebabecafebabecafebabe",
        errorCode: "network_error",
        metadata: { operation: "ui-contribute" },
      },
      context,
    );

    expect(d.phase).toBe("failed");
    expect(d.operation).toBe("ui-contribute");
    expect(d.errorCode).toBe("network_error");
    expect(d.txHash).toBe("cafebabecafebabecafebabecafebabe");
    const serialized = serializeTxDiagnostic(d);
    expect(serialized).not.toContain(CIRCLE_ADDR);
    expectNoSentinels(serialized);
  });
});

// ─── serializeTxDiagnostic / isTxDiagnostic ─────────────────────────────────

describe("serializeTxDiagnostic and isTxDiagnostic", () => {
  it("serialises with stable allowlist key order and round-trips", () => {
    const d = diagnosticFromTxResult(
      { success: true, txHash: "0123456789abcdef", ledger: 9 },
      { networkPassphrase: SDK_CONFIG.networkPassphrase, method: "join" },
    );
    const text = serializeTxDiagnostic(d);
    const parsed = JSON.parse(text);
    expect(Object.keys(parsed)).toEqual([
      "schema", "phase", "network", "operation", "txHash", "ledger", "redacted",
    ]);
    expect(isTxDiagnostic(parsed)).toBe(true);
  });

  it("recognises only allowlist-shaped payloads", () => {
    expect(isTxDiagnostic(null)).toBe(false);
    expect(isTxDiagnostic("text")).toBe(false);
    expect(isTxDiagnostic({ schema: 99, phase: "failed", network: "unknown", redacted: [] })).toBe(false);
    // An extra, non-allowlisted key invalidates the payload.
    expect(
      isTxDiagnostic({
        schema: TX_DIAGNOSTIC_SCHEMA_VERSION,
        phase: "failed",
        network: "testnet",
        redacted: [],
        rpcUrl: "https://soroban-testnet.stellar.org",
      }),
    ).toBe(false);
  });
});

// ─── Write-path harness ──────────────────────────────────────────────────────

const CONTRACT_ID = CIRCLE_ADDR;
const METHOD = "join";

class TestClient extends CircleUpClient {
  callBuildAndSend(options?: WriteOptions, method: string = METHOD) {
    return this.buildAndSend(MEMBER_A, CONTRACT_ID, method, [], options);
  }
}

function makeClient(poll: PollConfig = FAST_POLL) {
  return new TestClient(SDK_CONFIG, poll);
}

const DIAG_HASH = "abcd0123abcd0123abcd0123abcd0123";

function mockSendOk(hash = DIAG_HASH) {
  return { status: "PENDING", hash } as any;
}

function mockGetTxSuccess(ledger = 77, returnValue?: xdr.ScVal) {
  return {
    status: SorobanRpc.Api.GetTransactionStatus.SUCCESS,
    ledger,
    returnValue,
  } as any;
}

function stubHappyPath(hash = DIAG_HASH, ledger = 77) {
  vi.spyOn(SorobanRpc.Server.prototype, "getAccount").mockResolvedValue(MOCK_ACCOUNT);
  vi.spyOn(SorobanRpc.Server.prototype, "simulateTransaction").mockResolvedValue(
    simulationSuccess(),
  );
  vi.spyOn(SorobanRpc.Server.prototype, "sendTransaction").mockResolvedValue(
    mockSendOk(hash),
  );
  vi.spyOn(SorobanRpc.Server.prototype, "getTransaction").mockResolvedValue(
    mockGetTxSuccess(ledger),
  );
}

afterEach(() => vi.restoreAllMocks());

// ─── Sink wiring through the write path ─────────────────────────────────────

describe("setDiagnosticSink — write-path emissions", () => {
  it("emits simulated → submitted → confirmed, terminal event carrying the phase", async () => {
    stubHappyPath("aaaa0000aaaa0000", 88);
    const diagnostics: string[] = [];
    const client = makeClient().setDiagnosticSink((d) => {
      diagnostics.push(serializeTxDiagnostic(d));
    });

    const result = await client.callBuildAndSend({
      metadata: { operation: "ui-join", uiRequestId: "req_77" },
    });

    expect(result.success).toBe(true);
    expect(diagnostics).toHaveLength(3);

    const events = diagnostics.map((text) => JSON.parse(text));
    expect(events.map((e) => e.phase)).toEqual(["simulated", "submitted", "confirmed"]);
    expect(events[0].txHash).toBeUndefined();
    expect(events[1].txHash).toBe("aaaa0000aaaa0000");
    expect(events[2].txHash).toBe("aaaa0000aaaa0000");
    expect(events[2].ledger).toBe(88);
    for (const e of events) {
      expect(e.network).toBe("testnet");
      expect(e.operation).toBe("ui-join");
      // Only the operation label survives from metadata — not the request id.
      expect(JSON.stringify(e)).not.toContain("req_77");
      expectNoSentinels(JSON.stringify(e));
    }
  });

  it("emits a single failed diagnostic with the error category for a pre-submission failure", async () => {
    vi.spyOn(SorobanRpc.Server.prototype, "getAccount").mockRejectedValue(
      new Error("404 not found"),
    );
    const events: unknown[] = [];
    const client = makeClient().setDiagnosticSink((d) => events.push(d));

    await client.callBuildAndSend({ metadata: { operation: "ui-join" } });

    expect(events).toHaveLength(1);
    const d = events[0] as any;
    expect(d.phase).toBe("failed");
    expect(d.errorCode).toBe("account_not_found");
    expect(d.txHash).toBeUndefined();
    expect(d.operation).toBe("ui-join");
  });

  it("emits a failed diagnostic with the hash for an on-chain failure", async () => {
    vi.spyOn(SorobanRpc.Server.prototype, "getAccount").mockResolvedValue(MOCK_ACCOUNT);
    vi.spyOn(SorobanRpc.Server.prototype, "simulateTransaction").mockResolvedValue(
      simulationError('HostError\n  panic called with: "round not started"'),
    );
    const events: unknown[] = [];
    const client = makeClient().setDiagnosticSink((d) => events.push(d));

    await client.callBuildAndSend();

    expect(events).toHaveLength(1);
    const d = events[0] as any;
    expect(d.phase).toBe("failed");
    expect(d.errorCode).toBe("simulation_failed");
  });

  it("never hands a secret to the sink, even when one rides in the metadata", async () => {
    stubHappyPath();
    const seen: string[] = [];
    const client = makeClient().setDiagnosticSink((d) => {
      seen.push(serializeTxDiagnostic(d));
    });

    await client.callBuildAndSend({
      metadata: { operation: "ui-join", sourceSecret: SENTINEL_SEED, ref: SENTINEL_SEED },
    });

    expect(seen.length).toBeGreaterThan(0);
    for (const text of seen) expectNoSentinels(text);
  });

  it("a throwing sink never changes the transaction result", async () => {
    stubHappyPath("bbbb0000bbbb0000", 99);
    const client = makeClient().setDiagnosticSink(() => {
      throw new Error("sink blew up");
    });

    const result = await client.callBuildAndSend();

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.txHash).toBe("bbbb0000bbbb0000");
      expect(result.ledger).toBe(99);
    }
  });

  it("setDiagnosticSink(undefined) detaches a previously registered sink", async () => {
    stubHappyPath();
    const events: unknown[] = [];
    const client = makeClient().setDiagnosticSink((d) => events.push(d));
    client.setDiagnosticSink(undefined);

    await client.callBuildAndSend();
    expect(events).toHaveLength(0);
  });

  it("emits a failed diagnostic when argument encoding fails before submission", async () => {
    class EncodingClient extends CircleUpClient {
      callEncodeAndSend() {
        return this.encodeAndSend(
          MEMBER_A,
          CONTRACT_ID,
          "join",
          () => {
            throw new TypeError(`scAddress: "${SENTINEL_SEED}" is not a Stellar address.`);
          },
          { metadata: { operation: "ui-join" } },
        );
      }
    }

    const events: unknown[] = [];
    const client = new EncodingClient(SDK_CONFIG, FAST_POLL);
    client.setDiagnosticSink((d) => events.push(d));

    const result = await client.callEncodeAndSend();

    expect(result.success).toBe(false);
    expect(events).toHaveLength(1);
    const d = events[0] as any;
    expect(d.phase).toBe("failed");
    expect(d.errorCode).toBe("invalid_argument");
    expectNoSentinels(serializeTxDiagnostic(d));
  });

  it("toDiagnostic maps an existing result for support payloads", async () => {
    stubHappyPath("cccc0000cccc0000", 101);
    const client = makeClient();
    const result = await client.callBuildAndSend({
      metadata: { operation: "ui-join" },
    });

    const d = client.toDiagnostic(result);
    expect(d.phase).toBe("confirmed");
    expect(d.network).toBe("testnet");
    expect(d.operation).toBe("ui-join");
    expect(d.txHash).toBe("cccc0000cccc0000");
    expect(d.ledger).toBe(101);
    expectNoSentinels(serializeTxDiagnostic(d));
  });
});

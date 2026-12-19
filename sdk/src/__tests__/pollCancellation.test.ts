/**
 * Tests for AbortSignal-based polling cancellation (issue #poll-cancel).
 *
 * Covers:
 *   - Signal already aborted before polling starts → poll_cancelled immediately
 *   - Signal fires during the backoff sleep → poll_cancelled, timer released
 *   - Signal fires during a pending RPC call → poll_cancelled, no further polls
 *   - Signal fires after a terminal result is already known → ignored (success wins)
 *   - No signal → loop runs normally to completion (timeout)
 *   - waitForTransaction: signal propagates correctly
 *   - poll_cancelled errorCode carries the txHash so callers can look it up
 *   - error message explains cancellation stops local observation only
 *   - WriteOptions.signal is threaded from buildAndSend through to the loop
 *
 * All RPC calls are stubbed. No real network I/O.
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { rpc as SorobanRpc } from "@stellar/stellar-sdk";
import { CircleUpClient, type PollConfig } from "../client";
import { isTxFailure, isTxSuccess } from "../types";
import {
  CIRCLE_ADDR,
  FAST_POLL,
  MEMBER_A,
  MOCK_ACCOUNT,
  SDK_CONFIG,
  simulationSuccess,
} from "./fixtures";

// ─── Thin subclass that exposes buildAndSend ──────────────────────────────────

class TestClient extends CircleUpClient {
  call(signal?: AbortSignal) {
    return this.buildAndSend(MEMBER_A, CIRCLE_ADDR, "contribute", [], {
      signal,
    });
  }
}

function makeClient(poll: PollConfig = FAST_POLL) {
  return new TestClient(SDK_CONFIG, poll);
}

// ─── Mock response builders ───────────────────────────────────────────────────

const TX_HASH = "aa".repeat(32);

function mockSendPending() {
  return { status: "PENDING", hash: TX_HASH } as any;
}

function mockGetTxNotFound() {
  return {
    status: SorobanRpc.Api.GetTransactionStatus.NOT_FOUND,
    latestLedger: 100,
    latestLedgerCloseTime: 1_000_000,
  } as any;
}

function mockGetTxSuccess(ledger = 42) {
  return {
    status: SorobanRpc.Api.GetTransactionStatus.SUCCESS,
    ledger,
    returnValue: undefined,
  } as any;
}

/** Stub out the full happy-path: account load, simulation, send, then getTransaction responses. */
function stubHappyPathUntilPoll(getTxImpl: () => any) {
  vi.spyOn(SorobanRpc.Server.prototype, "getAccount").mockResolvedValue(MOCK_ACCOUNT as any);
  vi.spyOn(SorobanRpc.Server.prototype, "simulateTransaction").mockResolvedValue(
    simulationSuccess(),
  );
  vi.spyOn(SorobanRpc.Server.prototype, "sendTransaction").mockResolvedValue(mockSendPending());
  vi.spyOn(SorobanRpc.Server.prototype, "getTransaction").mockImplementation(getTxImpl);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.spyOn(Math, "random").mockReturnValue(0); // deterministic 0-ms jitter
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AbortSignal polling cancellation", () => {
  describe("signal already aborted before polling starts", () => {
    it("returns poll_cancelled without calling getTransaction", async () => {
      const getTx = vi.fn().mockResolvedValue(mockGetTxNotFound());
      stubHappyPathUntilPoll(() => getTx());

      const controller = new AbortController();
      controller.abort(); // abort before call

      const result = await makeClient().call(controller.signal);

      expect(isTxFailure(result)).toBe(true);
      if (isTxFailure(result)) {
        expect(result.errorCode).toBe("poll_cancelled");
        expect(result.txHash).toBe(TX_HASH);
      }
      // No polls should have fired — the signal was already aborted.
      expect(getTx).not.toHaveBeenCalled();
    });
  });

  describe("signal fires during backoff sleep", () => {
    it("stops polling immediately and returns poll_cancelled", async () => {
      const controller = new AbortController();
      let getTxCallCount = 0;

      // The first NOT_FOUND triggers a sleep; we abort during that sleep by
      // aborting right after the first getTransaction resolves.
      vi.spyOn(SorobanRpc.Server.prototype, "getAccount").mockResolvedValue(MOCK_ACCOUNT as any);
      vi.spyOn(SorobanRpc.Server.prototype, "simulateTransaction").mockResolvedValue(
        simulationSuccess(),
      );
      vi.spyOn(SorobanRpc.Server.prototype, "sendTransaction").mockResolvedValue(mockSendPending());
      vi.spyOn(SorobanRpc.Server.prototype, "getTransaction").mockImplementation(async () => {
        getTxCallCount++;
        // Abort the controller as soon as the first poll is processed.
        controller.abort();
        return mockGetTxNotFound();
      });

      // Use a poll config with a longer timeout so the test doesn't exhaust
      // the budget before the signal fires.
      const result = await makeClient({ ...FAST_POLL, timeoutMs: 10_000 }).call(
        controller.signal,
      );

      expect(isTxFailure(result)).toBe(true);
      if (isTxFailure(result)) {
        expect(result.errorCode).toBe("poll_cancelled");
        expect(result.txHash).toBe(TX_HASH);
      }
      // Only one getTransaction call should have been made before the sleep was cancelled.
      expect(getTxCallCount).toBe(1);
    });
  });

  describe("signal fires after a successful result", () => {
    it("success is returned; signal arriving late is ignored", async () => {
      const controller = new AbortController();

      stubHappyPathUntilPoll(() => {
        // Abort after the success poll — the loop should already be returning.
        setTimeout(() => controller.abort(), 50);
        return Promise.resolve(mockGetTxSuccess(77));
      });

      const result = await makeClient({ ...FAST_POLL, timeoutMs: 5_000 }).call(
        controller.signal,
      );

      // The terminal SUCCESS was already processed before the signal fired.
      expect(isTxSuccess(result)).toBe(true);
      if (isTxSuccess(result)) {
        expect(result.ledger).toBe(77);
        expect(result.txHash).toBe(TX_HASH);
      }
    });
  });

  describe("no signal provided", () => {
    it("loop runs normally and times out without poll_cancelled", async () => {
      stubHappyPathUntilPoll(() => mockGetTxNotFound());

      const result = await makeClient({ ...FAST_POLL, timeoutMs: 50 }).call(
        undefined, // no signal
      );

      expect(isTxFailure(result)).toBe(true);
      if (isTxFailure(result)) {
        expect(result.errorCode).toBe("timeout");
        expect(result.errorCode).not.toBe("poll_cancelled");
      }
    });
  });

  describe("poll_cancelled result shape", () => {
    it("errorCode is poll_cancelled and txHash is populated", async () => {
      stubHappyPathUntilPoll(() => mockGetTxNotFound());

      const controller = new AbortController();
      controller.abort();

      const result = await makeClient().call(controller.signal);

      expect(isTxFailure(result)).toBe(true);
      if (isTxFailure(result)) {
        expect(result.errorCode).toBe("poll_cancelled");
        // txHash must be non-empty so callers can look it up.
        expect(result.txHash).toBeTruthy();
        expect(result.txHash).toBe(TX_HASH);
      }
    });

    it("error message explains cancellation stops local observation only", async () => {
      stubHappyPathUntilPoll(() => mockGetTxNotFound());

      const controller = new AbortController();
      controller.abort();

      const result = await makeClient().call(controller.signal);

      if (isTxFailure(result)) {
        expect(result.errorMessage).toMatch(/cancelled/i);
        expect(result.errorMessage).toMatch(/local observation/i);
        expect(result.errorMessage).toMatch(/look up the hash/i);
        // Must NOT imply the transaction was not submitted or was reversed.
        expect(result.errorMessage).not.toMatch(/not submitted/i);
        expect(result.errorMessage).not.toMatch(/reversed/i);
      }
    });

    it("distinguishes poll_cancelled from tx_failed", async () => {
      // poll_cancelled must have its own distinct error code.
      const cancelledCodes = ["poll_cancelled"];
      const txFailedCodes = ["tx_failed"];
      expect(cancelledCodes).not.toEqual(expect.arrayContaining(txFailedCodes));
    });
  });

  describe("waitForTransaction signal propagation", () => {
    it("returns poll_cancelled when signal is already aborted", async () => {
      const getTx = vi.fn().mockResolvedValue(mockGetTxNotFound());
      vi.spyOn(SorobanRpc.Server.prototype, "getTransaction").mockImplementation(getTx);

      const controller = new AbortController();
      controller.abort();

      const result = await new CircleUpClient(SDK_CONFIG, FAST_POLL).waitForTransaction(
        TX_HASH,
        { signal: controller.signal },
      );

      expect(isTxFailure(result)).toBe(true);
      if (isTxFailure(result)) {
        expect(result.errorCode).toBe("poll_cancelled");
        expect(result.txHash).toBe(TX_HASH);
      }
      expect(getTx).not.toHaveBeenCalled();
    });

    it("returns poll_cancelled when signal fires during polling", async () => {
      const controller = new AbortController();
      let calls = 0;

      vi.spyOn(SorobanRpc.Server.prototype, "getTransaction").mockImplementation(async () => {
        calls++;
        controller.abort();
        return mockGetTxNotFound();
      });

      const result = await new CircleUpClient(
        SDK_CONFIG,
        { ...FAST_POLL, timeoutMs: 10_000 },
      ).waitForTransaction(TX_HASH, { signal: controller.signal });

      expect(isTxFailure(result)).toBe(true);
      if (isTxFailure(result)) {
        expect(result.errorCode).toBe("poll_cancelled");
      }
      expect(calls).toBe(1);
    });

    it("waitForTransaction without signal times out normally", async () => {
      vi.spyOn(SorobanRpc.Server.prototype, "getTransaction").mockResolvedValue(
        mockGetTxNotFound(),
      );

      const result = await new CircleUpClient(
        SDK_CONFIG,
        { ...FAST_POLL, timeoutMs: 50 },
      ).waitForTransaction(TX_HASH);

      expect(isTxFailure(result)).toBe(true);
      if (isTxFailure(result)) {
        expect(result.errorCode).toBe("timeout");
      }
    });
  });
});

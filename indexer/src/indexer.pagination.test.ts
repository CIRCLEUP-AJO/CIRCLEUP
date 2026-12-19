/**
 * Issue 97: Verify event poller pagination before advancing the ledger cursor.
 *
 * Verifies that:
 * 1. Multi-page event queries iterate through all available pages in deterministic order.
 * 2. On page 1, `startLedger` is supplied and `cursor` is omitted.
 * 3. On subsequent pages, `cursor` is supplied and `startLedger` is omitted (Soroban RPC requirement).
 * 4. Events beyond `toLedger` terminate pagination and are excluded from the current cycle.
 * 5. A failure on any page throws an error immediately, aborting the process before cursor advancement.
 * 6. Repeated cursors terminate gracefully without infinite loops.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchAllEventsWithPagination } from "./indexer";
import type { SorobanRpc } from "@stellar/stellar-sdk";

type SdkEvent = SorobanRpc.Api.EventResponse;

function makeMockEvent(ledger: number, id: string, pagingToken?: string): SdkEvent {
  return {
    id,
    type: "contract",
    ledger,
    ledgerClosedAt: "2026-01-01T00:00:00Z",
    contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
    topic: ["factory", "circle_created"],
    value: {},
    pagingToken: pagingToken ?? id,
    inSuccessfulContractCall: true,
  } as unknown as SdkEvent;
}

describe("fetchAllEventsWithPagination", () => {
  it("fetches single page when events count is below limit", async () => {
    const pageEvents = [
      makeMockEvent(100, "001-01"),
      makeMockEvent(100, "001-02"),
    ];

    const calls: SorobanRpc.Server.GetEventsRequest[] = [];
    const mockRpc = {
      getEvents: async (req: SorobanRpc.Server.GetEventsRequest) => {
        calls.push(req);
        return {
          latestLedger: 105,
          events: pageEvents,
        };
      },
    };

    const results = await fetchAllEventsWithPagination(mockRpc, {
      fromLedger: 100,
      toLedger: 105,
      filters: [],
      limit: 10,
    });

    assert.strictEqual(results.length, 2);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0].startLedger, 100);
    assert.strictEqual(calls[0].cursor, undefined);
  });

  it("iterates across multiple pages supplying cursor and omitting startLedger on page 2+", async () => {
    const page1Events = [
      makeMockEvent(100, "001-01", "cursor-page-1-end"),
      makeMockEvent(100, "001-02", "cursor-page-1-end"),
    ];
    const page2Events = [
      makeMockEvent(101, "002-01", "cursor-page-2-end"),
      makeMockEvent(101, "002-02", "cursor-page-2-end"),
    ];
    const page3Events = [
      makeMockEvent(102, "003-01", "cursor-page-3-end"),
    ];

    const calls: SorobanRpc.Server.GetEventsRequest[] = [];
    const mockRpc = {
      getEvents: async (req: SorobanRpc.Server.GetEventsRequest) => {
        calls.push(req);
        if (calls.length === 1) {
          return { latestLedger: 105, events: page1Events };
        }
        if (calls.length === 2) {
          return { latestLedger: 105, events: page2Events };
        }
        return { latestLedger: 105, events: page3Events };
      },
    };

    const results = await fetchAllEventsWithPagination(mockRpc, {
      fromLedger: 100,
      toLedger: 105,
      filters: [],
      limit: 2, // limit is 2, so page 1 and 2 trigger next page, page 3 has 1 item so terminates
    });

    assert.strictEqual(results.length, 5);
    assert.strictEqual(calls.length, 3);

    // Page 1: Must have startLedger, must NOT have cursor
    assert.strictEqual(calls[0].startLedger, 100);
    assert.strictEqual(calls[0].cursor, undefined);

    // Page 2: Must have cursor, must NOT have startLedger
    assert.strictEqual(calls[1].cursor, "cursor-page-1-end");
    assert.strictEqual(calls[1].startLedger, undefined);

    // Page 3: Must have cursor, must NOT have startLedger
    assert.strictEqual(calls[2].cursor, "cursor-page-2-end");
    assert.strictEqual(calls[2].startLedger, undefined);
  });

  it("stops pagination and filters out events occurring after toLedger", async () => {
    const page1Events = [
      makeMockEvent(100, "001-01"),
      makeMockEvent(101, "001-02"),
    ];
    const page2Events = [
      makeMockEvent(102, "002-01"), // within toLedger = 102
      makeMockEvent(103, "002-02"), // exceeds toLedger = 102
    ];

    const calls: SorobanRpc.Server.GetEventsRequest[] = [];
    const mockRpc = {
      getEvents: async (req: SorobanRpc.Server.GetEventsRequest) => {
        calls.push(req);
        if (calls.length === 1) {
          return { latestLedger: 105, events: page1Events };
        }
        return { latestLedger: 105, events: page2Events };
      },
    };

    const results = await fetchAllEventsWithPagination(mockRpc, {
      fromLedger: 100,
      toLedger: 102,
      filters: [],
      limit: 2,
    });

    assert.strictEqual(results.length, 3);
    assert.strictEqual(results[results.length - 1].ledger, 102);
    // Even though page2 returned 2 items (= limit), because it encountered ledger > toLedger, it terminates!
    assert.strictEqual(calls.length, 2);
  });

  it("throws and returns no partial events if an intermediate page fetch fails", async () => {
    const page1Events = [
      makeMockEvent(100, "001-01", "cursor-1"),
      makeMockEvent(100, "001-02", "cursor-1"),
    ];

    let callCount = 0;
    const mockRpc = {
      getEvents: async () => {
        callCount++;
        if (callCount === 1) {
          return { latestLedger: 105, events: page1Events };
        }
        throw new Error("RPC network drop on page 2");
      },
    };

    await assert.rejects(
      async () => {
        await fetchAllEventsWithPagination(mockRpc, {
          fromLedger: 100,
          toLedger: 105,
          filters: [],
          limit: 2,
        });
      },
      /RPC network drop on page 2/,
    );
  });

  it("terminates pagination if returned cursor repeats to prevent infinite loops", async () => {
    const loopingEvents = [
      makeMockEvent(100, "001-01", "stuck-cursor"),
      makeMockEvent(100, "001-02", "stuck-cursor"),
    ];

    let calls = 0;
    const mockRpc = {
      getEvents: async () => {
        calls++;
        return { latestLedger: 105, events: loopingEvents };
      },
    };

    await assert.rejects(fetchAllEventsWithPagination(mockRpc, {
      fromLedger: 100, toLedger: 105, filters: [], limit: 2,
    }), /cursor did not advance/);

    assert.strictEqual(calls, 2);

  });

  it("pages a full range when every page is exactly at the configured limit and ends with an empty page", async () => {
    const page1 = [
      makeMockEvent(100, "001-01", "c1"),
      makeMockEvent(100, "001-02", "c1"),
    ];
    const page2 = [
      makeMockEvent(101, "002-01", "c2"),
      makeMockEvent(101, "002-02", "c2"),
    ];

    const calls: SorobanRpc.Server.GetEventsRequest[] = [];
    const mockRpc = {
      getEvents: async (req: SorobanRpc.Server.GetEventsRequest) => {
        calls.push(req);
        if (calls.length === 1) return { latestLedger: 105, events: page1 };
        if (calls.length === 2) return { latestLedger: 105, events: page2 };
        return { latestLedger: 105, events: [] };
      },
    };

    const results = await fetchAllEventsWithPagination(mockRpc, {
      fromLedger: 100,
      toLedger: 101,
      filters: [],
      limit: 2,
    });

    assert.strictEqual(results.length, 4);
    assert.deepStrictEqual(
      results.map((e) => e.id),
      ["001-01", "001-02", "002-01", "002-02"],
    );
    // Full pages at the limit must not be treated as terminal; an empty page confirms completion.
    assert.strictEqual(calls.length, 3);
    assert.strictEqual(calls[2].cursor, "c2");
    assert.strictEqual(calls[2].startLedger, undefined);
  });

  it("does not advance the durable checkpoint until the whole range is paged, and resumes after a restart", async () => {
    const page1 = [
      makeMockEvent(100, "001-01", "c1"),
      makeMockEvent(100, "001-02", "c1"),
    ];
    const page2 = [
      makeMockEvent(101, "002-01", "c2"),
      makeMockEvent(101, "002-02", "c2"),
    ];
    const page3 = [
      makeMockEvent(102, "003-01", "c3"),
    ];

    // Simulate a durable checkpoint that is only updated after a complete range.
    let durableCheckpoint: number | null = null;

    const runCycle = async (rpc: { getEvents: (req: SorobanRpc.Server.GetEventsRequest) => Promise<unknown> }) => {
      const events = await fetchAllEventsWithPagination(rpc as never, {
        fromLedger: 100,
        toLedger: 102,
        filters: [],
        limit: 2,
      });
      durableCheckpoint = 102;
      return events;
    };

    // First process: fails on page 2, so checkpoint must remain unset.
    let firstCalls = 0;
    const failingRpc = {
      getEvents: async () => {
        firstCalls++;
        if (firstCalls === 1) return { latestLedger: 105, events: page1 };
        throw new Error("process crashed mid-range");
      },
    };

    await assert.rejects(runCycle(failingRpc), /process crashed mid-range/);
    assert.strictEqual(durableCheckpoint, null);

    // Restarted process re-polls the same range from the beginning and completes it.
    const seen: string[] = [];
    let secondCalls = 0;
    const restartedRpc = {
      getEvents: async (req: SorobanRpc.Server.GetEventsRequest) => {
        secondCalls++;
        if (secondCalls === 1) {
          assert.strictEqual(req.startLedger, 100);
          assert.strictEqual(req.cursor, undefined);
          return { latestLedger: 105, events: page1 };
        }
        if (secondCalls === 2) {
          assert.strictEqual(req.cursor, "c1");
          return { latestLedger: 105, events: page2 };
        }
        assert.strictEqual(req.cursor, "c2");
        return { latestLedger: 105, events: page3 };
      },
    };

    const events = await runCycle(restartedRpc);
    for (const e of events) seen.push(e.id);

    assert.deepStrictEqual(seen, ["001-01", "001-02", "002-01", "002-02", "003-01"]);
    assert.strictEqual(durableCheckpoint, 102);
  });

  it("deduplicates events re-delivered across pages without losing any", async () => {
    // Provider re-delivers the last event of page 1 at the start of page 2.
    const page1 = [
      makeMockEvent(100, "001-01", "c1"),
      makeMockEvent(100, "001-02", "c1"),
    ];
    const page2 = [
      makeMockEvent(100, "001-02", "c2"), // duplicate
      makeMockEvent(101, "002-01", "c2"),
    ];
    const page3 = [
      makeMockEvent(101, "002-01", "c3"), // duplicate
      makeMockEvent(102, "003-01", "c3"),
    ];

    const calls: SorobanRpc.Server.GetEventsRequest[] = [];
    const mockRpc = {
      getEvents: async (req: SorobanRpc.Server.GetEventsRequest) => {
        calls.push(req);
        if (calls.length === 1) return { latestLedger: 105, events: page1 };
        if (calls.length === 2) return { latestLedger: 105, events: page2 };
        return { latestLedger: 105, events: page3 };
      },
    };

    const results = await fetchAllEventsWithPagination(mockRpc, {
      fromLedger: 100,
      toLedger: 102,
      filters: [],
      limit: 2,
    });

    const ids = results.map((e) => e.id);
    assert.deepStrictEqual(ids, ["001-01", "001-02", "002-01", "003-01"]);
    assert.strictEqual(new Set(ids).size, ids.length);
  });
});

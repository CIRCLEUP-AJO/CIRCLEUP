/**
 * Tests for API input validation: address format, pagination, sorting,
 * and the circle query filter. All tests run against the in-process Express
 * app with a stubbed DB pool — no Postgres required.
 */

import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

// ── Stub the DB pool before importing the app ─────────────────────────────────
// pool.query is called by every route; return empty rows by default so routes
// reach the validation layer without hitting a real database.
import * as poolModule from "./db/pool";
(poolModule as any).query = async () => [];

// Stub the indexer module (imported by api.ts for `rpc` and `USDC`)
mock.module("./indexer", {
  namedExports: {
    rpc: {},
    USDC: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
  },
});

// Stub health and groupRounds (not under test here)
mock.module("./health", {
  namedExports: { runAllHealthChecks: async () => ({ status: "ok" }) },
});
mock.module("./groupRounds", {
  namedExports: {
    groupCircleRounds: () => ({
      rounds: [],
      currentRound: null,
      openRounds: [],
      pendingDefaults: [],
    }),
  },
});

import { createApp } from "./api";

// ── Valid Stellar addresses used across tests ─────────────────────────────────
// Real strkey-shaped addresses (56 chars, correct prefix).
const VALID_C = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
const VALID_G = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

// ── HTTP helper ───────────────────────────────────────────────────────────────

function request(
  server: http.Server,
  path: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as { port: number };
    http.get(`http://127.0.0.1:${addr.port}${path}`, (res) => {
      let raw = "";
      res.on("data", (c) => (raw += c));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode ?? 0, body: JSON.parse(raw) });
        } catch {
          resolve({ status: res.statusCode ?? 0, body: {} });
        }
      });
    }).on("error", reject);
  });
}

function withServer(fn: (server: http.Server) => Promise<void>): () => Promise<void> {
  return async () => {
    const app = createApp();
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      await fn(server);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  };
}

// ── /circles — pagination & sort validation ───────────────────────────────────

test(
  "GET /circles: invalid page returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles?page=0");
    assert.equal(status, 400);
    assert.match(String(body.error), /page/);
  }),
);

test(
  "GET /circles: non-integer page returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles?page=abc");
    assert.equal(status, 400);
    assert.match(String(body.error), /page/);
  }),
);

test(
  "GET /circles: limit above MAX_LIMIT returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles?limit=999");
    assert.equal(status, 400);
    assert.match(String(body.error), /limit/);
  }),
);

test(
  "GET /circles: limit=0 returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles?limit=0");
    assert.equal(status, 400);
    assert.match(String(body.error), /limit/);
  }),
);

test(
  "GET /circles: unknown sort field returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles?sort=injected_col");
    assert.equal(status, 400);
    assert.match(String(body.error), /sort/);
  }),
);

test(
  "GET /circles: invalid order returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles?order=sideways");
    assert.equal(status, 400);
    assert.match(String(body.error), /order/);
  }),
);

test(
  "GET /circles: invalid status returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles?status=Hacked");
    assert.equal(status, 400);
    assert.match(String(body.error), /status/);
  }),
);

test(
  "GET /circles: multiple invalid params returns 400 with all errors",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles?page=0&sort=bad&order=up");
    assert.equal(status, 400);
    const msg = String(body.error);
    assert.match(msg, /page/);
    assert.match(msg, /sort/);
    assert.match(msg, /order/);
  }),
);

// ── /circles/:address — address format validation ─────────────────────────────

test(
  "GET /circles/:address: blank address returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles/%20");
    assert.equal(status, 400);
    assert.match(String(body.error), /address/i);
  }),
);

test(
  "GET /circles/:address: malformed address returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles/not-an-address");
    assert.equal(status, 400);
    assert.match(String(body.error), /Stellar address/i);
  }),
);

test(
  "GET /circles/:address: SQL injection attempt returns 400",
  withServer(async (s) => {
    const { status } = await request(s, "/circles/1%27%20OR%201%3D1--");
    assert.equal(status, 400);
  }),
);

// ── /circles/:address/members ─────────────────────────────────────────────────

test(
  "GET /circles/:address/members: malformed address returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles/BADADDR/members");
    assert.equal(status, 400);
    assert.match(String(body.error), /Stellar address/i);
  }),
);

// ── /circles/:address/rounds ──────────────────────────────────────────────────

test(
  "GET /circles/:address/rounds: malformed address returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles/BADADDR/rounds");
    assert.equal(status, 400);
    assert.match(String(body.error), /Stellar address/i);
  }),
);

// ─── Rounds endpoint — status metadata (issue #529) ──────────────────────────
//
// The mock returns a real groupCircleRounds-shaped response so we can assert
// that every round object in every bucket carries a `status` field.

test(
  "GET /circles/:address/rounds: completed rounds carry status='completed'",
  withServer(async (s) => {
    // Override the stub to return rounds that include status (mirrors real groupCircleRounds output)
    const poolModule = await import("./db/pool");
    const originalQuery = (poolModule as any).query;

    // Return a circle row for the first query, empty arrays for the rest
    let callCount = 0;
    (poolModule as any).query = async () => {
      callCount++;
      if (callCount === 1) {
        return [{
          address: VALID_C,
          current_round: 1,
          total_rounds: 2,
          status: "Active",
        }];
      }
      return [];
    };

    const groupRoundsModule = await import("./groupRounds");
    const originalGroup = (groupRoundsModule as any).groupCircleRounds;
    (groupRoundsModule as any).groupCircleRounds = () => ({
      rounds: [
        {
          roundIndex: 0,
          status: "completed",
          recipient: VALID_G,
          amount: "100",
          txHash: "txABC",
          ledger: "10",
          contributions: [],
          defaults: [],
        },
      ],
      currentRound: {
        roundIndex: 1,
        status: "current",
        recipient: null,
        amount: null,
        txHash: null,
        ledger: null,
        contributions: [],
        defaults: [],
      },
      openRounds: [],
      pendingDefaults: [],
    });

    try {
      const { status: httpStatus, body } = await request(s, `/circles/${VALID_C}/rounds`);
      assert.equal(httpStatus, 200);
      assert.ok(Array.isArray(body.rounds), "rounds must be an array");
      assert.ok(Array.isArray(body.openRounds), "openRounds must be an array");
      assert.ok("currentRound" in body, "currentRound key must be present");

      // Every round in `rounds` must have status: "completed"
      for (const round of body.rounds as Array<Record<string, unknown>>) {
        assert.ok("status" in round, "each round must have a status field");
        assert.equal(round.status, "completed");
      }

      // currentRound must carry status: "current"
      if (body.currentRound) {
        assert.ok("status" in (body.currentRound as Record<string, unknown>), "currentRound must have a status field");
        assert.equal((body.currentRound as Record<string, unknown>).status, "current");
      }
    } finally {
      (poolModule as any).query = originalQuery;
      (groupRoundsModule as any).groupCircleRounds = originalGroup;
    }
  }),
);

// ── /members/:member/contributions ───────────────────────────────────────────

test(
  "GET /members/:member/contributions: malformed member returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/members/not-valid/contributions");
    assert.equal(status, 400);
    assert.match(String(body.error), /Stellar address/i);
  }),
);

test(
  "GET /members/:member/contributions: malformed ?circle= returns 400",
  withServer(async (s) => {
    const { status, body } = await request(
      s,
      `/members/${VALID_G}/contributions?circle=bad-addr`,
    );
    assert.equal(status, 400);
    assert.match(String(body.error), /Stellar address/i);
  }),
);

test(
  "GET /members/:member/contributions: SQL injection in ?circle= returns 400",
  withServer(async (s) => {
    const { status } = await request(
      s,
      `/members/${VALID_G}/contributions?circle=1%27%3BDROP%20TABLE%20circles--`,
    );
    assert.equal(status, 400);
  }),
);

// ── /reputation/:member ───────────────────────────────────────────────────────

test(
  "GET /reputation/:member: malformed member returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/reputation/not-valid");
    assert.equal(status, 400);
    assert.match(String(body.error), /Stellar address/i);
  }),
);

test(
  "GET /reputation/:member: malformed ?circle= returns 400",
  withServer(async (s) => {
    const { status, body } = await request(
      s,
      `/reputation/${VALID_G}?circle=bad-addr`,
    );
    assert.equal(status, 400);
    assert.match(String(body.error), /Stellar address/i);
  }),
);

// ── Sort allowlist — SQL injection via sort param ─────────────────────────────

test(
  "GET /circles: sort=created_ledger;DROP TABLE circles-- returns 400",
  withServer(async (s) => {
    const { status } = await request(
      s,
      "/circles?sort=created_ledger%3BDROP%20TABLE%20circles--",
    );
    assert.equal(status, 400);
  }),
);

test(
  "GET /circles: sort=1 OR 1=1 returns 400",
  withServer(async (s) => {
    const { status } = await request(s, "/circles?sort=1%20OR%201%3D1");
    assert.equal(status, 400);
  }),
);

// ── Deprecated query parameters — migration window contract ───────────────────
//
// Legacy request-side parameters remain accepted for the documented migration
// window. While accepted, responses must carry the observable sunset signal
// (`Deprecation` and `Sunset` headers) so external consumers can detect and
// migrate before the parameter is removed. Unknown or invalid values for those
// parameters must still be rejected with 400.

function requestWithHeaders(
  server: http.Server,
  path: string,
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as { port: number };
    http.get(`http://127.0.0.1:${addr.port}${path}`, (res) => {
      let raw = "";
      res.on("data", (c) => (raw += c));
      res.on("end", () => {
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(raw);
        } catch {
          body = {};
        }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
      });
    }).on("error", reject);
  });
}

test(
  "GET /circles: deprecated ?page_size= is accepted and signals Deprecation/Sunset",
  withServer(async (s) => {
    const { status, headers, body } = await requestWithHeaders(s, "/circles?page_size=10");
    assert.equal(status, 200);
    assert.ok(Array.isArray(body.circles), "circles must be an array");
    assert.ok(headers.deprecation, "Deprecation header must be present");
    assert.ok(headers.sunset, "Sunset header must be present");
  }),
);

test(
  "GET /circles: deprecated ?sort_by= is accepted and signals Deprecation/Sunset",
  withServer(async (s) => {
    const { status, headers } = await requestWithHeaders(s, "/circles?sort_by=created_ledger");
    assert.equal(status, 200);
    assert.ok(headers.deprecation, "Deprecation header must be present");
    assert.ok(headers.sunset, "Sunset header must be present");
  }),
);

test(
  "GET /circles: deprecated ?page_size= with invalid value still returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles?page_size=abc");
    assert.equal(status, 400);
    assert.match(String(body.error), /page_size/);
  }),
);

test(
  "GET /circles: deprecated ?sort_by= with unknown field still returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles?sort_by=injected_col");
    assert.equal(status, 400);
    assert.match(String(body.error), /sort_by/);
  }),
);

test(
  "GET /circles: non-deprecated request carries no Deprecation header",
  withServer(async (s) => {
    const { status, headers } = await requestWithHeaders(s, "/circles?limit=10");
    assert.equal(status, 200);
    assert.equal(headers.deprecation, undefined);
    assert.equal(headers.sunset, undefined);
  }),
);

// ── /circles — cursor (keyset) pagination, issue #1051 ────────────────────────
//
// Cursor mode is additive: it answers with { limit, hasMore, nextCursor } and
// never page/total metadata, rejects malformed tokens with 400, cannot be
// combined with ?page=, and only continues the default keyset ordering. These
// tests run offline against the stubbed pool: each page of rows is served from
// a queue, exactly like the rounds-status test above.

import { circlesCursorFilter, encodeCirclesCursor } from "./circlesCursor";

const CURSOR_FILTER = circlesCursorFilter(undefined, "desc");

function listRow(id: number, ledger: string, address: string) {
  return {
    address,
    creator: VALID_G,
    round_amount: "100000000",
    member_count: 2,
    status: "Active",
    current_round: 1,
    total_rounds: 2,
    created_ledger: ledger,
    round_deadline_ledgers: null,
    updated_at: "2026-01-01T00:00:00.000Z",
    id,
  };
}

/** Install a queue-backed stub over the pool module's query helper. */
async function withRowQueue(
  pages: Array<Array<Record<string, unknown>>>,
  fn: () => Promise<void>,
): Promise<void> {
  const poolModule = await import("./db/pool");
  const originalQuery = (poolModule as any).query;
  const remaining = [...pages];
  (poolModule as any).query = async () => remaining.shift() ?? [];
  try {
    await fn();
  } finally {
    (poolModule as any).query = originalQuery;
  }
}

test(
  "GET /circles: malformed cursor returns 400",
  withServer(async (s) => {
    const { status, body } = await request(s, "/circles?cursor=not-a-token!");
    assert.equal(status, 400);
    assert.match(String(body.error), /cursor/);
  }),
);

test(
  "GET /circles: cursor combined with page returns 400",
  withServer(async (s) => {
    const token = encodeCirclesCursor(CURSOR_FILTER, ["1200000", 7]);
    const { status, body } = await request(s, `/circles?cursor=${token}&page=2`);
    assert.equal(status, 400);
    assert.match(String(body.error), /cursor/);
    assert.match(String(body.error), /page/);
  }),
);

test(
  "GET /circles: cursor combined with a non-keyset sort returns 400",
  withServer(async (s) => {
    const token = encodeCirclesCursor(CURSOR_FILTER, ["1200000", 7]);
    const { status, body } = await request(s, `/circles?cursor=${token}&sort=updated_at`);
    assert.equal(status, 400);
    assert.match(String(body.error), /cursor/);
    assert.match(String(body.error), /sort/);
  }),
);

test(
  "GET /circles: cursor issued for a different status filter returns 400",
  withServer(async (s) => {
    const pendingFilter = circlesCursorFilter("Pending", "desc");
    const token = encodeCirclesCursor(pendingFilter, ["1200000", 7]);
    const { status } = await request(s, `/circles?cursor=${token}`);
    assert.equal(status, 400);
  }),
);

test(
  "GET /circles: cursor pages walk every row at most once, including duplicate sort keys",
  withServer(async (s) => {
    // Two rows share created_ledger — the row id is the unique tie-breaker.
    const r1 = listRow(11, "1200000", VALID_C);
    const r2 = listRow(12, "1200000", "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP2K");
    const r3 = listRow(13, "1200500", "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP3K");

    await withRowQueue([[r1, r2, r3], [r3]], async () => {
      const first = await request(s, "/circles?cursor=&limit=2");
      assert.equal(first.status, 200);
      assert.ok(Array.isArray(first.body.circles), "circles must be an array");
      assert.equal(first.body.circles.length, 2, "first cursor page returns the page size");
      assert.equal(first.body.pagination.hasMore, true);
      assert.equal(typeof first.body.pagination.nextCursor, "string");
      // Cursor envelope: no offset-pagination keys.
      const pag = first.body.pagination as Record<string, unknown>;
      assert.equal(pag.page, undefined);
      assert.equal(pag.total, undefined);
      assert.equal(pag.totalPages, undefined);

      const token = first.body.pagination.nextCursor as string;
      const second = await request(s, `/circles?cursor=${encodeURIComponent(token)}&limit=2`);
      assert.equal(second.status, 200);
      assert.equal(second.body.pagination.hasMore, false);
      assert.equal(second.body.pagination.nextCursor, null);

      const seen = [
        ...(first.body.circles as Array<{ address: string }>),
        ...(second.body.circles as Array<{ address: string }>),
      ].map((row) => row.address);
      assert.equal(seen.length, 3);
      assert.equal(new Set(seen).size, 3, "no circle may be returned twice across cursor pages");
    });
  }),
);

test(
  "GET /circles: a final page that exactly fills the limit reports no next cursor",
  withServer(async (s) => {
    const r1 = listRow(21, "1200000", VALID_C);
    await withRowQueue([[r1]], async () => {
      const res = await request(s, "/circles?cursor=&limit=1");
      assert.equal(res.status, 200);
      assert.equal(res.body.circles.length, 1);
      assert.equal(res.body.pagination.hasMore, false);
      assert.equal(res.body.pagination.nextCursor, null);
    });
  }),
);

test(
  "GET /circles: deprecated page_size is accepted in cursor mode and still signals sunset",
  withServer(async (s) => {
    const r1 = listRow(31, "1200000", VALID_C);
    await withRowQueue([[r1]], async () => {
      const { status, headers, body } = await requestWithHeaders(s, "/circles?cursor=&page_size=1");
      assert.equal(status, 200);
      assert.ok(Array.isArray(body.circles), "circles must be an array");
      assert.equal(body.pagination.limit, 1, "page_size aliases the cursor page size");
      assert.ok(headers.deprecation, "Deprecation header must be present for page_size");
      assert.ok(headers.sunset, "Sunset header must be present for page_size");
    });
  }),
);

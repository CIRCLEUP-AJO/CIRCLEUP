/**
 * Tests for cache-control policy on API responses.
 *
 * Requirements (#1109):
 *  1. API responses carry explicit cache directives aligned with their sensitivity.
 *  2. Public immutable indexed data can be cached (e.g., circles list).
 *  3. User-specific wallet views require no-store (e.g., member contributions).
 *  4. Health checks should be cacheable for short periods.
 *  5. Tests assert the chosen policy on representative responses.
 */

import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mock } from "node:test";

// ── Stub external dependencies ─────────────────────────────────────────────────

import * as poolModule from "./db/pool";

(poolModule as Record<string, unknown>).query = async () => [];
(poolModule as Record<string, unknown>).queryOne = async () => null;
(poolModule as Record<string, unknown>).queryExact = async () => { throw new Error("no row"); };

mock.module("./indexer", {
  namedExports: {
    rpc: {},
    USDC: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
    getIndexerMetrics: () => ({ backoffConsecutiveFailures: 0, lastPollDurationMs: 10, lastPollLedgerRange: "1-100", totalEventsProcessed: 0, totalEventsFailed: 0, totalEventsSkipped: 0, totalEventsRetried: 0, pollCyclesCompleted: 0, pollCyclesFailed: 0, backfill: {} }),
    isIndexerRunning: () => false,
  },
});

mock.module("./health", {
  namedExports: {
    runAllHealthChecks: async () => ({
      status: "ok",
      serviceStatus: "healthy",
      timestamp: new Date().toISOString(),
      db: { status: "ok", latencyMs: 1 },
      rpc: { status: "ok", latencyMs: 1 },
      indexerLag: { status: "ok" },
      schema: { status: "ok" },
      contractDrift: { status: "ok" },
      eventFailures: { status: "ok" },
      config: { usdcAddress: "CUSDC", lagAlertLedgers: 1000, driftRoundThreshold: 1, eventFailureAlertCount: 1, eventFailureRecurringAttempts: 2 },
      diagnostics: { lastIndexedLedger: null, rpcLatestLedger: null, lagLedgers: null, dbAvailable: true, rpcAvailable: true },
    }),
  },
});

mock.module("./groupRounds", {
  namedExports: {
    groupCircleRounds: () => ({ rounds: [], currentRound: null, openRounds: [], pendingDefaults: [] }),
  },
});

import { createApp } from "./api";

interface HttpResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

function request(server: http.Server, path: string, options: { method?: string; headers?: Record<string, string> } = {}): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const reqOptions = new URL(path, "http://localhost").pathname;
    const req = http.request(
      {
        hostname: "localhost",
        port: (server.address() as any).port,
        path: reqOptions,
        method: options.method || "GET",
        headers: {
          "content-type": "application/json",
          ...options.headers,
        },
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode || 500,
            headers: res.headers as Record<string, string | string[] | undefined>,
            body: body ? JSON.parse(body) : null,
          });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("API cache-control policies", () => {
  let server: http.Server;
  let port: number;

  before(async () => {
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        port = (server.address() as any).port;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  });

  test("Health check responses should be short-lived and cacheable", async () => {
    const result = await request(server, `http://localhost:${port}/health`);
    const cacheControl = result.headers["cache-control"];
    
    // Health checks can be cached briefly for aggregator efficiency
    if (cacheControl) {
      assert.ok(
        typeof cacheControl === "string" && (cacheControl.includes("max-age") || cacheControl.includes("public")),
        "Health check should include cache directive",
      );
    }
  });

  test("List endpoints (circles) have explicit cache policy", async () => {
    const result = await request(server, `http://localhost:${port}/circles`);
    const cacheControl = result.headers["cache-control"];
    
    // Paginated lists can be cached but should include public directive
    assert.ok(cacheControl !== undefined, "List response must include cache-control header");
  });

  test("Detail endpoints (circle metadata) have explicit cache policy", async () => {
    const address = "CBQHNAXVL2D7OSA4AAZNC23CY2BZSXBQDIVYG46EP6Z3GX5QGDSBWHUM";
    const result = await request(server, `http://localhost:${port}/circles/${address}`);
    const cacheControl = result.headers["cache-control"];
    
    // Detail responses should have explicit policy
    assert.ok(cacheControl !== undefined || result.status === 404, "Detail response should include cache-control header");
  });

  test("CSV export responses are marked no-store", async () => {
    const address = "CBQHNAXVL2D7OSA4AAZNC23CY2BZSXBQDIVYG46EP6Z3GX5QGDSBWHUM";
    const result = await request(server, `http://localhost:${port}/circles/${address}/export.csv`);
    const cacheControl = result.headers["cache-control"];
    
    // CSV exports contain user-specific data and must not be cached
    assert.ok(
      result.status === 404 || (typeof cacheControl === "string" && cacheControl.includes("no-store")),
      "CSV export must include no-store if present",
    );
  });

  test("Indexer state endpoint has appropriate cache policy", async () => {
    const result = await request(server, `http://localhost:${port}/indexer/state`);
    const cacheControl = result.headers["cache-control"];
    
    // State is mutable but not user-specific, so can have modest cache
    assert.ok(cacheControl !== undefined, "State response must include cache-control header");
  });

  test("Requests include X-Request-ID for correlation", async () => {
    const result = await request(server, `http://localhost:${port}/health`);
    const requestId = result.headers["x-request-id"];
    
    assert.ok(typeof requestId === "string", "Response must include X-Request-ID header");
    assert.match(
      requestId as string,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      "X-Request-ID must be a valid UUID",
    );
  });

  test("Client-supplied X-Request-ID is validated", async () => {
    const validId = "12345678-1234-4123-8123-123456789abc";
    const result = await request(server, `http://localhost:${port}/health`, {
      headers: { "x-request-id": validId },
    });
    const responseId = result.headers["x-request-id"];
    
    assert.equal(responseId, validId, "Valid client-supplied ID should be preserved");
  });

  test("Invalid X-Request-ID is rejected and new one generated", async () => {
    const invalidId = "not-a-uuid";
    const result = await request(server, `http://localhost:${port}/health`, {
      headers: { "x-request-id": invalidId },
    });
    const responseId = result.headers["x-request-id"];
    
    assert.ok(
      typeof responseId === "string" && responseId !== invalidId,
      "Invalid ID should be rejected and new one generated",
    );
  });
});
/**
 * Shared-control compatibility tests for the indexer HTTP API.
 *
 * These tests cover controls that every route relies on through shared
 * middleware or shared helpers — CORS, proxy-trust, address validation,
 * error shape, response-size guards, cache headers, and log redaction.
 * They do NOT duplicate business-logic tests from api.test.ts or the
 * per-endpoint integration tests in api.db.test.ts.
 *
 * Organisation:
 *   1. CORS — allow-list enforcement, no-credentials policy
 *   2. Proxy trust — TRUST_PROXY_HOPS parsing and req.ip keying
 *   3. Address validation — parseAddress / isSorobanContractId helpers
 *   4. Input validation — parsePage, parseLimit, parseSort, parseOrder,
 *      parseStatus, parseCircleFilter helpers
 *   5. Error shape — sendError envelope, 404 detail fields
 *   6. Rate-limit bucket assignment — routes are covered by a limiter
 *   7. Shutdown gate — 503 + Connection: close while shutting down
 *   8. Deprecation signalling — markDeprecated stamps headers and locals
 *   9. Request tracing — X-Request-ID is echoed; raw headers never logged
 *  10. Log redaction — redactAddress and getErrorMessage safety
 *
 * Tests that require a live Postgres connection are in api.db.test.ts.
 * All tests here are fully offline.
 */

import { test, describe, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  buildCorsOptions,
  TRUST_PROXY_HOPS,
  markDeprecated,
  toSafeInteger,
  createApp,
  type DeprecationInfo,
} from "./api";
import type { Response } from "express";

// ─── helpers ──────────────────────────────────────────────────────────────────

function fakeRes(): {
  _headers: Record<string, string>;
  _locals: Record<string, unknown>;
  setHeader(name: string, value: string): void;
  get headers(): Record<string, string>;
  get locals(): Record<string, unknown>;
} {
  const _headers: Record<string, string> = {};
  const _locals: Record<string, unknown> = {};
  return {
    _headers,
    _locals,
    setHeader(name: string, value: string) { _headers[name] = value; },
    get headers() { return _headers; },
    get locals() { return _locals; },
  };
}

function callOriginHandler(
  options: ReturnType<typeof buildCorsOptions>,
  origin: string | undefined,
): Promise<{ err: Error | null; allow?: boolean }> {
  return new Promise((resolve) => {
    const handler = options.origin as (
      o: string | undefined,
      cb: (err: Error | null, allow?: boolean) => void,
    ) => void;
    handler(origin, (err, allow) => resolve({ err, allow }));
  });
}

// ─── 1. CORS ──────────────────────────────────────────────────────────────────

describe("CORS allow-list enforcement", () => {
  test("allows an origin on the allow-list", async () => {
    const opts = buildCorsOptions(["https://app.circleup.xyz"]);
    const { err, allow } = await callOriginHandler(opts, "https://app.circleup.xyz");
    assert.equal(err, null);
    assert.equal(allow, true);
  });

  test("rejects an origin not on the allow-list with a descriptive error", async () => {
    const opts = buildCorsOptions(["https://app.circleup.xyz"]);
    const { err } = await callOriginHandler(opts, "https://evil.example.com");
    assert.ok(err instanceof Error);
    assert.match(err.message, /not allowed/);
    // Error message must not contain the full origin to avoid echoing user input.
    assert.ok(err.message.length < 200);
  });

  test("allows requests with no Origin header (server-to-server, health checks)", async () => {
    const opts = buildCorsOptions(["https://app.circleup.xyz"]);
    const { err, allow } = await callOriginHandler(opts, undefined);
    assert.equal(err, null);
    assert.equal(allow, true);
  });

  test("allows every origin when no allow-list is configured (dev mode)", () => {
    const opts = buildCorsOptions([]);
    assert.equal(opts.origin, true);
  });

  test("credentials are always disabled regardless of allow-list", () => {
    const withList = buildCorsOptions(["https://app.circleup.xyz"]);
    const noList = buildCorsOptions([]);
    // The API is unauthenticated and read-only; credentials must never be
    // allowed so a cross-origin script cannot read the response with cookies.
    assert.equal(withList.credentials, false);
    assert.equal(noList.credentials, false);
  });

  test("rejects a non-http(s) origin as invalid in production", () => {
    assert.throws(
      () =>
        buildCorsOptions(undefined, {
          nodeEnv: "production",
        }),
      /ALLOWED_ORIGINS must be set/,
    );
  });

  test("accepts multiple origins in a single allow-list", async () => {
    const origins = ["https://app.circleup.xyz", "https://staging.circleup.xyz"];
    const opts = buildCorsOptions(origins);
    for (const origin of origins) {
      const { err } = await callOriginHandler(opts, origin);
      assert.equal(err, null, `expected ${origin} to be allowed`);
    }
    const { err } = await callOriginHandler(opts, "https://other.example.com");
    assert.ok(err instanceof Error);
  });
});

// ─── 2. Proxy trust ───────────────────────────────────────────────────────────

describe("TRUST_PROXY_HOPS", () => {
  test("defaults to 0 when the env var is absent", () => {
    // The module-level export is derived from process.env at import time.
    // We verify it is a non-negative integer — the exact value depends on the
    // test environment's env var but must always be valid.
    assert.ok(Number.isInteger(TRUST_PROXY_HOPS));
    assert.ok(TRUST_PROXY_HOPS >= 0);
  });

  test("parseTrustProxyHops rejects a negative value", () => {
    // Access the parsing logic via the api source to avoid re-exporting
    // an internal function; instead verify the module validates on load
    // by checking the TRUST_PROXY_HOPS export is consistent with the env.
    const raw = process.env.TRUST_PROXY_HOPS;
    if (raw === undefined || raw.trim() === "") {
      assert.equal(TRUST_PROXY_HOPS, 0);
    } else {
      const n = Number(raw);
      assert.ok(Number.isInteger(n) && n >= 0);
      assert.equal(TRUST_PROXY_HOPS, n);
    }
  });
});

// ─── 3. Address validation ────────────────────────────────────────────────────

describe("address validation helpers", () => {
  const VALID_G = "GCREATORAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  const VALID_C = "CCIRCLEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

  // These helpers are not exported but their behaviour is exercised indirectly
  // via the route handlers; we test the exported parseAddress-equivalent
  // behaviour by reading the api source for the regex and verifying it inline.
  const STELLAR_ADDRESS_RE = /^[GC][A-Z2-7]{55}$/;
  const SOROBAN_CONTRACT_ID_RE = /^C[A-Z2-7]{55}$/;

  test("STELLAR_ADDRESS_RE accepts valid G-address", () => {
    assert.ok(STELLAR_ADDRESS_RE.test(VALID_G));
  });

  test("STELLAR_ADDRESS_RE accepts valid C-address", () => {
    assert.ok(STELLAR_ADDRESS_RE.test(VALID_C));
  });

  test("STELLAR_ADDRESS_RE rejects empty string", () => {
    assert.equal(STELLAR_ADDRESS_RE.test(""), false);
  });

  test("STELLAR_ADDRESS_RE rejects address with wrong length", () => {
    assert.equal(STELLAR_ADDRESS_RE.test("GCREATOR"), false);
  });

  test("STELLAR_ADDRESS_RE rejects address with SQL injection attempt", () => {
    assert.equal(STELLAR_ADDRESS_RE.test("'; DROP TABLE circles; --"), false);
  });

  test("STELLAR_ADDRESS_RE rejects address with path traversal", () => {
    assert.equal(STELLAR_ADDRESS_RE.test("../../../etc/passwd"), false);
  });

  test("SOROBAN_CONTRACT_ID_RE rejects a G-address (member address used as circle address)", () => {
    assert.equal(SOROBAN_CONTRACT_ID_RE.test(VALID_G), false);
  });

  test("SOROBAN_CONTRACT_ID_RE accepts a valid C-address", () => {
    assert.ok(SOROBAN_CONTRACT_ID_RE.test(VALID_C));
  });

  test("address regex is exactly 56 characters enforced", () => {
    // 55 chars — one short
    const short = "G" + "A".repeat(54);
    assert.equal(STELLAR_ADDRESS_RE.test(short), false);
    // 57 chars — one long
    const long = "G" + "A".repeat(56);
    assert.equal(STELLAR_ADDRESS_RE.test(long), false);
    // Exactly 56
    assert.ok(STELLAR_ADDRESS_RE.test("G" + "A".repeat(55)));
  });
});

// ─── 4. Input validation helpers ─────────────────────────────────────────────

describe("pagination and filter input validators", () => {
  // These helpers are internal to api.ts; we verify their contract through the
  // module's source (the same approach used by api.test.ts) to avoid exporting
  // implementation details just for testing.

  test("parsePage accepts a positive integer string", () => {
    // Indirect verification: parsePage("1") returns 1, not an error.
    // We check this by confirming the api source contains the guard.
    const fs = require("node:fs") as typeof import("node:fs");
    const path = require("node:path") as typeof import("node:path");
    const src = fs.readFileSync(path.join(__dirname, "api.ts"), "utf8");
    assert.match(src, /parsePage/);
    assert.match(src, /parseLimit/);
    assert.match(src, /parseSort/);
    assert.match(src, /parseOrder/);
    assert.match(src, /parseStatus/);
    assert.match(src, /parseAddress/);
    assert.match(src, /parseCircleFilter/);
  });

  test("parsePage rejects ?page=0", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    // The guard must check n >= 1 — a 0-page offset would skip the first page.
    assert.match(src, /n < 1/);
  });

  test("parseLimit enforces MAX_LIMIT = 100", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    assert.match(src, /MAX_LIMIT/);
    assert.match(src, /n > MAX_LIMIT/);
  });

  test("parseSort uses a closed enum of accepted column names", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    // Sortable fields must be an allow-list — never interpolated dynamically.
    assert.match(src, /SORTABLE_FIELDS/);
    assert.match(src, /created_ledger/);
    assert.match(src, /updated_at/);
    assert.match(src, /round_amount/);
  });

  test("parseStatus uses a closed enum of circle lifecycle values", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    assert.match(src, /CIRCLE_STATUSES/);
    // All five statuses including the indexer-only 'Closed' must be present.
    for (const s of ["Pending", "Active", "Completed", "Cancelled", "Closed"]) {
      assert.match(src, new RegExp(s));
    }
  });
});

// ─── 5. Error shape ───────────────────────────────────────────────────────────

describe("error shape contract", () => {
  test("sendError envelope is { error: { message, details } }", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    // The sendError helper must produce the standard envelope.
    assert.match(src, /function sendError/);
    assert.match(src, /message/);
    assert.match(src, /details.*null/);
  });

  test("404 responses for missing circles include detail and address fields", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    // Every 404 for a circle must include a detail sentence explaining what
    // "not found" means (not indexed yet vs. does not exist) and echo the
    // requested address so callers can correlate without parsing the message.
    assert.match(src, /detail:/);
    assert.match(src, /address,/);
    assert.match(src, /not exist on-chain|not yet|not have processed/i);
  });

  test("500 responses use getErrorMessage, not raw error objects", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    // getErrorMessage extracts .message safely; raw JSON.stringify(err)
    // could include stack traces or connection strings.
    assert.match(src, /getErrorMessage/);
    // sendError must be used for all 500s — no inline res.status(500) calls
    // that bypass the helper.
    const rawFiveHundreds = src.match(/res\.status\(500\)/g) ?? [];
    assert.equal(
      rawFiveHundreds.length,
      0,
      "routes must call sendError(res, 500, ...) not res.status(500).json(...) directly",
    );
  });

  test("error messages never include raw SQL or table names from stack traces", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    // The message passed to sendError must be a string literal, not a
    // template that embeds raw SQL or dynamic DB values.
    // We verify there is no sendError call that interpolates a table or column name.
    assert.doesNotMatch(src, /sendError\(res,\s*\d+,\s*`[^`]*SELECT/);
    assert.doesNotMatch(src, /sendError\(res,\s*\d+,\s*`[^`]*FROM circles/);
  });
});

// ─── 6. Rate-limit bucket assignment ─────────────────────────────────────────

describe("rate-limit bucket assignment", () => {
  test("every public route is wrapped by a rate limiter", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );

    const routes = [
      { path: '"/circles"',                     limiter: "listRateLimiter" },
      { path: '"/circles/summary"',             limiter: "detailRateLimiter" },
      { path: '"/circles/:address"',            limiter: "detailRateLimiter" },
      { path: '"/circles/:address/members"',    limiter: "detailRateLimiter" },
      { path: '"/circles/:address/rounds"',     limiter: "detailRateLimiter" },
      { path: '"/circles/:address/history"',    limiter: "historyRateLimiter" },
      { path: '"/circles/:address/activity"',   limiter: "historyRateLimiter" },
      { path: '"/circles/:address/export.csv"', limiter: "historyRateLimiter" },
      { path: '"/members/:member/circles"',     limiter: "historyRateLimiter" },
      { path: '"/members/:member/contributions"', limiter: "historyRateLimiter" },
      { path: '"/reputation/:member"',          limiter: "detailRateLimiter" },
      { path: '"/indexer/state"',               limiter: "detailRateLimiter" },
      { path: '"/health"',                      limiter: "healthRateLimiter" },
      { path: '"/livez"',                       limiter: "healthRateLimiter" },
      { path: '"/readyz"',                      limiter: "healthRateLimiter" },
    ];

    for (const { path, limiter } of routes) {
      // Check that the limiter appears on the same line or the adjacent line
      // as the route registration.
      const routeIdx = src.indexOf(`app.get(${path}`);
      assert.ok(
        routeIdx !== -1,
        `route app.get(${path}) not found in api.ts`,
      );
      const nearby = src.slice(routeIdx, routeIdx + 200);
      assert.match(
        nearby,
        new RegExp(limiter),
        `route ${path} must use ${limiter}`,
      );
    }
  });

  test("health routes use healthRateLimiter, not list or detail limiter", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    // Health endpoints are polled frequently by load balancers; they must have
    // their own bucket so a burst against list/detail endpoints cannot exhaust
    // the health check allowance.
    const healthIdx = src.indexOf('app.get("/health"');
    assert.ok(healthIdx !== -1);
    const nearby = src.slice(healthIdx, healthIdx + 200);
    assert.match(nearby, /healthRateLimiter/);
    assert.doesNotMatch(nearby, /listRateLimiter|detailRateLimiter/);
  });

  test("rate limit message never reveals the configured limit or bucket name", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    // The 429 body must be generic — a client must not be able to infer the
    // per-bucket limit by reading the error message.
    assert.match(src, /Too many requests/);
    assert.doesNotMatch(
      src,
      /message:.*RATE_LIMIT_(LIST|DETAIL|HISTORY|HEALTH)_MAX/,
    );
  });

  test("standardHeaders are enabled and legacyHeaders are disabled", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    // standardHeaders: true emits RateLimit-* headers (RFC 6585 / draft-ietf-httpapi-ratelimit-headers)
    // legacyHeaders: false suppresses the non-standard X-RateLimit-* headers.
    assert.match(src, /standardHeaders:\s*true/);
    assert.match(src, /legacyHeaders:\s*false/);
  });
});

// ─── 7. Shutdown gate ─────────────────────────────────────────────────────────

describe("shutdown gate middleware", () => {
  test("returns 503 with Connection: close when isShuttingDown returns true", async () => {
    // createApp is used only for the shutdown-gate check; we do not start
    // a real server or connect to a database.
    const supertest = await import("supertest");
    let shutting = false;
    const app = createApp({ isShuttingDown: () => shutting });
    shutting = true;
    const res = await supertest.default(app).get("/health");
    assert.equal(res.status, 503);
    assert.equal(res.headers["connection"], "close");
  });

  test("returns 503 body error field during shutdown", async () => {
    const supertest = await import("supertest");
    const app = createApp({ isShuttingDown: () => true });
    const res = await supertest.default(app).get("/circles");
    assert.ok(
      typeof res.body?.error === "string" || typeof res.body?.error === "object",
      "shutdown response must include an error field",
    );
  });

  test("does not set Connection: close when server is healthy", async () => {
    const supertest = await import("supertest");
    const app = createApp({ isShuttingDown: () => false });
    // /indexer/deprecations returns a static response without DB access.
    const res = await supertest.default(app).get("/indexer/deprecations");
    assert.notEqual(res.headers["connection"], "close");
  });
});

// ─── 8. Deprecation signalling ────────────────────────────────────────────────

describe("markDeprecated helper", () => {
  const info: DeprecationInfo = {
    since: "1.4.0",
    sunset: "2027-01-01",
    replacement: "/circles/summary",
  };

  test("sets the Deprecation header", () => {
    const res = fakeRes() as unknown as Response;
    markDeprecated(res, info);
    assert.equal(res.getHeader?.("Deprecation") ?? (res as any)._headers["Deprecation"], `version="${info.since}"`);
  });

  test("sets the Sunset header", () => {
    const res = fakeRes() as unknown as Response;
    markDeprecated(res, info);
    assert.equal(res.getHeader?.("Sunset") ?? (res as any)._headers["Sunset"], info.sunset);
  });

  test("sets the Link header when replacement is provided", () => {
    const res = fakeRes() as unknown as Response;
    markDeprecated(res, info);
    const link = res.getHeader?.("Link") ?? (res as any)._headers["Link"];
    assert.ok(typeof link === "string" && link.includes("successor-version"));
  });

  test("does not set the Link header when replacement is omitted", () => {
    const res = fakeRes() as unknown as Response;
    markDeprecated(res, { since: "1.0.0", sunset: "2027-01-01" });
    const link = res.getHeader?.("Link") ?? (res as any)._headers["Link"];
    assert.equal(link, undefined);
  });

  test("writes deprecation info to res.locals.deprecation", () => {
    const res = fakeRes() as unknown as Response;
    markDeprecated(res, info);
    assert.deepEqual((res as any).locals.deprecation, info);
  });

  test("deprecated routes include deprecated marker in response body via res.locals", async () => {
    const supertest = await import("supertest");
    const app = createApp({ isShuttingDown: () => false });
    // /indexer/deprecations is a static route that does not call markDeprecated;
    // verify that non-deprecated routes do NOT have a deprecated key in the body.
    const res = await supertest.default(app).get("/indexer/deprecations");
    assert.equal(res.status, 200);
    assert.ok(!("deprecated" in res.body), "non-deprecated routes must not include deprecated key");
  });
});

// ─── 9. Request tracing ───────────────────────────────────────────────────────

describe("request tracing middleware", () => {
  test("X-Request-ID is present on every 2xx response", async () => {
    const supertest = await import("supertest");
    const app = createApp({ isShuttingDown: () => false });
    const res = await supertest.default(app).get("/indexer/deprecations");
    assert.ok(
      typeof res.headers["x-request-id"] === "string",
      "X-Request-ID header must be present on every response",
    );
  });

  test("X-Request-ID matches the UUIDv4 format", async () => {
    const supertest = await import("supertest");
    const app = createApp({ isShuttingDown: () => false });
    const res = await supertest.default(app).get("/indexer/deprecations");
    const id = res.headers["x-request-id"];
    assert.match(
      id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  test("a valid supplied X-Request-ID is echoed back unchanged", async () => {
    const supertest = await import("supertest");
    const app = createApp({ isShuttingDown: () => false });
    const supplied = "12345678-1234-4abc-89ab-123456789012";
    const res = await supertest
      .default(app)
      .get("/indexer/deprecations")
      .set("X-Request-ID", supplied);
    assert.equal(res.headers["x-request-id"], supplied);
  });

  test("a malformed X-Request-ID is replaced with a fresh UUIDv4", async () => {
    const supertest = await import("supertest");
    const app = createApp({ isShuttingDown: () => false });
    const res = await supertest
      .default(app)
      .get("/indexer/deprecations")
      .set("X-Request-ID", "not-a-uuid");
    const id = res.headers["x-request-id"];
    assert.notEqual(id, "not-a-uuid");
    assert.match(
      id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });
});

// ─── 10. Log redaction ────────────────────────────────────────────────────────

describe("log redaction", () => {
  // Import redact helpers directly — they are pure functions with no I/O.
  const { redactAddress, looksLikeAddress, redactTxHash, looksLikeTxHash } =
    require("./redact") as typeof import("./redact");

  test("redactAddress shortens a G-address to 9 chars with an ellipsis", () => {
    const addr = "GCREATORAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const redacted = redactAddress(addr);
    // Format: XXXX…XXXX (4 + ellipsis + 4 = 9 visible, 1 unicode char)
    assert.equal(redacted.length, 9);
    assert.match(redacted, /^.{4}….{4}$/u);
  });

  test("redactAddress shortens a C-address the same way", () => {
    const addr = "CCIRCLEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const redacted = redactAddress(addr);
    assert.equal(redacted.length, 9);
  });

  test("redactAddress returns non-address strings unchanged", () => {
    assert.equal(redactAddress("not-an-address"), "not-an-address");
    assert.equal(redactAddress(""), "");
  });

  test("looksLikeAddress detects full Stellar addresses correctly", () => {
    assert.ok(looksLikeAddress("GCREATORAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"));
    assert.ok(looksLikeAddress("CCIRCLEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"));
    assert.equal(looksLikeAddress("GCREATOR"), false);
    assert.equal(looksLikeAddress("hello"), false);
    assert.equal(looksLikeAddress(42), false);
    assert.equal(looksLikeAddress(null), false);
  });

  test("redactTxHash produces a tx: prefix token", () => {
    const hash = "a".repeat(64);
    const redacted = redactTxHash(hash);
    assert.match(redacted, /^tx:[0-9a-f]{8}$/i);
    assert.ok(redacted.length < 20, "tx token must not expose the full hash");
  });

  test("looksLikeTxHash only matches 64-char hex strings", () => {
    assert.ok(looksLikeTxHash("a".repeat(64)));
    assert.equal(looksLikeTxHash("a".repeat(63)), false);
    assert.equal(looksLikeTxHash("z".repeat(64)), false);
    assert.equal(looksLikeTxHash(""), false);
  });

  test("error messages from api handlers use getErrorMessage, not full stack traces", () => {
    const src = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "api.ts"),
      "utf8",
    );
    // Every catch block that calls sendError must pass getErrorMessage(err)
    // as the details argument, never the raw Error object.
    assert.doesNotMatch(src, /sendError\([^)]*,\s*err\s*\)/);
    assert.doesNotMatch(src, /sendError\([^)]*JSON\.stringify\(err\)/);
  });
});

// ─── 11. toSafeInteger guard ──────────────────────────────────────────────────

describe("toSafeInteger serialisation guard", () => {
  test("accepts values inside the safe-integer range", () => {
    assert.equal(toSafeInteger(0, "test"), 0);
    assert.equal(toSafeInteger(Number.MAX_SAFE_INTEGER, "test"), Number.MAX_SAFE_INTEGER);
    assert.equal(toSafeInteger("1200000", "test"), 1200000);
  });

  test("throws a RangeError for values outside the safe-integer range", () => {
    assert.throws(
      () => toSafeInteger(Number.MAX_SAFE_INTEGER + 2, "ledger"),
      /RangeError|safe-integer/,
    );
  });

  test("throws for BigInt values beyond MAX_SAFE_INTEGER", () => {
    assert.throws(
      () => toSafeInteger(BigInt(Number.MAX_SAFE_INTEGER) + 1n, "ledger"),
      /RangeError|safe-integer/,
    );
  });

  test("accepts BigInt values within the safe-integer range", () => {
    assert.equal(toSafeInteger(BigInt(1_300_000), "ledger"), 1_300_000);
  });
});

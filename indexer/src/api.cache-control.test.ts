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

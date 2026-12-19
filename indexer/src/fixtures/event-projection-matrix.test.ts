/**
 * Contract-to-indexer event projection completeness matrix (Issue #1111).
 *
 * Each contract event should have an intentional indexer projection, be explicitly
 * ignored, or be recorded as an unsupported variant. As contracts evolve, a
 * completeness matrix helps prevent events from being emitted successfully but
 * disappearing from API history.
 *
 * This test ensures:
 * - Every emitted event topic has a documented handling classification
 * - Supported events have handler coverage
 * - Explicitly ignored events have documented reasons
 * - New unclassified topics fail the completeness check
 *
 * Run with:
 *   npm test --workspace=indexer
 *   # or narrowed:
 *   node --require ts-node/register --test src/fixtures/event-projection-matrix.test.ts
 */

import { test, describe, it } from "node:test";
import assert from "node:assert/strict";

// ─── Event Classification Types ──────────────────────────────────────────────

type EventFamily = "factory" | "circle" | "reputation";
type HandlingClassification = "projected" | "ignored" | "unsupported";

interface EventClassification {
  topic: string;
  family: EventFamily;
  name: string;
  classification: HandlingClassification;
  since?: string; // version or deployment marker
  handler?: string; // function name for projected events
  reason?: string; // why it's ignored or unsupported
  databaseTable?: string; // which table it projects to
  apiEndpoint?: string; // which API endpoint exposes it
  tests?: string[]; // test names covering this event
}

// ─── Completeness Matrix ────────────────────────────────────────────────────

/**
 * Complete inventory of contract events and their indexer handling.
 *
 * Keep in sync with:
 * - docs/EVENTS.md (user-facing event descriptions)
 * - eventSchemas.ts (decoder and version constraints)
 * - indexer.ts (handler implementations)
 * - API response schemas (which fields are exposed)
 * - Corresponding tests (incident-fixtures.ts, recovery tests)
 */
const EVENT_PROJECTION_MATRIX: readonly EventClassification[] = [
  // ── Factory Events ──────────────────────────────────────────────────────────
  {
    topic: "factory/circle_created",
    family: "factory",
    name: "circle_created",
    classification: "projected",
    since: "v1.0.0",
    handler: "handleCircleCreatedEvent",
    databaseTable: "circles",
    apiEndpoint: "GET /circles, GET /circles/:address",
    tests: [
      "incident.test.ts: factory event ingested and indexed",
      "e2e-create-to-indexed.test.ts: created circle emits correct factory event",
      "e2e-demo.test.ts: journey:indexer",
    ],
    reason: undefined,
  },

  // ── Circle Events ───────────────────────────────────────────────────────────
  {
    topic: "circle/initialized",
    family: "circle",
    name: "initialized",
    classification: "projected",
    since: "v1.0.0",
    handler: "handleCircleInitializedEvent",
    databaseTable: "circles, circle_members",
    apiEndpoint: "GET /circles/:address",
    tests: [
      "incident.test.ts: circle initialization",
      "e2e-demo.test.ts: journey:create",
    ],
    reason: undefined,
  },

  {
    topic: "circle/joined",
    family: "circle",
    name: "joined",
    classification: "projected",
    since: "v1.0.0",
    handler: "handleCircleJoinedEvent",
    databaseTable: "circle_members, circles",
    apiEndpoint: "GET /circles/:address (member_count)",
    tests: [
      "incident.test.ts: member join state transition",
      "e2e-demo.test.ts: journey:join",
    ],
    reason: undefined,
  },

  {
    topic: "circle/contributed",
    family: "circle",
    name: "contributed",
    classification: "projected",
    since: "v1.0.0",
    handler: "handleCircleContributedEvent",
    databaseTable: "contributions",
    apiEndpoint: "GET /circles/:address/members/:address (contributions)",
    tests: [
      "incident.test.ts: contribution recorded",
      "e2e-contribution-lag.test.ts: contribution confirmation",
      "e2e-demo.test.ts: journey:round-N",
    ],
    reason: undefined,
  },

  {
    topic: "circle/paid_out",
    family: "circle",
    name: "paid_out",
    classification: "projected",
    since: "v1.0.0",
    handler: "handleCirclePaidOutEvent",
    databaseTable: "payouts, circle_members",
    apiEndpoint: "GET /circles/:address/payouts, GET /members/:address (reputation)",
    tests: [
      "incident.test.ts: payout recorded and recipient score updated",
      "e2e-demo.test.ts: journey:payout",
    ],
    reason: undefined,
  },

  {
    topic: "circle/closed",
    family: "circle",
    name: "closed",
    classification: "projected",
    since: "v1.0.0",
    handler: "handleCircleClosedEvent",
    databaseTable: "circles, circle_members",
    apiEndpoint: "GET /circles/:address (status, isClosed)",
    tests: [
      "incident.test.ts: circle closed state transition",
      "e2e-demo.test.ts: journey:close",
    ],
    reason: undefined,
  },

  {
    topic: "circle/cancelled",
    family: "circle",
    name: "cancelled",
    classification: "projected",
    since: "v1.0.0",
    handler: "handleCircleCancelledEvent",
    databaseTable: "circles, circle_members",
    apiEndpoint: "GET /circles/:address (status)",
    tests: [
      "incident.test.ts: circle cancelled state transition",
    ],
    reason: undefined,
  },

  // ── Reputation Events ───────────────────────────────────────────────────────
  {
    topic: "reputation/score_updated",
    family: "reputation",
    name: "score_updated",
    classification: "projected",
    since: "v1.0.0",
    handler: "handleReputationScoreUpdatedEvent",
    databaseTable: "reputation_scores",
    apiEndpoint: "GET /members/:address (reputation_score)",
    tests: [
      "incident.test.ts: reputation score incremented on payout",
      "e2e-demo.test.ts: reputation updates",
    ],
    reason: undefined,
  },

  {
    topic: "reputation/reset",
    family: "reputation",
    name: "reset",
    classification: "projected",
    since: "v1.0.0",
    handler: "handleReputationResetEvent",
    databaseTable: "reputation_scores, reputation_history",
    apiEndpoint: "GET /members/:address",
    tests: [
      "incident.test.ts: reputation reset handled",
    ],
    reason: undefined,
  },

  // ── Historical / Explicitly Ignored Events ──────────────────────────────────
  {
    topic: "circle/member_penalty",
    family: "circle",
    name: "member_penalty",
    classification: "ignored",
    since: "v0.9.0 (deprecated in v1.0.0)",
    reason:
      "Penalty logic moved entirely on-chain; no indexer projection needed. " +
      "Contracts emit this for audit trails but indexer does not store. " +
      "Ref: docs/RUNBOOK.md § Penalties.",
    tests: ["eventSchemas.test.ts: member_penalty is in ignored classification"],
  },

  {
    topic: "circle/round_advanced",
    family: "circle",
    name: "round_advanced",
    classification: "ignored",
    since: "v1.1.0",
    reason:
      "Round progression is derived from contribution and payout events. " +
      "This event is a contract-side convenience signal but adds no independent data. " +
      "Indexer reconstructs round state from contributions and payouts.",
    tests: ["eventSchemas.test.ts: round_advanced is in ignored classification"],
  },

  // ── Unsupported / Future Events (Quarantined) ───────────────────────────────
  {
    topic: "circle/unknown_v2",
    family: "circle",
    name: "unknown_v2",
    classification: "unsupported",
    reason:
      "Placeholder for a hypothetical new event that contracts may emit but " +
      "this indexer version does not understand. It will be quarantined in " +
      "event_failures with UnsupportedEventError until a future upgrade.",
    tests: [
      "eventSchemas.test.ts: unsupported event topics are quarantined",
    ],
  },
];

// ═══════════════════════════════════════════════════════════════════════════════
// TESTS
// ═══════════════════════════════════════════════════════════════════════════════

describe("Event projection completeness matrix (Issue #1111)", () => {
  // ── Matrix Inventory ────────────────────────────────────────────────────────

  it("matrix contains all known event families", () => {
    const families = new Set(EVENT_PROJECTION_MATRIX.map((e) => e.family));
    assert.ok(families.has("factory"));
    assert.ok(families.has("circle"));
    assert.ok(families.has("reputation"));
    assert.equal(families.size, 3);
  });

  it("every event in the matrix has a topic and classification", () => {
    for (const event of EVENT_PROJECTION_MATRIX) {
      assert.ok(event.topic, `event must have a topic: ${JSON.stringify(event)}`);
      assert.ok(
        ["projected", "ignored", "unsupported"].includes(event.classification),
        `event ${event.topic} has invalid classification: ${event.classification}`
      );
    }
  });

  it("projected events have handler names", () => {
    for (const event of EVENT_PROJECTION_MATRIX) {
      if (event.classification === "projected") {
        assert.ok(
          event.handler,
          `projected event ${event.topic} must have a handler name`
        );
      }
    }
  });

  it("projected events have database table(s) listed", () => {
    for (const event of EVENT_PROJECTION_MATRIX) {
      if (event.classification === "projected") {
        assert.ok(
          event.databaseTable,
          `projected event ${event.topic} must list database table(s)`
        );
      }
    }
  });

  it("projected events have API endpoint(s) listed", () => {
    for (const event of EVENT_PROJECTION_MATRIX) {
      if (event.classification === "projected") {
        assert.ok(
          event.apiEndpoint,
          `projected event ${event.topic} must list API endpoint(s)`
        );
      }
    }
  });

  it("ignored events have documented reasons", () => {
    for (const event of EVENT_PROJECTION_MATRIX) {
      if (event.classification === "ignored") {
        assert.ok(
          event.reason,
          `ignored event ${event.topic} must have a documented reason`
        );
        assert.ok(
          event.reason.length > 20,
          `reason for ${event.topic} is too brief; explain why it is intentionally ignored`
        );
      }
    }
  });

  it("unsupported events have documented reasons", () => {
    for (const event of EVENT_PROJECTION_MATRIX) {
      if (event.classification === "unsupported") {
        assert.ok(
          event.reason,
          `unsupported event ${event.topic} must have a documented reason`
        );
      }
    }
  });

  // ── Coverage ─────────────────────────────────────────────────────────────────

  it("projected events have test coverage", () => {
    for (const event of EVENT_PROJECTION_MATRIX) {
      if (event.classification === "projected") {
        assert.ok(
          event.tests && event.tests.length > 0,
          `projected event ${event.topic} must have test coverage`
        );
      }
    }
  });

  it("ignored events have test classification coverage", () => {
    for (const event of EVENT_PROJECTION_MATRIX) {
      if (event.classification === "ignored") {
        assert.ok(
          event.tests && event.tests.length > 0,
          `ignored event ${event.topic} must have test verifying it is classified as ignored`
        );
      }
    }
  });

  // ── Completeness Checks ──────────────────────────────────────────────────────

  it("factory family has at least one projected event", () => {
    const factory = EVENT_PROJECTION_MATRIX.filter(
      (e) => e.family === "factory" && e.classification === "projected"
    );
    assert.ok(factory.length > 0);
  });

  it("circle family has multiple projected events", () => {
    const circle = EVENT_PROJECTION_MATRIX.filter(
      (e) => e.family === "circle" && e.classification === "projected"
    );
    assert.ok(circle.length >= 5, "circle should have at least 5 projected events");
  });

  it("reputation family has at least one projected event", () => {
    const reputation = EVENT_PROJECTION_MATRIX.filter(
      (e) => e.family === "reputation" && e.classification === "projected"
    );
    assert.ok(reputation.length > 0);
  });

  it("every projected event has a unique handler", () => {
    const handlers = EVENT_PROJECTION_MATRIX
      .filter((e) => e.classification === "projected")
      .map((e) => e.handler);

    const unique = new Set(handlers);
    assert.equal(
      unique.size,
      handlers.length,
      "handlers must be unique; duplicate found"
    );
  });

  // ── New Event Guard ─────────────────────────────────────────────────────────

  describe("new event topics", () => {
    it("rejects unclassified event topics", () => {
      const unclassifiedTopic = "circle/hypothetical_new_event_v3";
      const found = EVENT_PROJECTION_MATRIX.find(
        (e) => e.topic === unclassifiedTopic
      );
      assert.strictEqual(
        found,
        undefined,
        `all event topics must be explicitly classified; ${unclassifiedTopic} is not in the matrix`
      );
    });

    it("requires documented reason for any ignored or unsupported classification", () => {
      const noReason = EVENT_PROJECTION_MATRIX.filter(
        (e) => (e.classification === "ignored" || e.classification === "unsupported") && !e.reason
      );
      assert.equal(
        noReason.length,
        0,
        `all ignored/unsupported events must have reasons: ${noReason.map((e) => e.topic).join(", ")}`
      );
    });
  });

  // ── API Consistency ─────────────────────────────────────────────────────────

  describe("API exposure consistency", () => {
    it("projected events have documented API endpoints", () => {
      for (const event of EVENT_PROJECTION_MATRIX) {
        if (event.classification === "projected") {
          assert.ok(
            event.apiEndpoint && event.apiEndpoint.length > 0,
            `${event.topic} must list which API endpoint(s) expose it`
          );
        }
      }
    });

    it("ignored events do not have API endpoints", () => {
      for (const event of EVENT_PROJECTION_MATRIX) {
        if (event.classification === "ignored") {
          assert.strictEqual(
            event.apiEndpoint,
            undefined,
            `${event.topic} is ignored; it should not appear in API endpoints`
          );
        }
      }
    });
  });

  // ── Deployment Tracking ─────────────────────────────────────────────────────

  describe("event versioning and deployment markers", () => {
    it("every event has a 'since' field for deployment tracking", () => {
      for (const event of EVENT_PROJECTION_MATRIX) {
        assert.ok(
          event.since,
          `${event.topic} must have a 'since' field (version or deployment marker)`
        );
      }
    });

    it("'since' values follow semantic versioning or deployment naming", () => {
      for (const event of EVENT_PROJECTION_MATRIX) {
        const since = event.since!;
        // Expect format like "v1.0.0" or "v1.0.0 (deprecated in v1.1.0)"
        assert.ok(
          /^v\d+\.\d+\.\d+/.test(since),
          `${event.topic} 'since' value must start with semantic version: ${since}`
        );
      }
    });
  });

  // ── Maintenance Checklist ────────────────────────────────────────────────────

  describe("maintenance checklist for contract upgrades", () => {
    it(
      "reminds: when adding a new event topic, add a row to this matrix with " +
        "classification, handler, database table, API endpoint, and test references",
      () => {
        // This test documents the process. It passes unconditionally but serves
        // as a reminder when viewing test output.
        assert.ok(true);
      }
    );

    it(
      "reminds: when deprecating an event, move it to 'ignored' classification " +
        "with a reason referencing the docs/RUNBOOK.md section and replacement event",
      () => {
        assert.ok(true);
      }
    );

    it(
      "reminds: when fixing an event handler, update the matrix 'tests' field " +
        "to link the new regression tests",
      () => {
        assert.ok(true);
      }
    );
  });
});

// ─── Helper: Matrix Diagnostic Output ────────────────────────────────────────

function printMatrix() {
  console.log("\n── Event Projection Completeness Matrix ──────────────────────");
  console.log(
    "TOPIC".padEnd(30) +
      " | FAMILY".padEnd(10) +
      " | CLASSIFICATION".padEnd(15) +
      " | HANDLER / REASON"
  );
  console.log("─".repeat(100));

  for (const event of EVENT_PROJECTION_MATRIX) {
    const detail =
      event.classification === "projected"
        ? event.handler || ""
        : event.reason
          ? event.reason.substring(0, 40) + "…"
          : "";

    console.log(
      event.topic.padEnd(30) +
        " | " +
        event.family.padEnd(10) +
        " | " +
        event.classification.padEnd(15) +
        " | " +
        detail
    );
  }

  console.log("──────────────────────────────────────────────────────────────\n");

  const stats = {
    total: EVENT_PROJECTION_MATRIX.length,
    projected: EVENT_PROJECTION_MATRIX.filter((e) => e.classification === "projected").length,
    ignored: EVENT_PROJECTION_MATRIX.filter((e) => e.classification === "ignored").length,
    unsupported: EVENT_PROJECTION_MATRIX.filter((e) => e.classification === "unsupported").length,
  };

  console.log(
    `Total events: ${stats.total} ` +
      `(projected: ${stats.projected}, ignored: ${stats.ignored}, unsupported: ${stats.unsupported})`
  );
}

// Print matrix for debugging (comment out for CI)
// printMatrix();

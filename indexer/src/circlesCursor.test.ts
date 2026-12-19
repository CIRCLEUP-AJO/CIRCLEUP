/**
 * Issue #1051: opaque keyset cursor encoding and validation for GET /circles.
 *
 * Endpoint-level behaviour (first / middle / final pages, insertion between
 * requests, duplicate sort keys) is exercised by the DB suite in
 * api.db.test.ts and the offline route tests in api.validation.test.ts; these
 * tests pin down the token rules that keep circle-list cursors opaque and
 * bound to the query they were issued for.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CIRCLES_CURSOR_VERSION,
  INVALID_CIRCLES_CURSOR_ERROR,
  MAX_CIRCLES_CURSOR_LENGTH,
  circlesCursorFilter,
  encodeCirclesCursor,
  parseCirclesCursor,
} from "./circlesCursor";

const FILTER_ALL_DESC = circlesCursorFilter(undefined, "desc");
const FILTER_ACTIVE_ASC = circlesCursorFilter("Active", "asc");

const raw = (payload: unknown) => Buffer.from(JSON.stringify(payload)).toString("base64url");

test("#1051 no cursor parameter selects page mode", () => {
  assert.deepEqual(parseCirclesCursor(undefined, FILTER_ALL_DESC), { mode: "page" });
});

test("#1051 an empty cursor starts a keyset scan from the first row", () => {
  assert.deepEqual(parseCirclesCursor("", FILTER_ALL_DESC), { mode: "cursor", after: null });
});

test("#1051 a cursor round-trips the last row's key exactly", () => {
  const token = encodeCirclesCursor(FILTER_ALL_DESC, ["9007199254740993", 41]);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(parseCirclesCursor(token, FILTER_ALL_DESC), {
    mode: "cursor",
    after: ["9007199254740993", "41"],
  });
});

test("#1051 a token never exposes column names or SQL", () => {
  const token = encodeCirclesCursor(FILTER_ALL_DESC, ["1200000", 7]);
  const decoded = Buffer.from(token, "base64url").toString("utf8");
  assert.doesNotMatch(decoded, /created_ledger|address|SELECT|WHERE|circles\b/i);
});

test("#1051 a cursor issued for another filter or order is rejected", () => {
  const token = encodeCirclesCursor(FILTER_ALL_DESC, ["1200000", 7]);
  assert.deepEqual(parseCirclesCursor(token, FILTER_ACTIVE_ASC), { error: INVALID_CIRCLES_CURSOR_ERROR });
  assert.deepEqual(
    parseCirclesCursor(token, circlesCursorFilter("Pending", "desc")),
    { error: INVALID_CIRCLES_CURSOR_ERROR },
  );
  assert.deepEqual(
    parseCirclesCursor(token, circlesCursorFilter(undefined, "asc")),
    { error: INVALID_CIRCLES_CURSOR_ERROR },
  );
});

test("#1051 malformed, oversized, or wrong-version cursors are rejected", () => {
  const cases: unknown[] = [
    "not base64url!",
    raw("just a string"),
    raw([1, 2]),
    "x".repeat(MAX_CIRCLES_CURSOR_LENGTH + 1),
    raw({ v: CIRCLES_CURSOR_VERSION + 1, s: "circlesList", f: FILTER_ALL_DESC, k: ["1", "1"] }),
    raw({ v: CIRCLES_CURSOR_VERSION, s: "circlesList", f: FILTER_ALL_DESC, k: ["1"] }),
    raw({ v: CIRCLES_CURSOR_VERSION, s: "circlesList", f: FILTER_ALL_DESC, k: ["-1", "1"] }),
    raw({ v: CIRCLES_CURSOR_VERSION, s: "circlesList", f: FILTER_ALL_DESC, k: ["1", "1; DROP TABLE"] }),
    raw({ v: CIRCLES_CURSOR_VERSION, s: "circlesList", f: FILTER_ALL_DESC, k: ["99999999999999999999", "1"] }),
    raw({ v: CIRCLES_CURSOR_VERSION, s: "activity", f: FILTER_ALL_DESC, k: ["1", "1"] }),
  ];
  for (const value of cases) {
    const result = parseCirclesCursor(value, FILTER_ALL_DESC);
    assert.ok("error" in result, `expected ${String(value).slice(0, 40)} to be rejected`);
    assert.equal(result.error, INVALID_CIRCLES_CURSOR_ERROR);
  }
});

test("#1051 the filter binds the status filter and sort direction together", () => {
  assert.equal(circlesCursorFilter(undefined, "desc"), "*|desc");
  assert.equal(circlesCursorFilter("Closed", "asc"), "Closed|asc");
  assert.notEqual(circlesCursorFilter("Active", "asc"), circlesCursorFilter("Active", "desc"));
});

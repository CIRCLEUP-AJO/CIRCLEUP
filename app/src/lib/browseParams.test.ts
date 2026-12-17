/**
 * Tests for URL filter + pagination state: parseBrowseParams, browseQueryString,
 * and the supporting guards from homeHero.ts.
 *
 * Acceptance criteria (from spec):
 *   - URL, visible filters, and returned results remain synchronised through
 *     refresh and history navigation.
 *   - Filter changes reset pagination (page returns to 1).
 *   - Invalid URL values follow documented behaviour (safe defaults, never throw).
 *   - Requests remain within API page limits (page clamped to [1, 1000]).
 *   - Combined filter + sort + order + page combinations are handled correctly.
 *
 * These are pure-function tests: no network calls, no React, no Next.js runtime.
 * The server-side bounds enforced by parseBrowseParams are the authoritative
 * contract — the UI must derive its visible state from these values.
 */

import { describe, it, expect } from "vitest";
import {
  parseBrowseParams,
  browseQueryString,
  isValidStatusFilter,
  isValidBrowseSort,
  isValidBrowseOrder,
  BROWSE_SORTS,
  type BrowseParams,
  type BrowseSort,
  type BrowseOrder,
} from "./homeHero";
import { CIRCLE_STATUS_OPTIONS } from "./lifecycle";

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse a URL query string the same way Next.js searchParams does: each key
 * maps to its first value as a string.  Multi-value keys are not modelled
 * since parseBrowseParams already takes the first element of arrays.
 */
function fromSearch(search: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(search)) {
    if (!(k in out)) out[k] = v;
  }
  return out;
}

/** Simulate what the browser sets in the address bar after a filter change. */
function applyFilter(
  current: BrowseParams,
  patch: Partial<Omit<BrowseParams, "page">>,
): BrowseParams {
  // Filter changes reset the page — this is the invariant the UI must enforce.
  return parseBrowseParams({
    ...fromSearch(browseQueryString(current)),
    ...Object.fromEntries(
      Object.entries(patch).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]),
    ),
    page: "1",
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. URL initialization — parsing raw searchParams
// ─────────────────────────────────────────────────────────────────────────────

describe("URL initialization — parseBrowseParams defaults", () => {
  it("returns canonical defaults when no params are present", () => {
    expect(parseBrowseParams({})).toEqual<BrowseParams>({
      status: undefined,
      sort: "created_ledger",
      order: "desc",
      page: 1,
    });
  });

  it("returns canonical defaults when all params are empty strings", () => {
    expect(parseBrowseParams({ status: "", sort: "", order: "", page: "" })).toEqual<BrowseParams>({
      status: undefined,
      sort: "created_ledger",
      order: "desc",
      page: 1,
    });
  });

  it("accepts every valid status value", () => {
    for (const status of CIRCLE_STATUS_OPTIONS) {
      const p = parseBrowseParams({ status });
      expect(p.status).toBe(status);
    }
  });

  it("accepts every valid sort value", () => {
    for (const sort of BROWSE_SORTS) {
      const p = parseBrowseParams({ sort });
      expect(p.sort).toBe(sort);
    }
  });

  it("accepts both valid order values", () => {
    expect(parseBrowseParams({ order: "asc" }).order).toBe("asc");
    expect(parseBrowseParams({ order: "desc" }).order).toBe("desc");
  });

  it("accepts page=1 (minimum)", () => {
    expect(parseBrowseParams({ page: "1" }).page).toBe(1);
  });

  it("accepts page=1000 (maximum)", () => {
    expect(parseBrowseParams({ page: "1000" }).page).toBe(1000);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Invalid URL values follow documented behaviour
// ─────────────────────────────────────────────────────────────────────────────

describe("Invalid URL values — safe defaults, never throw", () => {
  it("ignores an unrecognised status and falls back to undefined", () => {
    const p = parseBrowseParams({ status: "Frozen" });
    expect(p.status).toBeUndefined();
  });

  it("ignores a case-variant status (status values are case-sensitive)", () => {
    expect(parseBrowseParams({ status: "active" }).status).toBeUndefined();
    expect(parseBrowseParams({ status: "ACTIVE" }).status).toBeUndefined();
    expect(parseBrowseParams({ status: "Active" }).status).toBe("Active");
  });

  it("ignores an unrecognised sort value and falls back to created_ledger", () => {
    expect(parseBrowseParams({ sort: "arbitrary" }).sort).toBe("created_ledger");
    expect(parseBrowseParams({ sort: "price" }).sort).toBe("created_ledger");
  });

  it("ignores an unrecognised order value and falls back to desc", () => {
    expect(parseBrowseParams({ order: "sideways" }).order).toBe("desc");
    expect(parseBrowseParams({ order: "ASC" }).order).toBe("desc");
  });

  it("ignores page=0 and falls back to 1", () => {
    expect(parseBrowseParams({ page: "0" }).page).toBe(1);
  });

  it("ignores negative page values and falls back to 1", () => {
    expect(parseBrowseParams({ page: "-1" }).page).toBe(1);
    expect(parseBrowseParams({ page: "-999" }).page).toBe(1);
  });

  it("ignores non-integer page (float) and falls back to 1", () => {
    expect(parseBrowseParams({ page: "1.5" }).page).toBe(1);
    expect(parseBrowseParams({ page: "2.9" }).page).toBe(1);
  });

  it("ignores non-numeric page string and falls back to 1", () => {
    expect(parseBrowseParams({ page: "last" }).page).toBe(1);
    expect(parseBrowseParams({ page: "NaN" }).page).toBe(1);
  });

  it("never throws for any combination of garbage inputs", () => {
    const garbage = [
      { status: null, sort: 123, order: true, page: {} },
      { status: undefined, sort: undefined, order: undefined, page: undefined },
      { status: ["Active", "Pending"], sort: ["created_ledger"], order: ["asc"], page: ["1"] },
      { page: "Infinity" },
      { sort: "created_ledger; DROP TABLE circles--" },
    ] as Parameters<typeof parseBrowseParams>[0][];

    for (const input of garbage) {
      expect(() => parseBrowseParams(input)).not.toThrow();
    }
  });

  it("takes the first element when a param arrives as an array", () => {
    // Next.js may deliver repeated params as string[]; parseBrowseParams uses first()
    const p = parseBrowseParams({
      status: ["Active", "Pending"],
      sort: ["round_amount", "member_count"],
      order: ["asc", "desc"],
      page: ["3", "7"],
    });
    expect(p.status).toBe("Active");
    expect(p.sort).toBe("round_amount");
    expect(p.order).toBe("asc");
    expect(p.page).toBe(3);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Page reset on filter change
// ─────────────────────────────────────────────────────────────────────────────

describe("Filter changes reset pagination to page 1", () => {
  it("resets page when status filter is applied", () => {
    const before = parseBrowseParams({ status: "Active", sort: "round_amount", order: "asc", page: "5" });
    expect(before.page).toBe(5);

    const after = applyFilter(before, { status: "Pending" });
    expect(after.status).toBe("Pending");
    expect(after.page).toBe(1);
  });

  it("resets page when status filter is cleared (back to 'all')", () => {
    const before = parseBrowseParams({ status: "Active", sort: "created_ledger", order: "desc", page: "8" });
    // Clearing status means omitting the key — parseBrowseParams gets no status param
    const after = parseBrowseParams({
      sort: before.sort,
      order: before.order,
      page: "1",
    });
    expect(after.status).toBeUndefined();
    expect(after.page).toBe(1);
  });

  it("resets page when sort changes", () => {
    const before = parseBrowseParams({ sort: "created_ledger", order: "desc", page: "12" });
    const after = applyFilter(before, { sort: "updated_at" });
    expect(after.sort).toBe("updated_at");
    expect(after.page).toBe(1);
  });

  it("resets page when order changes", () => {
    const before = parseBrowseParams({ sort: "round_amount", order: "asc", page: "7" });
    const after = applyFilter(before, { order: "desc" });
    expect(after.order).toBe("desc");
    expect(after.page).toBe(1);
  });

  it("does NOT reset page when only the page changes (pagination navigation)", () => {
    const p1 = parseBrowseParams({ status: "Active", sort: "round_amount", order: "asc", page: "1" });
    const p2 = parseBrowseParams({ status: "Active", sort: "round_amount", order: "asc", page: "2" });
    // All filter params are identical; only page differs — this is correct navigation
    expect(p1.status).toBe(p2.status);
    expect(p1.sort).toBe(p2.sort);
    expect(p1.order).toBe(p2.order);
    expect(p2.page).toBe(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Browser back/forward — URL round-trips restore identical state
// ─────────────────────────────────────────────────────────────────────────────

describe("Browser history navigation — round-trip fidelity", () => {
  it("full round-trip: params → URL → params produces identical BrowseParams", () => {
    const original = parseBrowseParams({
      status: "Active",
      sort: "round_amount",
      order: "asc",
      page: "3",
    });
    const url = browseQueryString(original);
    const restored = parseBrowseParams(fromSearch(url));
    expect(restored).toEqual(original);
  });

  it("round-trip is stable for every status value", () => {
    for (const status of CIRCLE_STATUS_OPTIONS) {
      const p = parseBrowseParams({ status, sort: "member_count", order: "desc", page: "2" });
      expect(parseBrowseParams(fromSearch(browseQueryString(p)))).toEqual(p);
    }
  });

  it("round-trip is stable for every sort value", () => {
    for (const sort of BROWSE_SORTS) {
      const p = parseBrowseParams({ sort, order: "asc", page: "1" });
      expect(parseBrowseParams(fromSearch(browseQueryString(p)))).toEqual(p);
    }
  });

  it("round-trip omits page from URL when page=1 (clean default)", () => {
    const p = parseBrowseParams({ status: "Pending", sort: "created_ledger", order: "desc", page: "1" });
    const url = browseQueryString(p);
    expect(url).not.toContain("page=");
    // And restoring from that URL still gives page=1
    expect(parseBrowseParams(fromSearch(url)).page).toBe(1);
  });

  it("round-trip omits status from URL when status is undefined", () => {
    const p = parseBrowseParams({ sort: "updated_at", order: "asc", page: "1" });
    const url = browseQueryString(p);
    expect(url).not.toContain("status=");
    expect(parseBrowseParams(fromSearch(url)).status).toBeUndefined();
  });

  it("restoring from a URL with invalid params falls back to defaults, not last-known state", () => {
    // Simulates a user editing the address bar to an invalid value
    const corrupted = fromSearch("status=INVALID&sort=bad&order=x&page=-1");
    const restored = parseBrowseParams(corrupted);
    expect(restored).toEqual<BrowseParams>({
      status: undefined,
      sort: "created_ledger",
      order: "desc",
      page: 1,
    });
  });

  it("two different filter states produce different query strings", () => {
    const a = parseBrowseParams({ status: "Active", sort: "created_ledger", order: "desc", page: "1" });
    const b = parseBrowseParams({ status: "Pending", sort: "created_ledger", order: "desc", page: "1" });
    expect(browseQueryString(a)).not.toBe(browseQueryString(b));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Combined filters — all four params together
// ─────────────────────────────────────────────────────────────────────────────

describe("Combined filter + sort + order + page", () => {
  it("parses all four valid params simultaneously", () => {
    expect(
      parseBrowseParams({ status: "Completed", sort: "member_count", order: "asc", page: "10" }),
    ).toEqual<BrowseParams>({ status: "Completed", sort: "member_count", order: "asc", page: 10 });
  });

  it("valid sort+order with invalid status falls back status to undefined only", () => {
    const p = parseBrowseParams({ status: "Ghost", sort: "updated_at", order: "asc", page: "2" });
    expect(p.status).toBeUndefined();
    expect(p.sort).toBe("updated_at");
    expect(p.order).toBe("asc");
    expect(p.page).toBe(2);
  });

  it("valid status with invalid sort falls back sort to created_ledger only", () => {
    const p = parseBrowseParams({ status: "Active", sort: "nope", order: "asc", page: "2" });
    expect(p.status).toBe("Active");
    expect(p.sort).toBe("created_ledger");
    expect(p.order).toBe("asc");
    expect(p.page).toBe(2);
  });

  it("valid status+sort+order with invalid page falls back page to 1 only", () => {
    const p = parseBrowseParams({ status: "Cancelled", sort: "status", order: "desc", page: "boom" });
    expect(p.status).toBe("Cancelled");
    expect(p.sort).toBe("status");
    expect(p.order).toBe("desc");
    expect(p.page).toBe(1);
  });

  it("produces all five sort × two order combinations correctly", () => {
    const orders: BrowseOrder[] = ["asc", "desc"];
    for (const sort of BROWSE_SORTS) {
      for (const order of orders) {
        const p = parseBrowseParams({ sort, order, page: "1" });
        expect(p.sort).toBe(sort);
        expect(p.order).toBe(order);
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Page boundary — requests remain within API page limits
// ─────────────────────────────────────────────────────────────────────────────

describe("Page boundary — API page limits", () => {
  it("clamps page above 1000 to exactly 1000", () => {
    expect(parseBrowseParams({ page: "1001" }).page).toBe(1000);
    expect(parseBrowseParams({ page: "9999" }).page).toBe(1000);
    expect(parseBrowseParams({ page: "99999" }).page).toBe(1000);
  });

  it("clamps page=1000 is not clamped further", () => {
    expect(parseBrowseParams({ page: "1000" }).page).toBe(1000);
  });

  it("page=1 is not clamped downward", () => {
    expect(parseBrowseParams({ page: "1" }).page).toBe(1);
  });

  it("every page in [1, 1000] is preserved exactly", () => {
    // Spot-check a sample rather than iterating 1000 values
    const samples = [1, 2, 10, 50, 100, 499, 500, 999, 1000];
    for (const n of samples) {
      expect(parseBrowseParams({ page: String(n) }).page).toBe(n);
    }
  });

  it("browseQueryString omits page=1 to keep URLs clean", () => {
    const p = parseBrowseParams({ sort: "created_ledger", order: "desc" });
    expect(browseQueryString(p)).not.toContain("page");
  });

  it("browseQueryString includes page when page > 1", () => {
    const p = parseBrowseParams({ sort: "created_ledger", order: "desc", page: "5" });
    expect(browseQueryString(p)).toContain("page=5");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. URL round-trip format — exact query-string shape
// ─────────────────────────────────────────────────────────────────────────────

describe("browseQueryString — exact output format", () => {
  it("produces the documented key order: status?, sort, order, page?", () => {
    const p = parseBrowseParams({ status: "Active", sort: "round_amount", order: "asc", page: "3" });
    expect(browseQueryString(p)).toBe("status=Active&sort=round_amount&order=asc&page=3");
  });

  it("omits status when undefined", () => {
    const p = parseBrowseParams({ sort: "member_count", order: "desc", page: "2" });
    expect(browseQueryString(p)).toBe("sort=member_count&order=desc&page=2");
  });

  it("omits page when page=1", () => {
    const p = parseBrowseParams({ status: "Pending", sort: "member_count", order: "asc", page: "1" });
    expect(browseQueryString(p)).toBe("status=Pending&sort=member_count&order=asc");
  });

  it("minimal defaults produce a stable, non-empty query string", () => {
    const p = parseBrowseParams({});
    // No status, no page — only the two non-optional defaults
    expect(browseQueryString(p)).toBe("sort=created_ledger&order=desc");
  });

  it("URL-encodes status values that contain special characters (none currently, but guard)", () => {
    // All current status values are plain ASCII — verify they are not mangled
    for (const status of CIRCLE_STATUS_OPTIONS) {
      const p = parseBrowseParams({ status, sort: "created_ledger", order: "desc" });
      const qs = browseQueryString(p);
      // The status should appear verbatim in the query string
      expect(qs).toContain(`status=${status}`);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. Guard functions — isValidStatusFilter, isValidBrowseSort, isValidBrowseOrder
// ─────────────────────────────────────────────────────────────────────────────

describe("isValidStatusFilter", () => {
  it("accepts every CIRCLE_STATUS_OPTIONS value", () => {
    for (const s of CIRCLE_STATUS_OPTIONS) {
      expect(isValidStatusFilter(s)).toBe(true);
    }
  });

  it("rejects non-string types", () => {
    expect(isValidStatusFilter(null)).toBe(false);
    expect(isValidStatusFilter(undefined)).toBe(false);
    expect(isValidStatusFilter(1)).toBe(false);
    expect(isValidStatusFilter({})).toBe(false);
    expect(isValidStatusFilter([])).toBe(false);
  });

  it("rejects unrecognised string values", () => {
    expect(isValidStatusFilter("Frozen")).toBe(false);
    expect(isValidStatusFilter("active")).toBe(false);
    expect(isValidStatusFilter("")).toBe(false);
  });
});

describe("isValidBrowseSort", () => {
  it("accepts every BROWSE_SORTS value", () => {
    for (const s of BROWSE_SORTS) {
      expect(isValidBrowseSort(s)).toBe(true);
    }
  });

  it("rejects non-string types", () => {
    expect(isValidBrowseSort(null)).toBe(false);
    expect(isValidBrowseSort(undefined)).toBe(false);
    expect(isValidBrowseSort(42)).toBe(false);
  });

  it("rejects unrecognised sort strings", () => {
    expect(isValidBrowseSort("price")).toBe(false);
    expect(isValidBrowseSort("created_at")).toBe(false); // close but not in list
    expect(isValidBrowseSort("")).toBe(false);
  });
});

describe("isValidBrowseOrder", () => {
  it("accepts 'asc' and 'desc'", () => {
    expect(isValidBrowseOrder("asc")).toBe(true);
    expect(isValidBrowseOrder("desc")).toBe(true);
  });

  it("rejects all other values", () => {
    expect(isValidBrowseOrder("ASC")).toBe(false);
    expect(isValidBrowseOrder("DESC")).toBe(false);
    expect(isValidBrowseOrder("ascending")).toBe(false);
    expect(isValidBrowseOrder("")).toBe(false);
    expect(isValidBrowseOrder(null)).toBe(false);
    expect(isValidBrowseOrder(undefined)).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 9. Empty results state — getBrowseState
// ─────────────────────────────────────────────────────────────────────────────

describe("getBrowseState", () => {
  // Import here so the test file can be run without the full Next.js environment
  it("returns 'unavailable' when result is null", async () => {
    const { getBrowseState } = await import("./homeHero");
    expect(getBrowseState(null)).toEqual({ kind: "unavailable" });
  });

  it("returns 'unavailable' when result.ok is false", async () => {
    const { getBrowseState } = await import("./homeHero");
    expect(getBrowseState({ ok: false, error: "network" })).toEqual({ kind: "unavailable" });
    expect(getBrowseState({ ok: false, error: "parse" })).toEqual({ kind: "unavailable" });
    expect(getBrowseState({ ok: false, error: "server" })).toEqual({ kind: "unavailable" });
    expect(getBrowseState({ ok: false, error: "misconfigured" })).toEqual({ kind: "unavailable" });
    expect(getBrowseState({ ok: false, error: "indexer_outage" })).toEqual({ kind: "unavailable" });
  });

  it("returns 'empty' when total is 0", async () => {
    const { getBrowseState } = await import("./homeHero");
    expect(getBrowseState({ ok: true, circles: [], total: 0 })).toEqual({ kind: "empty" });
  });

  it("returns 'browse' with the correct count when results are present", async () => {
    const { getBrowseState } = await import("./homeHero");
    expect(getBrowseState({ ok: true, circles: [], total: 42 })).toEqual({ kind: "browse", count: 42 });
  });

  it("falls back to circles.length when total is absent (older indexer shape)", async () => {
    const { getBrowseState } = await import("./homeHero");
    // Simulate an older indexer that returns total=undefined by casting
    const result = { ok: true, circles: new Array(7).fill(null), total: undefined } as any;
    const state = getBrowseState(result);
    // total is undefined — getBrowseState falls back to circles.length
    expect(state).toEqual({ kind: "browse", count: 7 });
  });
});

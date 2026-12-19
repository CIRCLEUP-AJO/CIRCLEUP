/**
 * SDK-side deprecation policy registry (issue #149, issue #985).
 *
 * This module tracks announced deprecations for indexer API wire fields and
 * SDK symbols.  It is consumed by:
 *
 *   - sdk/src/__tests__/numericWireFormat.test.ts — verifies that an encoding
 *     change is only accepted when a notice with a sunset is on file.
 *   - sdk/src/__tests__/indexerContract.test.ts — verifies deprecation windows
 *     for field-level notices.
 *
 * Policy rules encoded here (see also docs/DEPRECATION_POLICY.md):
 *
 *   • Every notice must have a `sunsetAt` date that is at least
 *     `MINIMUM_WINDOW_DAYS` after `deprecatedAt`.
 *   • Old and new encodings are both served during the window; after the
 *     sunset only the new encoding is accepted.
 *   • `validateDeprecationPolicy` returns schema violations (not throws) so
 *     callers can decide severity.
 *
 * Adding a notice here does NOT make either encoding correct — it records
 * that a migration window exists so tests can verify runtime schema validators
 * accept both forms.  Remove the notice once the sunset date has passed and
 * the old encoding is gone from the indexer.
 */

import type { IndexerEndpointName } from "./indexerSchema";

// ── Types ─────────────────────────────────────────────────────────────────────

/**
 * Wire-type encoding names, matching the `IndexerWireType` subset relevant to
 * numeric fields.  Used to record which encoding an encoding-change notice
 * replaces and which it introduces.
 */
export type WireEncoding =
  | "integer"
  | "decimal integer string"
  | "string"
  | "boolean"
  | "array"
  | "object";

/**
 * A single announced deprecation for one field or endpoint.
 *
 * Instances describe the full migration window; the testing helpers use them
 * to determine whether both old and new encodings should be accepted for a
 * given field on a given date.
 */
export interface DeprecationNotice {
  /**
   * The indexer endpoint identifier (key in `INDEXER_RESPONSE_SCHEMAS`) this
   * notice applies to.
   */
  route: IndexerEndpointName;
  /**
   * JSONPath-style field path the notice applies to, e.g.
   * `"$.pagination.total"` or `"$.circles[0].round_amount"`.
   */
  field: string;
  /** Encoding the field currently uses (the form being deprecated). */
  oldEncoding: WireEncoding;
  /** Encoding the field will use after the migration window. */
  newEncoding: WireEncoding;
  /**
   * ISO-8601 timestamp (at minimum a date string `"YYYY-MM-DD"`) when this
   * deprecation was first announced.  The sunset window is measured from here.
   */
  deprecatedAt: string;
  /**
   * ISO-8601 timestamp after which the old encoding may be removed.  Must be
   * at least `MINIMUM_WINDOW_DAYS` after `deprecatedAt`.
   */
  sunsetAt: string;
  /**
   * The replacement field or encoding description — required so every notice
   * provides a clear migration target.
   */
  replacement: string;
  /** Optional human-readable migration note. */
  note?: string;
}

/**
 * A schema violation returned by `validateDeprecationPolicy`.
 * Never contains response values — only paths and type descriptions.
 */
export interface PolicyViolation {
  /** JSONPath-style location, e.g. `"$[0].sunsetAt"`. */
  path: string;
  /** What the policy requires at `path`. */
  expected: string;
  /** What was found. */
  actual: string;
}

// ── Policy constants ──────────────────────────────────────────────────────────

/**
 * Minimum number of calendar days between `deprecatedAt` and `sunsetAt`.
 * Matches the "2 minor releases or 90 days" rule in docs/DEPRECATION_POLICY.md.
 */
const MINIMUM_WINDOW_DAYS = 90;

/**
 * The public registry export also carries `minimumWindowDays` so test code
 * can reference the constant without hard-coding it.
 */
export const DEPRECATION_POLICY: readonly DeprecationNotice[] & {
  minimumWindowDays: number;
} = Object.assign(
  [] as readonly DeprecationNotice[],
  { minimumWindowDays: MINIMUM_WINDOW_DAYS },
);

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Returns true when `asOf` is strictly before the `sunsetAt` of `notice`,
 * i.e. the migration window is still open.
 */
export function isWithinWindow(notice: DeprecationNotice, asOf: Date): boolean {
  const sunset = Date.parse(notice.sunsetAt);
  if (Number.isNaN(sunset)) return false;
  return asOf.getTime() < sunset;
}

/**
 * Returns true when `asOf` is on or after the `sunsetAt` date, i.e. the
 * migration window has closed and the old encoding may be removed.
 */
export function isPastSunset(notice: DeprecationNotice, asOfIso: string): boolean {
  const asOf = Date.parse(asOfIso);
  const sunset = Date.parse(notice.sunsetAt);
  if (Number.isNaN(asOf) || Number.isNaN(sunset)) return false;
  return asOf >= sunset;
}

/**
 * Returns true when a deprecation notice is currently active for the given
 * route and field path on `asOf`.
 *
 * @param policy  The deprecation registry to search (normally `DEPRECATION_POLICY`).
 * @param route   Endpoint name, e.g. `"memberContributions"`.
 * @param field   JSONPath-style field path, e.g. `"$.pagination.total"`.
 * @param asOf    The date to check against (defaults to now).
 */
export function isDeprecated(
  policy: readonly DeprecationNotice[],
  route: IndexerEndpointName,
  field: string,
  asOf: Date = new Date(),
): boolean {
  const notice = policy.find((n) => n.route === route && n.field === field);
  if (!notice) return false;
  return isWithinWindow(notice, asOf);
}

/**
 * Find the deprecation notice for a given route and field path, if one exists.
 *
 * Returns `undefined` when no notice is on file — not an error, just means the
 * field is not in a deprecation window.
 */
export function findDeprecation(
  route: IndexerEndpointName,
  field: string,
): DeprecationNotice | undefined {
  return DEPRECATION_POLICY.find((n) => n.route === route && n.field === field);
}

/**
 * Validate a list of deprecation notices against the policy rules.
 *
 * Returns a list of violations (empty when every notice is valid).  Violations
 * describe paths and expected values only — never raw data — so they are safe
 * to log.
 *
 * Rules checked:
 *   1. `sunsetAt` must be a parseable ISO-8601 date string.
 *   2. `sunsetAt` must be at least `MINIMUM_WINDOW_DAYS` after `deprecatedAt`.
 *   3. `newEncoding` must differ from `oldEncoding`.
 *   4. `replacement` must be a non-empty string.
 */
export function validateDeprecationPolicy(
  notices: readonly DeprecationNotice[],
): PolicyViolation[] {
  const violations: PolicyViolation[] = [];

  for (let i = 0; i < notices.length; i++) {
    const n = notices[i];
    const base = `$[${i}]`;

    // 1. sunsetAt must be a parseable date string.
    const sunsetMs = Date.parse(n.sunsetAt);
    if (!n.sunsetAt || typeof n.sunsetAt !== "string" || n.sunsetAt.trim() === "") {
      violations.push({ path: `${base}.sunsetAt`, expected: "ISO-8601 timestamp", actual: "missing" });
      continue; // further sunset checks are moot
    }
    if (Number.isNaN(sunsetMs)) {
      violations.push({ path: `${base}.sunsetAt`, expected: "ISO-8601 timestamp", actual: n.sunsetAt });
      continue;
    }

    // 2. sunsetAt must be at least MINIMUM_WINDOW_DAYS after deprecatedAt.
    const deprecatedMs = Date.parse(n.deprecatedAt);
    if (!Number.isNaN(deprecatedMs)) {
      const minSunsetMs = deprecatedMs + MINIMUM_WINDOW_DAYS * 24 * 60 * 60 * 1000;
      if (sunsetMs < minSunsetMs) {
        violations.push({
          path: `${base}.sunsetAt`,
          expected: `at least ${MINIMUM_WINDOW_DAYS} days after deprecatedAt`,
          actual: n.sunsetAt,
        });
      }
    }

    // 3. newEncoding must differ from oldEncoding.
    if (n.oldEncoding === n.newEncoding) {
      violations.push({
        path: `${base}.newEncoding`,
        expected: "an encoding different from oldEncoding",
        actual: n.newEncoding,
      });
    }

    // 4. replacement must be a non-empty string.
    if (typeof n.replacement !== "string" || n.replacement.trim() === "") {
      violations.push({
        path: `${base}.replacement`,
        expected: "non-empty string",
        actual: typeof n.replacement === "string" ? "empty string" : typeof n.replacement,
      });
    }
  }

  return violations;
}

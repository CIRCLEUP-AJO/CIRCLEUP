/**
 * Issue #1051: opaque keyset cursors for the circle registry list.
 *
 * `GET /circles` is paginated and sorted by creation ledger, but offset
 * (`?page=`) pagination degrades on large registries: every page re-scans all
 * earlier rows, and rows inserted between requests shift later pages, which
 * can duplicate or skip circles. The endpoint therefore also accepts
 * `?cursor=`, which continues strictly after the last row of the previous page
 * using the list's full, unique ORDER BY key:
 *
 * | Endpoint     | Order (= keyset)                    | Unique because        |
 * |--------------|-------------------------------------|-----------------------|
 * | GET /circles | created_ledger DIR, id DIR          | id is the circles SERIAL primary key |
 *
 * `DIR` is the request's `order` (`desc` by default). The keyset is identical
 * to the page-based ordering of the endpoint, so a client can read page 1
 * with `?page=1` and continue with the `nextCursor` it returns.
 *
 * Mutation model: the circles projection is append-only and new circles are
 * ingested at ledgers at or above the indexer's checkpoint, so new rows sort
 * after an ascending cursor and before a descending cursor. Under that model
 * every circle that existed when a scan started is returned exactly once in
 * deterministic order while new rows are added:
 *   • ascending scans pick rows inserted mid-scan up on later pages;
 *   • descending (default, newest first) scans see rows inserted mid-scan only
 *     on a new scan, exactly like the contribution history cursor (#898).
 *
 * Cursor tokens are opaque: base64url JSON carrying a format version, the
 * endpoint scope, the query filter (status + order) the token was issued for,
 * and the key values of the last row. Column names and SQL never appear in a
 * token, and the request never accepts a sort expression — only the closed
 * `?sort=` allowlist validated by the route. A token is rejected (HTTP 400)
 * when it is malformed, from another format version, or was issued for a
 * different filter or order. A token whose row has since been removed is
 * still a valid position — keyset comparison does not need the row to exist.
 *
 * Wire contract and deprecation policy (see docs/api deprecation policy and
 * docs/issues/issue-1051-circle-list-cursor-pagination.md): the token layout
 * is a versioned wire format, exactly like the history cursors (#898).
 *
 *   • `CIRCLES_CURSOR_VERSION` is the version of the token layout this build
 *     emits. The payload keys, their order, and the value encoding are frozen
 *     for a given version; any change requires a new version, and the previous
 *     version stays accepted for the documented migration window (see
 *     {@link SUPPORTED_CIRCLES_CURSOR_VERSIONS}).
 *   • Offset pagination (`?page=`) remains fully supported for existing
 *     consumers. Its deprecation, if it ever happens, is announced separately
 *     through the standard deprecation signal and is NOT implied by this
 *     change.
 */

/** Bumped whenever the token layout or the endpoint's keyset changes. */
export const CIRCLES_CURSOR_VERSION = 1;

/**
 * Cursor token versions this build accepts: the current version and, during a
 * transition, previous versions still inside their support window.
 */
export const SUPPORTED_CIRCLES_CURSOR_VERSIONS: readonly number[] = [
  CIRCLES_CURSOR_VERSION,
];

/** Upper bound on an accepted token, to keep validation cheap. */
export const MAX_CIRCLES_CURSOR_LENGTH = 512;

/** Scope of the circle-list cursor (single endpoint today). */
export type CirclesCursorScope = "circlesList";

/** Type of one key component, used to validate decoded values. */
export type CirclesCursorKeyPart = "uint" | "int";

/** Key layout of the circle list cursor (must match its ORDER BY). */
export const CIRCLES_CURSOR_KEYS: Record<CirclesCursorScope, readonly CirclesCursorKeyPart[]> = {
  // created_ledger, id
  circlesList: ["uint", "int"],
};

interface CirclesCursorPayload {
  v: number;
  s: CirclesCursorScope;
  f: string;
  k: string[];
}

const UINT_RE = /^(0|[1-9][0-9]{0,18})$/;
const INT_RE = /^(0|[1-9][0-9]{0,9})$/;
const INT32_MAX = 2_147_483_647;
const BIGINT_MAX = 9_223_372_036_854_775_807n;

function validPart(kind: CirclesCursorKeyPart, value: unknown): value is string {
  if (typeof value !== "string") return false;
  switch (kind) {
    case "uint":
      return UINT_RE.test(value) && BigInt(value) <= BIGINT_MAX;
    case "int":
      return INT_RE.test(value) && Number(value) <= INT32_MAX;
  }
}

/**
 * Canonical description of the query a circle-list cursor belongs to.
 *
 * A cursor only continues the query it came from: the status filter and the
 * sort direction are both part of the keyset's meaning, so both are encoded
 * into the filter string and re-checked when the token is parsed.
 */
export function circlesCursorFilter(
  status: string | undefined,
  order: "asc" | "desc",
): string {
  return `${status ?? "*"}|${order}`;
}

/**
 * Encode the key of the last row on a circle-list page as an opaque cursor.
 *
 * @param filter Canonical filter/order the page was served for (see
 *               {@link circlesCursorFilter}).
 * @param key    Key values of the last row, in {@link CIRCLES_CURSOR_KEYS}
 *               order: the creation ledger and the row id.
 */
export function encodeCirclesCursor(
  filter: string,
  key: ReadonlyArray<string | number | bigint>,
): string {
  const payload: CirclesCursorPayload = {
    v: CIRCLES_CURSOR_VERSION,
    s: "circlesList",
    f: filter,
    k: key.map((part) => String(part)),
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

/** Result of {@link parseCirclesCursor}. */
export type ParsedCirclesCursor =
  /** No `?cursor=` parameter: page-based mode. */
  | { mode: "page" }
  /** `?cursor=` (empty): start a cursor scan from the first row. */
  | { mode: "cursor"; after: null }
  /** `?cursor=<token>`: continue strictly after `after`. */
  | { mode: "cursor"; after: string[] }
  | { error: string };

export const INVALID_CIRCLES_CURSOR_ERROR =
  "cursor is invalid, expired, or was issued for a different circles query; restart the scan without a cursor";

/**
 * Validate a `?cursor=` query value for the circle list.
 *
 * Never throws: every malformed input yields `{ error }` so the endpoint can
 * answer HTTP 400 without exposing decoding details.
 */
export function parseCirclesCursor(
  raw: unknown,
  filter: string,
): ParsedCirclesCursor {
  if (raw === undefined) return { mode: "page" };
  if (typeof raw !== "string") return { error: "cursor must be a single string value" };
  if (raw === "") return { mode: "cursor", after: null };
  if (raw.length > MAX_CIRCLES_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(raw)) {
    return { error: INVALID_CIRCLES_CURSOR_ERROR };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return { error: INVALID_CIRCLES_CURSOR_ERROR };
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: INVALID_CIRCLES_CURSOR_ERROR };
  }
  const p = payload as Partial<CirclesCursorPayload>;
  const layout = CIRCLES_CURSOR_KEYS.circlesList;
  if (
    typeof p.v !== "number" ||
    !SUPPORTED_CIRCLES_CURSOR_VERSIONS.includes(p.v) ||
    p.s !== "circlesList" ||
    p.f !== filter ||
    !Array.isArray(p.k) ||
    p.k.length !== layout.length ||
    !layout.every((kind, i) => validPart(kind, p.k![i]))
  ) {
    return { error: INVALID_CIRCLES_CURSOR_ERROR };
  }
  return { mode: "cursor", after: p.k as string[] };
}

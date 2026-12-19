# API Route Review Checklist

This checklist applies to every new route added to `indexer/src/api.ts`. Work
through every item before merging. If an item does not apply, write a one-line
explanation rather than leaving it blank — a silent skip blocks review.

The checklist is intentionally narrow: it covers controls specific to individual
routes. Shared middleware (CORS, proxy-trust, the shutdown gate, request
tracing) is validated by `indexer/src/api.compat.test.ts`; do not duplicate
those tests here.

---

## 1. Input bounds

- [ ] **Path parameters are validated** before any database or RPC call.  
  Every `:address` or `:member` segment must pass `parseAddress()` (or the
  equivalent regex test for C-only addresses like the CSV export). An
  invalid segment must return HTTP 400 with `{ error: "<label> must be a
  valid Stellar address (G… or C…, 56 characters)" }`.

- [ ] **Query parameters have explicit, bounded parsers**.  
  `?page=`, `?limit=`, `?sort=`, `?order=`, `?status=`, `?circle=`,
  `?ledger=`, `?eventId=` each pass through the appropriate `parseXxx()`
  helper. Unknown or out-of-range values return HTTP 400 with every error
  combined into a single message, never silently default to something else.

- [ ] **`limit` has a hard ceiling** (MAX_LIMIT = 100 for most endpoints, 50
  for activity by default).  Pagination offsets derived from `page × limit`
  must be validated to stay inside `Number.MAX_SAFE_INTEGER`.

- [ ] **Free-text filters are either rejected or matched against a closed set**.
  Any query parameter whose value is used in a SQL clause must pass through
  an allow-list (e.g. `SORTABLE_FIELDS`, `CIRCLE_STATUSES`), never be
  interpolated directly.

---

## 2. Query plan

- [ ] **The query is bounded**.  Every `SELECT` that could scan many rows must
  carry a `LIMIT $N` with an explicit maximum, plus an `OFFSET` derived from
  the validated `page` parameter (or a keyset `WHERE` clause for cursor
  pages). Unbounded `SELECT *` is a denial-of-service vector.

- [ ] **The query uses parameterised values** (`$1`, `$2`, …) for every
  caller-controlled value. No value is interpolated into the SQL string.

- [ ] **JOINs reference indexed columns**.  A new JOIN that references a column
  not covered by an existing index needs a migration that adds one, or a
  documented justification that the join is bounded by a prior `WHERE` clause.

- [ ] **Savepoints are not needed here** (routes are read-only).  If a route
  writes — which should be very rare and require a strong justification —
  use `withTransaction` and document the write path explicitly.

---

## 3. Response size

- [ ] **Grouped or nested responses have an upper-row guard**.  Routes that
  UNION or JOIN multiple tables (e.g. `/circles/:address/rounds`) must
  refuse with HTTP 413 when the aggregate row count exceeds
  `MAX_LIMIT`. See the existing `rounds` handler for the pattern.

- [ ] **CSV export uses `CSV_EXPORT_MAX_ROWS`** and returns HTTP 413 (not a
  truncated file) when exceeded.

- [ ] **History endpoints use `toSafeInteger()` on every computed numeric
  field** before writing it into the JSON body.  A BIGINT that overflows
  `Number.MAX_SAFE_INTEGER` must be caught and surfaced as an HTTP 500 with
  a safe error message, never silently rounded.

---

## 4. Error shape

- [ ] **All error responses use `sendError(res, status, message)`**.  No route
  calls `res.json({ error: ... })` directly — `sendError` guarantees the
  `{ error: { message, details } }` envelope and prevents leaking stack
  traces or database error messages.

- [ ] **404 responses include a `detail` and `address` field** (for entity-not-
  found errors) so clients can distinguish "not indexed yet" from other
  failures without parsing the message string.

- [ ] **500 responses pass `getErrorMessage(err)` as `details`**, not the raw
  error object.  `getErrorMessage` extracts the `.message` string safely.

- [ ] **The route never surfaces the raw SQL, table name, column name, or
  connection string** in a response body, even in development.

---

## 5. Rate-limit bucket assignment

- [ ] **The route is assigned to exactly one rate-limit bucket**:
  - `listRateLimiter` — paginated, sortable, joined list reads (most expensive).
  - `historyRateLimiter` — paginated history/activity/contribution reads.
  - `detailRateLimiter` — single-entity reads (circle detail, reputation, summary).
  - `healthRateLimiter` — health, metrics, liveness, and readiness probes.
  
  The bucket is chosen by cost and abuse profile, not by endpoint path alone.
  A new endpoint that is cheap for one caller but walkable by an attacker
  belongs in `historyRateLimiter` even if it looks like a "detail" read.

- [ ] **Rate limiting alone does not make a route safe**.  Input validation,
  query bounds, and response-size limits must all be in place
  independently — rate limits only reduce the peak damage from abuse that
  slips past those controls.

---

## 6. Cache policy

- [ ] **Non-CSV routes do not set explicit `Cache-Control` headers** unless
  there is a specific reason. The default (no header) lets the reverse proxy
  or CDN apply its own policy consistently.

- [ ] **The CSV export sets `Cache-Control: no-store`** and
  `X-Content-Type-Options: nosniff`. Both must be present on the HTTP 200
  path; neither is needed on 404 or 413 error responses.

- [ ] **Diagnostic routes** (`/indexer/state`, `/indexer/failures`,
  `/indexer/schema`, `/indexer/deprecations`) may be cached for a short
  interval (e.g. `max-age=10`) by an upstream proxy, but must never be
  cached by the client (`no-store` or `private`).

---

## 7. Logging and privacy

- [ ] **Path parameters logged via `redactAddress()`**.  Any Stellar address
  that appears in a `console.error` or structured log call must be passed
  through `redactAddress()` first (renders as `GAAZ…CCWN`, 9 chars). Full
  addresses must never appear in logs.

- [ ] **Request tracing uses `res.locals.requestId`**, not the raw
  `X-Request-ID` header value. The tracing middleware already validates and
  normalises the header; the route just reads `res.locals.requestId`.

- [ ] **No query-parameter values, response-body values, or database row
  values are written to logs**. Log the route class, the status code, and
  counts — not the data.

- [ ] **Error logs use `getErrorMessage(err)`, not `JSON.stringify(err)`**.
  Raw database errors can include the connection string or partial query
  text; `getErrorMessage` extracts only the `.message` string.

---

## 8. Deprecation signalling (when retiring a field or route)

- [ ] **`markDeprecated(res, { since, sunset, replacement })` is called**
  before `res.json()` on every deprecated route or field.

- [ ] **The deprecated field/route is added to `API_DEPRECATIONS`** in
  `indexer/src/apiDeprecation.ts`.

- [ ] **The response body includes `...(res.locals.deprecation ? { deprecated:
  res.locals.deprecation } : {})`** so clients can detect the window
  without parsing response headers.

- [ ] **A fixture in `sdk/src/__tests__/indexerResponseFixtures.ts` and a test
  in `sdk/src/__tests__/indexerContract.test.ts` cover the transition window**
  — both old and new forms must pass schema validation during the window.

- [ ] **`CONTRIBUTING.md`'s "API response field changed" checklist is satisfied**:
  the field appears in the deprecation registry with `since`, `sunset`, and
  `replacement`; `Deprecation` and `Sunset` headers are emitted; and the
  compatibility test covers the window.

---

## 9. Checklist summary (copy into PR description)

```
### Route checklist: <METHOD> <path>

#### Input bounds
- [ ] Path params validated with parseAddress / isSorobanContractId
- [ ] Query params pass through parseXxx helpers; unknown values → 400
- [ ] limit has a hard ceiling; page × limit stays inside safe-integer range
- [ ] No caller-controlled value is interpolated into SQL

#### Query plan
- [ ] Every SELECT carries LIMIT $N
- [ ] All caller values use $1/$2 placeholders
- [ ] New JOINs reference indexed columns (or justify the absence)

#### Response size
- [ ] Grouped responses refuse with 413 above MAX_LIMIT rows
- [ ] All computed numeric fields pass through toSafeInteger()

#### Error shape
- [ ] All errors use sendError(); no raw objects or SQL in responses
- [ ] 404s include detail and address fields
- [ ] 500s pass getErrorMessage(err) as details

#### Rate-limit bucket
- [ ] Assigned to: listRateLimiter / historyRateLimiter / detailRateLimiter / healthRateLimiter
- [ ] Justification: <why this bucket?>
- [ ] Rate limiting alone does not make this route safe (input validation and
  query bounds are both present)

#### Cache policy
- [ ] No unexpected Cache-Control header
- [ ] CSV: Cache-Control: no-store + X-Content-Type-Options: nosniff

#### Logging and privacy
- [ ] Addresses logged via redactAddress()
- [ ] No query-param or response values logged
- [ ] Error logs use getErrorMessage(err)

#### Deprecation (if retiring a field or route)
- [ ] markDeprecated() called; API_DEPRECATIONS updated
- [ ] Transition-window fixture and test added
- [ ] CONTRIBUTING.md deprecation checklist satisfied
```

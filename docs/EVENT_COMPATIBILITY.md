# CircleUp — Event Versioning and Compatibility Rules

Contract event topics and data tuples are a **public integration contract**.
The indexer replays them from genesis to rebuild its projections, so a change
to an event's layout or meaning can break historical replay or, worse, project
wrong data without anyone noticing. This document sets the rules for changing
events and explains how the indexer handles shapes it does not recognise.

Field-level schemas live in [EVENTS.md](EVENTS.md). The machine-readable copy
is the registry in `indexer/src/eventSchemas.ts`. Every consumed event has an
entry there, and the indexer checks every event against it before running a
handler.

---

## 1. Inventory

| Contract | Event | Schema version | Indexer handling |
|---|---|---|---|
| factory | `circle_created` | 1 | projected |
| circle | `initialized` | **2** (`members` added) | projected |
| circle | `joined` | 1 | projected |
| circle | `active` | 1 | projected |
| circle | `contributed` | 1 | projected |
| circle | `payout` | 1 | projected |
| circle | `default` | 1 | projected |
| circle | `round_started` | 1 | projected |
| circle | `exceptional_settlement` | 1 | projected |
| circle | `completed` | 1 | projected |
| circle | `cancelled` | 1 | projected |
| circle | `collateral_released` | 1 | ignored (derivation rule) |
| circle | `closed` | 1 | projected |
| circle | `paused` | 1 | projected |
| circle | `resumed` | 1 | projected |
| reputation | `score_updated` | 1 | projected |
| reputation | `increment` | 1 (legacy, no longer emitted) | projected |
| reputation | `caller_added` | 1 | ignored (on-chain allowlist) |
| reputation | `caller_removed` | 1 | ignored (on-chain allowlist) |

"Ignored" means the shape is still validated and documented, but no projection
is written. The reason is recorded in the registry's `notes` and in
[LIFECYCLE_EVENT_MATRIX.md](LIFECYCLE_EVENT_MATRIX.md).

---

## 2. Per-event reference

Each entry below documents: the topic pair that acts as a stable filter key,
the payload field order and types, what triggers the event, what state
transition it signals, and what contract state must be true for it to fire.
Version history records when fields were added.

### `factory/circle_created`

**Topics:** `("factory", "circle_created")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `creator` | `address` | v1 |
| 2 | `circle_index` | `u32` | v1 |

**Lifecycle meaning:** Emitted at the end of a successful `create_circle` call,
after deploy, `initialize`, and `add_authorized_caller` all commit. Signals
that a new circle is live, registered in the factory registry, and authorized
to award reputation points.

**Availability conditions:** The factory must have been initialized
(`DataKey::Admin` present). Input validation must pass (member count, round
amount, deadline bounds, no duplicates). Deploy and nested contract calls must
succeed. The event fires only once per successful `create_circle` invocation —
a failed call rolls back the entire transaction and emits nothing.

**Version history:**
- v1 (initial): `circle_address`, `creator`, `circle_index`

---

### `circle/initialized`

**Topics:** `("circle", "initialized")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `member_count` | `u32` | v1 |
| 2 | `round_amount` | `i128` | v1 |
| 3 | `members` | `address_vec` | v2 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted at the end of `initialize`, recording the
circle's immutable configuration. Signals the Pending state: the circle is
configured but no member has locked collateral yet. The `members` vector (v2+)
is the payout rotation in the order the creator specified — array position maps
directly to `payout_order` (0-based).

**Availability conditions:** Circle must not have been initialized previously
(`DataKey::Initialized` absent). `initialize` must be called by the factory
(which is set as the circle's admin). The event fires exactly once per circle
lifetime.

**Version history:**
- v1: `circle_address`, `member_count`, `round_amount`
- v2: appended `members: Vec<Address>` (trailing, optional for replay)

---

### `circle/joined`

**Topics:** `("circle", "joined")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `member` | `address` | v1 |
| 2 | `join_order` | `u32` | v1 |
| 3 | `collateral` | `i128` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted when a member calls `join` and their collateral
lock succeeds. `join_order` is 1-based. When `join_order == member_count` this
event immediately precedes `circle/active` in the same transaction, signalling
that the last slot is filled.

**Availability conditions:** Circle must be in Pending state. The calling
address must be in the configured member list. The member must not have
previously joined. The member must authorize the collateral transfer.

**Version history:**
- v1 (initial): all four fields

---

### `circle/active`

**Topics:** `("circle", "active")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `deadline_ledger` | `u64` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted in the same transaction as the last
`circle/joined`, immediately after it. Signals the Pending → Active state
transition. `deadline_ledger` is the ledger after which contributions for
round 0 are rejected.

**Availability conditions:** Circle must be in Pending state. All configured
members must have joined (this event is only emitted once `join_order ==
member_count`).

**Version history:**
- v1 (initial): `circle_address`, `deadline_ledger`

---

### `circle/contributed`

**Topics:** `("circle", "contributed")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `member` | `address` | v1 |
| 2 | `round_index` | `u32` | v1 |
| 3 | `amount` | `i128` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted when a member's round contribution is accepted.
`amount` equals `round_amount` (the per-member per-round figure set at
initialization). `round_index` identifies which round's pot this contributes
to. The event does not by itself trigger a payout; the payout fires separately
once all members have contributed (or the deadline passes).

**Availability conditions:** Circle must be Active (not Paused, Completed,
Cancelled, or Closed). The member must not have already contributed in
`round_index`. The current ledger must be at or before `deadline_ledger` for
the current round. The member must authorize the USDC transfer.

**Version history:**
- v1 (initial): all four fields

---

### `circle/payout`

**Topics:** `("circle", "payout")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `recipient` | `address` | v1 |
| 2 | `amount` | `i128` | v1 |
| 3 | `round_index` | `u32` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted when the full pot is transferred to the round's
designated recipient (all members contributed on time). `amount` equals
`round_amount × member_count`. Followed in the same transaction by either
`circle/round_started` (if rounds remain) or `circle/completed` (if this was
the final round).

**Availability conditions:** Circle must be Active. All members must have
contributed for `round_index` (no defaults). The contract resolves the payout
when triggered by any member calling `payout`.

**Version history:**
- v1 (initial): all four fields

---

### `circle/default`

**Topics:** `("circle", "default")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `member` | `address` | v1 |
| 2 | `penalty` | `i128` | v1 |
| 3 | `round_index` | `u32` | v1 |
| 4 | `new_collateral` | `i128` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted during `settle_round` for each member who did
not contribute by `deadline_ledger`. `penalty` is 20 % of the member's
collateral at the time of settlement (computed as `collateral × PENALTY_BPS /
BPS_DENOM`). `new_collateral` is the balance after the deduction. Emitted
before `circle/exceptional_settlement` in the same transaction.

**Availability conditions:** Circle must be Active. The current ledger must be
past `deadline_ledger` for `round_index`. At least one member must not have
contributed. `settle_round` must be called (by any member) to trigger this.

**Version history:**
- v1 (initial): all five fields

---

### `circle/round_started`

**Topics:** `("circle", "round_started")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `round_index` | `u32` | v1 |
| 2 | `recipient` | `address` | v1 |
| 3 | `deadline_ledger` | `u64` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted after a full-contribution payout advances to the
next round. Signals that `round_index` is now open for contributions.
`recipient` is the member scheduled to receive this round's pot. Not emitted
after the final round (which produces `circle/completed` instead).

**Availability conditions:** Circle must be Active. The previous round must
have resolved via `circle/payout` (all members contributed) in the same
transaction. A new round must remain (`round_index < member_count - 1` before
this event fires, so `round_index` here is `>= 1`).

**Version history:**
- v1 (initial): all four fields

---

### `circle/exceptional_settlement`

**Topics:** `("circle", "exceptional_settlement")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `recipient` | `address` | v1 |
| 2 | `pot` | `i128` | v1 |
| 3 | `round_index` | `u32` | v1 |
| 4 | `defaulted_count` | `u32` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted during `settle_round` when at least one member
defaulted. `pot` is the actual USDC transferred, which may be less than
`round_amount × member_count` because defaulters' contributions are absent.
`defaulted_count` is the number of members who missed the deadline. Emitted
after all `circle/default` events for the round, before the payout and
`round_started`/`completed` events.

**Availability conditions:** Same as `circle/default` — `settle_round` called
past `deadline_ledger` with at least one non-contributor.

**Version history:**
- v1 (initial): all five fields

---

### `circle/completed`

**Topics:** `("circle", "completed")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `member_count` | `u32` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted after the final round's payout. Signals the
Active → Completed state transition. After this event the circle is eligible
for `close`. `member_count` equals the total number of rounds that were run.

**Availability conditions:** Circle must be Active. The final round (index
`member_count - 1`) must have just paid out in the same transaction.

**Version history:**
- v1 (initial): `circle_address`, `member_count`

---

### `circle/cancelled`

**Topics:** `("circle", "cancelled")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `caller` | `address` | v1 |
| 2 | `ledger` | `u32` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted when a member cancels a Pending circle before
all slots are filled. Signals the Pending → Cancelled state transition. After
this event the circle is eligible for `close` (which releases any collateral
already locked by earlier joiners).

**Availability conditions:** Circle must be in Pending state (not yet Active).
Any member who has already joined may cancel.

**Version history:**
- v1 (initial): `circle_address`, `caller`, `ledger`

---

### `circle/collateral_released`

**Topics:** `("circle", "collateral_released")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `member` | `address` | v1 |
| 2 | `collateral` | `i128` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted during `close` for each member whose collateral
balance is positive. One event fires per member, in member-list order. All
`collateral_released` events precede the `circle/closed` event in the same
transaction.

**Indexer handling:** **Ignored.** The aggregate release is projected from the
single `circle/closed` event (`total_released`, `total_expected_collateral`).
Projecting per-member releases would require a row per member that the indexer
can derive from `circle_members`; the closed event carries the totals needed
for settlement reporting. The shape is still validated and registered so that
future indexer versions can project it without a schema change.

**Availability conditions:** Circle must be Completed or Cancelled. `close`
must be called by any member.

**Version history:**
- v1 (initial): `circle_address`, `member`, `collateral`

---

### `circle/closed`

**Topics:** `("circle", "closed")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `closer` | `address` | v1 |
| 2 | `total_released` | `i128` | v1 |
| 3 | `total_expected_collateral` | `i128` | v1 |
| 4 | `reason` | `symbol` | v1 |

`circle_address` (field 0) must equal the emitting contract address.
`reason` is `"completed"` or `"cancelled"`.

**Lifecycle meaning:** Emitted once at the end of `close`, after all per-member
`collateral_released` events. Signals the final → Closed state transition.
`total_expected_collateral - total_released` equals the total USDC forfeited
to penalties across all members.

**Availability conditions:** Circle must be Completed or Cancelled. `close`
must be called by any member. All per-member collateral must have been released
in the same transaction before this event fires.

**Version history:**
- v1 (initial): all five fields

---

### `circle/paused`

**Topics:** `("circle", "paused")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `admin` | `address` | v1 |
| 2 | `ledger` | `u32` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted when the circle admin pauses an Active circle.
Pause is an overlay: the lifecycle `status` column (Pending / Active /
Completed / etc.) is not modified. Only the `paused` flag is toggled. While
paused, member contributions are blocked.

**Availability conditions:** Circle must be Active (not already paused,
Completed, Cancelled, or Closed). The caller must be the circle admin.

**Version history:**
- v1 (initial): `circle_address`, `admin`, `ledger`

---

### `circle/resumed`

**Topics:** `("circle", "resumed")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `circle_address` | `address` | v1 |
| 1 | `admin` | `address` | v1 |
| 2 | `ledger` | `u32` | v1 |

`circle_address` (field 0) must equal the emitting contract address.

**Lifecycle meaning:** Emitted when the circle admin resumes a paused circle.
Like `circle/paused`, this only toggles the `paused` flag and never changes
the lifecycle `status`. Contributions are unblocked immediately.

**Availability conditions:** Circle must be Active and currently paused. The
caller must be the circle admin.

**Version history:**
- v1 (initial): `circle_address`, `admin`, `ledger`

---

### `reputation/score_updated`

**Topics:** `("reputation", "score_updated")` — 2 topics total

**Payload (data tuple, field order is stable):**

| # | Field | Kind | Since |
|---|-------|------|-------|
| 0 | `member` | `address` | v1 |
| 1 | `new_total_score` | `u32` | v1 |

**Lifecycle meaning:** Emitted when a circle awards a reputation point to a
member after a successful payout. `new_total_score` is the member's total score
after the increment. Scores are monotonically non-decreasing.

**Availability conditions:** The calling contract must be in the reputation
contract's authorized-callers list (and not in the revoked list). The member
must exist. The score must not overflow `u32`.

**Version history:**
- v1 (initial): `member`, `new_total_score`
- Supersedes the legacy `reputation/increment` event.

---

### `reputation/increment` *(legacy)*

**Topics:** `("reputation", "increment", <member: address>)` — 3 topics total

**Payload (scalar):**

| Field | Kind | Since |
|-------|------|-------|
| `score` | `u32` | v1 |

**Lifecycle meaning:** Legacy form of reputation increment used by older
contract builds. The member address is carried in `topic[2]` rather than the
data payload, and `score` is a bare scalar (not a tuple). Current contracts
emit `reputation/score_updated` instead.

**Indexer handling:** Projected for historical replay. The handler reads the
member from `topics[2]` and the score from the scalar data field.

**Availability conditions:** Same as `score_updated` — only older contract
builds emit this shape.

**Version history:**
- v1: original shape; deprecated in favor of `score_updated`

---

### `reputation/caller_added`

**Topics:** `("reputation", "caller_added")` — 2 topics total

**Payload (scalar):**

| Field | Kind | Since |
|-------|------|-------|
| `circle` | `address` | v1 |

**Lifecycle meaning:** Emitted when the factory registers a newly deployed
circle as an authorized reputation caller. Signals that `circle` may now call
`increment` on the reputation contract.

**Indexer handling:** **Ignored.** Authorization state is read on-chain via
`get_authorized_callers` rather than projected from events.

**Availability conditions:** The caller must be the reputation contract's
admin (the factory). The address must not already be authorized.

**Version history:**
- v1 (initial): `circle`

---

### `reputation/caller_removed`

**Topics:** `("reputation", "caller_removed")` — 2 topics total

**Payload (scalar):**

| Field | Kind | Since |
|-------|------|-------|
| `circle` | `address` | v1 |

**Lifecycle meaning:** Emitted when an authorized circle's reputation-increment
permission is permanently revoked. Revocation is permanent: once an address is
revoked, adding it back to the allowlist has no effect.

**Indexer handling:** **Ignored.** Revocation state is read on-chain via
`get_revoked_callers` rather than projected from events.

**Availability conditions:** The caller must be the reputation contract's
admin. The address must currently be authorized (not already revoked).

**Version history:**
- v1 (initial): `circle`

---

## 3. Versioning rules

A version number belongs to one `(family, name)` pair, starts at 1, and is
stored as `version` in the registry.

### Backwards-compatible changes (same event name, bump `version`)

- **Appending a trailing field** to a data tuple. Declare it in the registry
  with `since: <new version>`. Older events that lack it still match. Example:
  `circle/initialized` v2 appended `members: Vec<Address>`.

Consumers must ignore trailing fields they do not know. The indexer does this:
an event with *more* fields than its newest known version still projects, using
the fields it understands (see the fixture "circle/contributed with unknown
trailing field").

### Breaking changes (new event name, explicit decision)

- Removing, reordering or retyping a field.
- Changing a field's meaning or unit (e.g. stroops → whole USDC), even with the
  type unchanged.
- Moving data between topics and payload.
- Changing the topic count or the family namespace.

A breaking change **must** ship as a new event name (e.g. `payout_v2`) next to
the old one for as long as the old one can appear in replayed ledgers. The PR
must include:

1. A note in the PR description recording the version decision ("breaking →
   `payout_v2`", or "compatible → `payout` v2, trailing field `foo`").
2. A new registry entry, a new handler, and updates to [EVENTS.md](EVENTS.md) and
   [LIFECYCLE_EVENT_MATRIX.md](LIFECYCLE_EVENT_MATRIX.md).
3. Fixtures for both the old and the new shape (section 5).

Changing a field in place, without a new name, is never allowed. The indexer
would quarantine every new event (section 4). A change that happened to keep
the types but alter the meaning would be projected wrongly and go unnoticed,
which is why it counts as breaking.

### Retiring an event

An event the contracts no longer emit stays in the registry while any ledger
the indexer may replay could contain it. `reputation/increment` is an example.
Mark it as legacy in `notes` and in EVENTS.md. Remove it only once `START_LEDGER`
is past the last ledger that emitted it.

---

## 4. Unknown and incompatible events

Before choosing a handler, `classifyEvent` (`indexer/src/eventSchemas.ts`)
sorts every event from a watched contract into one of four outcomes:

| Outcome | Meaning | What the indexer does |
|---|---|---|
| `projected` | Known event, payload matches a supported version | Runs the handler |
| `ignored` | Known event, deliberately not projected | Nothing (no failure) |
| `unknown` | Topic not in the registry, missing topics, or unknown family | **Quarantine** |
| `incompatible` | Known topic, but the payload matches no supported version: too few fields, wrong field types, wrong topic count, or a `circle_address` field that differs from the emitting contract | **Quarantine** |

**Quarantine** means the event is never projected. It is still visible and can
be recovered:

- `routeEvent` gives it a handler that throws `UnsupportedEventError`.
  `processLedger` rolls back that event's savepoint, so the event is **not**
  recorded in `ingested_events`. It writes a payload-free row to
  `event_failures` with `error_name = 'UnsupportedEventError'` and a message
  naming the event type and the reason (for example
  `field 3 (round_index): expected u32`).
- The error is classified `permanent`, so the ledger still commits and the
  indexer moves on instead of retrying in a hot loop.
- Operators can see quarantined events through `GET /indexer/failures` and
  through the open-failure count in `GET /health`.
- **Recovery:** deploy an indexer that understands the new shape (registry
  entry + handler), then run
  `npm run replay --workspace=indexer -- --retry-failed`. The cursor rewinds to
  the oldest open failure, the event ingests normally, and its failure row is
  resolved in the same transaction. Events that already committed keep their
  dedup rows, so nothing is applied twice.
- If an operator decides a quarantined event is safe to ignore, they
  acknowledge it in `event_failures` (`acknowledged_at`, `acknowledged_note`)
  rather than deleting it.

Before quarantine existed, unknown circle events and events with fewer than two
topics were dropped silently. A payload with swapped fields could be projected
with values in the wrong columns.

---

## 5. Fixtures

`indexer/src/fixtures/event-fixtures.ts` holds typed fixtures, each field
tagged with its Soroban kind:

- `SUPPORTED_EVENT_FIXTURES`: exactly one fixture per registry entry, in the
  newest shape the contracts emit.
- `COMPATIBLE_VARIANT_FIXTURES`: historical shapes that must still replay
  (e.g. `initialized` v1) and forward-compatible additions.
- `QUARANTINED_VARIANT_FIXTURES`: shapes that must be rejected (reordered,
  truncated or retyped fields, a mismatched emitter, unknown names and
  families).

`indexer/src/eventSchemas.test.ts` encodes every fixture to real `xdr.ScVal`
values and runs it through the same decode → classify → route path as the
live poller. Projected fixtures then go through their handler with a recording
Postgres client, and the test compares the SQL parameters field by field with
the event payload. The test fails if:

- a registry entry has no supported fixture, or its fixture is not at the
  newest version;
- a fixture's classification changes; or
- a handler writes a value that differs from the event payload.

**Maintenance rules**

1. A PR that changes an emitted event in `contracts/` updates its fixture in
   the same PR. The contract-side test for the payload (e.g.
   `test_initialized_event_carries_rotation_as_trailing_field` in
   `contracts/circle/src/tests.rs`) pins the emitted shape on that side.
2. Never edit a fixture just to make a failing test pass. A supported fixture
   that stops classifying as `projected` means the change is breaking, so
   apply section 3.
3. When a shape is superseded, move the old fixture to
   `COMPATIBLE_VARIANT_FIXTURES` and keep it for as long as the event is kept
   in the registry.

---

## 6. Schema review process

Schema changes go through a structured review to prevent silent breakage.
The review is part of the PR process documented in [CONTRIBUTING.md](../CONTRIBUTING.md)
under "Event Schema Review".

### What reviewers check

1. **Classification decision recorded.** The PR description must state
   explicitly whether the change is backwards-compatible (trailing append) or
   breaking (new event name). No classification decision means the PR is not
   ready for review.

2. **Three-file consistency.** `docs/EVENTS.md`, `indexer/src/eventSchemas.ts`,
   and `indexer/src/fixtures/event-fixtures.ts` must all be updated in the same
   PR. The test suite enforces this mechanically (a missing fixture fails the
   registry coverage test), but reviewers verify that the documentation matches
   the code.

3. **Field order is stable.** Reviewers check that existing fields in the
   registry entry are not reordered, and that any new field has `since` set to
   the bumped version number.

4. **Historical fixture preserved.** When a field is appended, the old shape
   must remain as a fixture in `COMPATIBLE_VARIANT_FIXTURES` to prove backward
   compatibility is real, not just asserted.

5. **Quarantine fixtures for breaking shapes.** A breaking change (wrong field
   order, wrong type, truncated tuple) must have a corresponding entry in
   `QUARANTINED_VARIANT_FIXTURES` to prove the classifier rejects it.

6. **Projection test updated.** The `eventSchemas.test.ts` projection test for
   the changed event must be updated to assert the exact SQL parameters emitted
   by the new shape.

7. **This document updated.** The per-event reference table (section 2) and
   the inventory table (section 1) must reflect any new field, version bump,
   or handling change.

### Minimum PR checklist for event changes

- [ ] Classification decision noted in PR description (compatible / breaking)
- [ ] `docs/EVENTS.md` updated (payload table, invariants)
- [ ] `docs/EVENT_COMPATIBILITY.md` updated (section 1 inventory, section 2 per-event entry)
- [ ] `indexer/src/eventSchemas.ts` updated (`version` bumped, `since` set on new field)
- [ ] `indexer/src/fixtures/event-fixtures.ts` updated (new supported fixture; old shape moved to compatible variants)
- [ ] `indexer/src/eventSchemas.test.ts` updated (projection test reflects new shape)
- [ ] `CHANGELOG.md` updated under `[Unreleased]`

Run before opening:
```bash
npm test --workspace=indexer
npm run test:incidents --workspace=indexer
```

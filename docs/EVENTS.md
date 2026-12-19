<<<<<<< HEAD
# CircleUp Event Catalog

This document provides a complete reference for all events emitted by the CircleUp contracts. Events are part of the permanent public history and are used by the indexer to project state into PostgreSQL.

## Decoding Events in the SDK

Event decoding is a **supported, versioned public SDK boundary**. Integrators who consume Soroban events directly (from RPC `getEvents`, a stream, or an archive) should use the SDK decoder rather than re-implementing topic/data parsing. The indexer uses the same decoder internally; the SDK does **not** expose indexer database projections (PostgreSQL tables, columns, or upsert semantics) as contract semantics.

### Entry point

```ts
import { decodeCircleUpEvent, decodeCircleUpEvents } from "@circleup/sdk";

const result = decodeCircleUpEvent({
  topics: rawEvent.topic,   // XDR-decoded ScVal[]
  data: rawEvent.value,     // XDR-decoded ScVal
  ledger: rawEvent.ledger,
  txHash: rawEvent.txHash,
  eventIndex: rawEvent.index,
});

switch (result.kind) {
  case "known":
    // result.event is a discriminated union member (see below)
    break;
  case "unknown":
    // A well-formed event this SDK version does not model yet.
    // result.source / result.name are preserved; payload is NOT defaulted.
    break;
  case "malformed":
    // Topics/data did not match any documented shape.
    // result.reason explains why; never treat as a valid event.
    break;
}
```

`decodeCircleUpEvents` applies the same logic to a batch and returns results in input order, so a single bad event never aborts a stream.

### Result contract

Decoding never throws for bad input and never fabricates default values. Every call returns exactly one of:

| `kind` | Meaning | Guarantees |
|--------|---------|------------|
| `"known"` | Topics matched a documented event **and** the data tuple matched a supported shape (including historical/legacy shapes). | `event` is fully typed; all fields are present and validated. |
| `"unknown"` | Topics are a well-formed `(family, name)` pair that this SDK version does not model (e.g. a newly added event variant). | `source`, `name`, and the raw `topics`/`data` are preserved. No payload fields are synthesized. |
| `"malformed"` | Topics are not a valid `(family, name)` pair, or the data tuple does not match any supported shape for that event (wrong arity, wrong type, truncated). | `reason` is a machine-readable string; no `event` is returned. |

Rules integrators can rely on:

- An `"unknown"` or `"malformed"` result is **never** returned as a `"known"` event with default/zero fields.
- Unknown variants are representable, so a new contract event is surfaced (not silently dropped) and can be logged or forwarded.
- Malformed events are distinguishable from unknown ones, so alerting can treat them differently.

### Event envelope

Every `"known"` result carries a common envelope plus a typed payload:

```ts
interface CircleUpEventEnvelope {
  source: "factory" | "circle" | "reputation"; // event family from topic[0]
  name: string;                                // event name from topic[1]
  ledger: number;                              // ledger sequence
  txHash: string;                              // transaction hash
  eventIndex: number;                          // index within the transaction
  payload: CircleUpEventPayload;               // discriminated union, see below
}
```

`payload` is a discriminated union keyed by `type` (e.g. `"circle/payout"`, `"factory/circle_created"`, `"reputation/score_updated"`), with one member per documented event below. Ordering is preserved from the chain: events are ordered by `(ledger, txHash, eventIndex)`.

### Versioning of the decoder

- The decoder is versioned with the SDK package. A given SDK version decodes every event shape documented in this catalog up to and including that version, **plus** historical/legacy shapes (e.g. `reputation/increment`, v1 `circle/initialized` without `members`).
- New event variants or appended data fields are additive: older SDK versions return `"unknown"` (or `"malformed"` if the arity changed) rather than mis-decoding.
- Breaking changes require a new event name (see Compatibility Rules), so existing union members remain stable.

### What is intentionally not part of the SDK boundary

- PostgreSQL tables, columns, and projection/upsert logic (indexer-only).
- Indexer-internal ordering or dedup keys beyond `(ledger, txHash, eventIndex)`.
- Any assumption that an event was already projected into a database.

### Example: consuming events directly

```ts
import { decodeCircleUpEvents } from "@circleup/sdk";

for (const raw of await fetchEventsFromRpc(cursor)) {
  const results = decodeCircleUpEvents(raw.map(toDecodeInput));
  for (const r of results) {
    if (r.kind === "known" && r.event.payload.type === "circle/payout") {
      console.log(r.event.payload.recipient, r.event.payload.amount);
    } else if (r.kind === "unknown") {
      console.warn("unmodelled event", r.source, r.name);
    } else {
      console.error("malformed event", r.reason);
    }
  }
}
```

Fixture coverage for historical event shapes lives alongside the decoder tests; see `indexer/src/fixtures/event-fixtures.ts` for the encoded fixtures and the SDK decoder test suite for the expected `known`/`unknown`/`malformed` outcomes.

## Event Schema Versioning

- **Topics** (family + name) are immutable for a given event name
- **Data fields** can be appended (backward compatible) but not reordered or removed
- A breaking change requires a new event name (e.g., `payout_v2`)
- See `indexer/src/eventSchemas.ts` for the machine-readable registry

---

## Factory Events

### `factory/circle_created`

Emitted when a new circle is successfully deployed, initialized, and registered.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("factory", "circle_created")` | Stable filter keys |
| Data | `(circle_address: Address, creator: Address, circle_index: u32)` | Tuple of three fields |

**Fields:**
1. `circle_address` — Contract ID of the newly deployed circle
2. `creator` — Wallet that authorized `create_circle`
3. `circle_index` — Zero-based factory counter **before** this create; after the event `CircleCount = circle_index + 1`

**Introduced:** v1 (initial release)

**Indexing:** Projected to `circles` table; `circle_index` used for ordering

---

## Circle Events

### `circle/initialized`

Emitted at the end of `initialize` with the circle's configuration.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "initialized")` | Stable filter keys |
| Data | `(circle_address: Address, member_count: u32, round_amount: i128, members: Vec<Address>)` | Tuple of 3-4 fields |

**Fields:**
1. `circle_address` — This circle's address (matches emitting contract)
2. `member_count` — Number of configured members
3. `round_amount` — USDC stroops per member per round
4. `members` — **v2+** Full member list for indexer projection (optional in v1)

**Introduced:** v1 (member_count, round_amount); v2 (members)

**Indexing:** Creates `circle_members` rows; v2 enables projection without RPC calls

---

### `circle/joined`

Emitted when a member locks collateral to join the circle.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "joined")` | Stable filter keys |
| Data | `(circle_address: Address, member: Address, join_order: u32, collateral: i128)` | Tuple of four fields |

**Fields:**
1. `circle_address` — This circle's address
2. `member` — Member who joined
3. `join_order` — 1-based position in join queue (N triggers Active transition)
4. `collateral` — USDC stroops locked (equals `round_amount × COLLATERAL_MULTIPLIER`)

**Introduced:** v1

**Indexing:** Updates `circle_members.collateral`, triggers Active transition when `join_order == member_count`

---

### `circle/active`

Emitted when the last member joins and the circle transitions to Active.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "active")` | Stable filter keys |
| Data | `(circle_address: Address, deadline_ledger: u64)` | Tuple of two fields |

**Fields:**
1. `circle_address` — This circle's address
2. `deadline_ledger` — Ledger after which contributions are rejected for round 0

**Introduced:** v1

**Indexing:** Marks circle as Active; starts round 0 deadline countdown

---

### `circle/contributed`

Emitted when a member deposits their round contribution.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "contributed")` | Stable filter keys |
| Data | `(circle_address: Address, member: Address, round_index: u32, amount: i128)` | Tuple of four fields |

**Fields:**
1. `circle_address` — This circle's address
2. `member` — Contributor
3. `round_index` — Which round this contribution belongs to
4. `amount` — USDC stroops transferred (equals `round_amount`)

**Introduced:** v1

**Indexing:** Updates `contributions` table; triggers payout eligibility check

---

### `circle/payout`

Emitted when the pot is transferred to the round recipient.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "payout")` | Stable filter keys |
| Data | `(circle_address: Address, recipient: Address, amount: i128, round_index: u32)` | Tuple of four fields |

**Fields:**
1. `circle_address` — This circle's address
2. `recipient` — Address that received the pot
3. `amount` — Total USDC stroops paid (`round_amount × member_count`)
4. `round_index` — Which round was settled

**Introduced:** v1

**Indexing:** Updates `payouts` table; triggers reputation increment

---

### `circle/default`

Emitted when a member is penalized for missing the round deadline.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "default")` | Stable filter keys |
| Data | `(circle_address: Address, member: Address, penalty: i128, round_index: u32, new_collateral: i128)` | Tuple of five fields |

**Fields:**
1. `circle_address` — This circle's address
2. `member` — Member who was penalized
3. `penalty` — USDC stroops deducted (20% of current collateral)
4. `round_index` — Round in which default occurred
5. `new_collateral` — Member's collateral balance after penalty

**Introduced:** v1

**Indexing:** Updates `defaults` table; adjusts member collateral

---

### `circle/round_started`

Emitted after payout advances to the next round (except final round).

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "round_started")` | Stable filter keys |
| Data | `(circle_address: Address, round_index: u32, recipient: Address, deadline_ledger: u64)` | Tuple of four fields |

**Fields:**
1. `circle_address` — This circle's address
2. `round_index` — The new round that opened
3. `recipient` — Address scheduled to receive this round's pot
4. `deadline_ledger` — Ledger after which contributions are rejected

**Introduced:** v1

**Indexing:** Creates new round row; resets contribution tracking

---

### `circle/exceptional_settlement`

Emitted when `settle_round` resolves a round with partial contributions.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "exceptional_settlement")` | Stable filter keys |
| Data | `(circle_address: Address, recipient: Address, pot: i128, round_index: u32, defaulted_count: u32)` | Tuple of five fields |

**Fields:**
1. `circle_address` — This circle's address
2. `recipient` — Address that received the partial pot
3. `pot` — USDC stroops actually transferred (may be < full pot)
4. `round_index` — Round that was settled
5. `defaulted_count` — Members who did not contribute

**Introduced:** v1

**Indexing:** Marks round as exceptional; distinguishes from full-contribution payout

---

### `circle/completed`

Emitted after the final round payout.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "completed")` | Stable filter keys |
| Data | `(circle_address: Address, member_count: u32)` | Tuple of two fields |

**Fields:**
1. `circle_address` — This circle's address
2. `member_count` — Total rounds completed (equals configured members)

**Introduced:** v1

**Indexing:** Marks circle as Completed; enables `close`

---

### `circle/cancelled`

Emitted when a Pending circle is cancelled before filling.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "cancelled")` | Stable filter keys |
| Data | `(circle_address: Address, caller: Address, ledger: u32)` | Tuple of three fields |

**Fields:**
1. `circle_address` — This circle's address
2. `caller` — Member who triggered cancellation
3. `ledger` — Ledger sequence at cancellation

**Introduced:** v1

**Indexing:** Marks circle as Cancelled; enables `close`

---

### `circle/collateral_released`

Emitted during `close` for each member with positive collateral.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "collateral_released")` | Stable filter keys |
| Data | `(circle_address: Address, member: Address, collateral: i128)` | Tuple of three fields |

**Fields:**
1. `circle_address` — This circle's address
2. `member` — Recipient of released collateral
3. `collateral` — USDC stroops returned

**Introduced:** v1

**Indexing:** Ignored (aggregate tracked via `closed` event)

---

### `circle/closed`

Emitted once at the end of `close` after all collateral is released.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "closed")` | Stable filter keys |
| Data | `(circle_address: Address, closer: Address, total_released: i128, total_expected_collateral: i128, reason: Symbol)` | Tuple of five fields |

**Fields:**
1. `circle_address` — This circle's address
2. `closer` — Member or admin who triggered settlement
3. `total_released` — Sum of all released collateral
4. `total_expected_collateral` — What would have been released with zero penalties
5. `reason` — `"completed"` or `"cancelled"`

**Introduced:** v1

**Indexing:** Finalizes circle; `total_expected - total_released = total penalties forfeited`

---

### `circle/paused`

Emitted when the circle is paused by the admin.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "paused")` | Stable filter keys |
| Data | `(circle_address: Address, admin: Address, ledger: u32)` | Tuple of three fields |

**Fields:**
1. `circle_address` — This circle's address
2. `admin` — Address that triggered pause
3. `ledger` — Ledger sequence at pause

**Introduced:** v1

**Indexing:** Records pause state for audit trail

---

### `circle/resumed`

Emitted when a paused circle is resumed by the admin.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("circle", "resumed")` | Stable filter keys |
| Data | `(circle_address: Address, admin: Address, ledger: u32)` | Tuple of three fields |

**Fields:**
1. `circle_address` — This circle's address
2. `admin` — Address that triggered resume
3. `ledger` — Ledger sequence at resume

**Introduced:** v1

**Indexing:** Records resume state for audit trail

---

## Reputation Events

### `reputation/score_updated`

Emitted when a member's reputation score increases.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("reputation", "score_updated")` | Stable filter keys |
| Data | `(member: Address, new_total_score: u32)` | Tuple of two fields |

**Fields:**
1. `member` — Member whose score increased
2. `new_total_score` — Updated score after increment

**Introduced:** v1

**Indexing:** Updates `reputation` table

---

### `reputation/increment`

**Legacy event** — kept for historical replay. Current contracts emit `score_updated`.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("reputation", "increment", member: Address)` | Three topics |
| Data | `(score: u32)` | Bare u32 value |

**Introduced:** Legacy; deprecated in favor of `score_updated`

**Indexing:** Handled for replay compatibility

---

### `reputation/caller_added`

Emitted when a circle is authorized to award reputation points.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("reputation", "caller_added")` | Stable filter keys |
| Data | `(circle: Address)` | Bare address |

**Introduced:** v1

**Indexing:** Ignored (authorization read from `get_authorized_callers`)

---

### `reputation/caller_removed`

Emitted when a circle's authorization is revoked.

| Part | Shape | Description |
|------|-------|-------------|
| Topics | `("reputation", "caller_removed")` | Stable filter keys |
| Data | `(circle: Address)` | Bare address |

**Introduced:** v1

**Indexing:** Ignored (revocation read from `get_revoked_callers`)

---

## Event Ordering Guarantees

Within a single transaction:

1. All events are emitted in the order the contract executes operations
2. The indexer preserves this order when inserting to PostgreSQL
3. Events from different transactions are ordered by `(ledger, tx_index, event_index)`

For compound operations:

- **payout**: `payout` → `round_started` (if not final) or `completed` (if final)
- **settle_round**: `default` (per defaulted member) → `exceptional_settlement` → `payout` → `round_started`/`completed`
- **close**: `collateral_released` (per member) → `closed`
- **create_circle**: `circle/initialized` (from circle) → `factory/circle_created`

---

## Compatibility Rules

1. **Never remove** an existing data field
2. **Never reorder** existing data fields
3. **Never change** the type of an existing field
4. **Never change** topic names for existing events
5. **Appending** new trailing fields is backward compatible
6. **Breaking changes** require a new event name (e.g., `payout_v2`)

When adding a new field:
- Add it as the **last** field in the tuple
- Document it in this catalog with `since: <version>`
- Update `indexer/src/eventSchemas.ts` with the new version
- Add a decoder test for the new field

---

## Failed-Event Quarantine

Malformed or undecodable events do not halt ingestion. Each event is processed inside its own savepoint; when decoding or projection fails, the savepoint is rolled back, the failure is recorded, and the checkpoint advances so later events keep flowing. The failure is never silent: it is persisted as a bounded **failed-event record** and surfaced in checkpoint/replay reporting.

### Canonical identity

Every failed-event record is keyed by the stable event identity, which is also the replay key:

| Field | Description |
|-------|-------------|
| `ledger` | Ledger sequence of the emitting transaction |
| `tx_index` | Transaction index within the ledger |
| `event_index` | Event index within the transaction |
| `event_name` | Canonical `family/name` from the topic pair (e.g. `circle/payout`), or `unknown` if topics are unreadable |
| `contract_id` | Emitting contract address |

`(ledger, tx_index, event_index)` is unique. A duplicate delivery of the same failure (e.g. a re-scan of the same ledger range) updates the existing record rather than inserting a second one, so retries and re-scans are idempotent.

### Record contents

| Field | Description |
|-------|-------------|
| `id` | Canonical identity above |
| `decoder_category` | Failure category (see below) |
| `ledger` | Ledger sequence (also stored for range queries) |
| `replay_status` | `pending` \| `replayed` \| `resolved` \| `abandoned` |
| `attempts` | Number of replay attempts made |
| `first_seen_at` / `last_attempt_at` | Timestamps for retention and triage |
| `payload` | Bounded, redacted minimal payload (see below) |
| `error_summary` | Short, bounded decoder error message (no stack traces, no raw bytes) |

### Failure categories

| Category | Meaning |
|----------|---------|
| `unknown_event` | Topic pair is not present in `eventSchemas.ts` |
| `schema_mismatch` | Known event, but data tuple arity/types do not match the registered schema |
| `decode_error` | ScVal could not be decoded into the expected shape |
| `projection_error` | Event decoded, but the PostgreSQL projection failed (constraint, missing parent row, etc.) |
| `internal_error` | Unexpected indexer error; treat as a bug |

### Bounded payload and redaction

Only the minimum payload needed for deterministic reprocessing is stored:

- **Size limit:** the serialized payload is capped (default **4 KiB**). Oversized payloads are truncated and the record is marked `payload_truncated = true`; the canonical identity and `decoder_category` are always retained so the event can still be located and re-fetched from the chain.
- **Redaction:** fields whose names match secret patterns (`secret`, `private`, `key`, `signature`, `auth`, `token`, `password`) are replaced with `"[redacted]"` before persistence. Raw transaction envelopes, signatures, and full XDR blobs are never stored.
- **Retention:** failed-event records are retained for a bounded window (default **30 days** for `resolved`/`abandoned`, **90 days** for `pending`). A cleanup job deletes expired records; the checkpoint counters retain the aggregate failure count so history is not lost.

### Operator query / command

Failed events are located by identity or category without scanning logs:

```bash
# List pending failures in a ledger range
indexer failures list --status pending --from-ledger 1000 --to-ledger 2000

# Inspect a single failure by canonical identity
indexer failures show --ledger 1234 --tx-index 2 --event-index 0

# Filter by decoder category
indexer failures list --category schema_mismatch
```

The same data is exposed via the `failed_events` table for SQL queries, and checkpoint reporting includes `failed_count` and `pending_replay_count` per checkpoint.

### Replay procedure

1. Identify the failure with `indexer failures list` / `show` and note its canonical identity and `decoder_category`.
2. Fix the decoder or projection (e.g. update `eventSchemas.ts` or the projector).
3. Replay the affected event(s):

```bash
# Replay a single failed event by identity
indexer replay --ledger 1234 --tx-index 2 --event-index 0

# Replay all pending failures in a range
indexer replay --status pending --from-ledger 1000 --to-ledger 2000
```

4. Replay re-fetches the event from the chain by identity, re-runs decode + projection inside a savepoint, and updates `replay_status`:
   - `resolved` — decode and projection succeeded; the projection is applied **once**.
   - `pending` — still failing; `attempts` is incremented and `last_attempt_at` updated.
   - `abandoned` — operator explicitly gave up (requires `--abandon`).

### Safety guarantees

- **No double projection:** replay is idempotent on canonical identity. If the event was already projected (e.g. a duplicate failure delivery or a partially applied retry), the projection is skipped and the record is marked `resolved` without re-applying state changes.
- **Visible outcome:** every replay attempt updates `replay_status`, `attempts`, and the checkpoint's replay counters, so retry outcomes are observable in checkpoint/replay reporting.
- **No invisible advancement:** a failure always produces a record; the checkpoint never advances past a failure without one.

---

## Fixture Tests

See `indexer/src/fixtures/event-fixtures.ts` for encoded event fixtures that verify decoder correctness. Each event in this catalog has a corresponding fixture test. Quarantine behavior is covered by tests for retry after decoder repair, duplicate failure delivery, and retention/cleanup.
=======
# CircleUp — Contract Event Payloads

This document is the single source of truth for every event emitted by the
CircleUp smart contracts. The indexer, SDK, and frontend all rely on these
shapes; any on-chain change to a topic or data tuple **must** be reflected here
and in the corresponding `parseXxxEvent` parser in `indexer/src/indexer.ts`.

---

## Encoding rules

Events are Soroban `env.events().publish(topics, data)` calls. The Stellar SDK
deserialises them with `scValToNative`. The shapes described below use the
native-decoded types after that call:

| Soroban type | Native-decoded type |
|---|---|
| `Symbol` | `string` |
| `Address` | `string` (strkey, C- or G-prefix) |
| `u32` | `number` |
| `i128` | `bigint` |
| `bool` | `boolean` |
| tuple `(A, B, C)` | `[A, B, C]` (`Array`) |

**Filter key:** Every event has exactly two symbol topics:
`topic[0]` = contract family (`"factory"`, `"circle"`, `"reputation"`),
`topic[1]` = event name. The indexer uses both to route events.

---

## Factory events

Contract: `CIRCLE_FACTORY_ADDRESS` (env var)

### `factory` / `circle_created`

Emitted at the end of a successful `create_circle` call, after the new circle
has been deployed, initialised, and registered in the factory registry.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"factory"` |
| 1 | `Symbol` | `"circle_created"` |

**Data** — tuple `(Address, Address, u32)`

| Index | Field | Type | Description |
|-------|-------|------|-------------|
| 0 | `circle_address` | `string` (C-prefix) | Contract ID of the newly deployed circle |
| 1 | `creator` | `string` (G-prefix) | Wallet that authorised `create_circle` |
| 2 | `circle_index` | `number` | Zero-based factory counter **before** this create. After the event the stored `CircleCount` is `circle_index + 1`. |

**Invariants**
- `circle_index` equals `CircleCount` read immediately before the deploy; it is
  also mixed into the deploy salt together with `creator`, ledger sequence, and
  ledger timestamp to guarantee address uniqueness.
- A failed `create_circle` (validation error, deploy failure, init failure) never
  emits this event and never increments `circle_index`.
- After this event the factory registry (`Circles` + `CircleCount`) has already
  been updated atomically; the indexer can read both in the same ledger.

**Indexer handler:** `handleFactoryCircleCreated` in `indexer/src/indexer.ts`  
**Parser:** `parseCircleCreatedEvent` (exported for unit testing)

---

## Circle events

Contract: per-circle address (discovered from `factory/circle_created`)

All circle events share `topic[0] = "circle"`.

### `circle` / `initialized`

Emitted once at the end of `initialize`, confirming the circle is set up and
ready to accept members.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"circle"` |
| 1 | `Symbol` | `"initialized"` |

**Data** — tuple `(Address, u32, i128)`

| Index | Field | Type | Description |
|-------|-------|------|-------------|
| 0 | `circle_address` | `string` | This circle's own contract address |
| 1 | `member_count` | `number` | Number of configured members (= total rounds) |
| 2 | `round_amount` | `bigint` | USDC contribution per member per round (stroops) |

**Indexer note:** The indexer uses this event to backfill `member_count`,
`total_rounds`, and `round_amount` on the `circles` row that was created by
the `factory/circle_created` handler.  The factory event does not carry those
fields, so they are written as `0` placeholders at creation time and updated
here.  Because `circle/initialized` fires inside the **same transaction** as
`factory/circle_created` (the circle's `initialize` is called synchronously by
the factory's `create_circle`), both events are processed in the same indexer
ledger batch, guaranteeing the row is complete by the time the batch commits.

**Parser:** `parseInitializedEvent` (exported for unit testing)

---

### `circle` / `joined`

Emitted when a member successfully locks collateral and joins the circle.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"circle"` |
| 1 | `Symbol` | `"joined"` |

**Data** — tuple `(Address, Address, u32, i128)`

| Index | Field | Type | Description |
|-------|-------|------|-------------|
| 0 | `circle_address` | `string` | This circle's contract address |
| 1 | `member` | `string` | Member who joined |
| 2 | `order` | `number` | 1-based join-queue position (1 = first, N = last / triggers Active) |
| 3 | `collateral` | `bigint` | Collateral locked by this member (stroops) |

**Invariants**
- `order` is in `[1, member_count]`.
- When `order == member_count` the circle has transitioned to Active and the
  `circle/active` event follows in the same transaction.

**Indexer handler:** `handleCircleJoined` — updates `circle_members.joined_at`

---

### `circle` / `active`

Emitted immediately after the last member joins, signalling the circle has
transitioned from Pending to Active and the round-0 deadline clock has started.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"circle"` |
| 1 | `Symbol` | `"active"` |

**Data** — `Address` (circle address)

| Field | Type | Description |
|-------|------|-------------|
| `circle_address` | `string` | This circle's contract address |

**Indexer handler:** `handleCircleActive` — sets `circles.status = 'Active'`

---

### `circle` / `contributed`

Emitted when a member submits a contribution for the current round.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"circle"` |
| 1 | `Symbol` | `"contributed"` |

**Data** — tuple `(Address, Address, u32, i128)`

| Index | Field | Type | Description |
|-------|-------|------|-------------|
| 0 | `circle_address` | `string` | Circle contract address |
| 1 | `member` | `string` | Member who contributed |
| 2 | `round_index` | `number` | Zero-based round index this contribution applies to |
| 3 | `amount` | `bigint` | Amount contributed in stroops (equal to `round_amount`) |

**Indexer handler:** `handleCircleContributed` — inserts `contributions` row

---

### `circle` / `payout`

Emitted after the round's designated recipient receives the pooled pot.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"circle"` |
| 1 | `Symbol` | `"payout"` |

**Data** — tuple `(Address, Address, i128, u32)`

| Index | Field | Type | Description |
|-------|-------|------|-------------|
| 0 | `circle_address` | `string` | Circle contract address |
| 1 | `recipient` | `string` | Member who received the payout |
| 2 | `amount` | `bigint` | Total pot paid out in stroops (`round_amount × member_count`) |
| 3 | `round_index` | `number` | Zero-based round index that was paid out |

**Invariants**
- `amount` equals `round_amount × member_count` (overflow-safe: the factory and
  circle both pre-check this at init/create time).
- After this event `current_round` advances to `round_index + 1`; if all rounds
  are complete the circle transitions to Completed.

**Indexer handler:** `handleCirclePayout` — inserts `payouts` row, advances
`circles.current_round`

---

### `circle` / `default`

Emitted when a member is marked as having missed the contribution deadline for
the current round. A penalty is deducted from their collateral.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"circle"` |
| 1 | `Symbol` | `"default"` |

**Data** — tuple `(Address, Address, i128, u32, i128)`

| Index | Field | Type | Description |
|-------|-------|------|-------------|
| 0 | `circle_address` | `string` | Circle contract address |
| 1 | `member` | `string` | Member who defaulted |
| 2 | `penalty` | `bigint` | Amount deducted from collateral in stroops (`round_amount × PENALTY_BPS / BPS_DENOM`) |
| 3 | `round_index` | `number` | Zero-based round index the default applies to |
| 4 | `new_collateral` | `bigint` | Member's remaining collateral after deduction in stroops |

**Invariants**
- `penalty = round_amount × 2000 / 10000` (20 % of round amount).
- `new_collateral = old_collateral - penalty` (clamped to 0 if exhausted).
- A member can be marked default at most once per round.

**Indexer handler:** `handleCircleDefault` — inserts `defaults` row, increments
`circle_members.defaults`

---

### `circle` / `completed`

Emitted when the last round's payout confirms that all rounds have been paid out
and the circle's ROSCA cycle is complete.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"circle"` |
| 1 | `Symbol` | `"completed"` |

**Data** — `Address` (circle address)

| Field | Type | Description |
|-------|------|-------------|
| `circle_address` | `string` | This circle's contract address |

**Indexer handler:** `handleCircleCompleted` — sets `circles.status = 'Completed'`

---

### `circle` / `cancelled`

Emitted when a Pending circle is cancelled before all members have joined.
Collateral locked by early joiners is released via a subsequent `close` call.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"circle"` |
| 1 | `Symbol` | `"cancelled"` |

**Data** — tuple `(Address, Address, u64)`

| Index | Field | Type | Description |
|-------|-------|------|-------------|
| 0 | `circle_address` | `string` | Circle contract address |
| 1 | `caller` | `string` | Address that triggered cancellation |
| 2 | `ledger` | `number` | Ledger sequence at cancellation |

**Indexer handler:** `handleCircleCancelled` — sets `circles.status = 'Cancelled'`

---

### `circle` / `closed`

Emitted when all remaining collateral (and any unreleased funds) have been
returned to members after a Completed or Cancelled circle is closed.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"circle"` |
| 1 | `Symbol` | `"closed"` |

**Data** — tuple `(Address, Address, i128, i128, string)`

| Index | Field | Type | Description |
|-------|-------|------|-------------|
| 0 | `circle_address` | `string` | Circle contract address |
| 1 | `closer` | `string` | Address that triggered `close` |
| 2 | `total_released` | `bigint` | Total USDC returned to members in stroops |
| 3 | `total_expected_collateral` | `bigint` | Original collateral sum (before any penalties) in stroops |
| 4 | `reason` | `string` | Human-readable close reason (`"completed"` or `"cancelled"`) |

**Invariants**
- `total_released ≤ total_expected_collateral` (penalties reduce the actual
  amount released when members defaulted).

**Indexer handler:** `handleCircleClosed` — sets `circles.status = 'Closed'`,
writes `total_released` and `close_reason`

---

### `circle` / `paused`

Emitted when the circle admin pauses the circle. All fund-moving operations
(`join`, `contribute`, `payout`, `mark_default`, `close`) are blocked until
a matching `resumed` event.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"circle"` |
| 1 | `Symbol` | `"paused"` |

**Data** — tuple `(Address, Address, u64)`

| Index | Field | Type | Description |
|-------|-------|------|-------------|
| 0 | `circle_address` | `string` | Circle contract address |
| 1 | `admin` | `string` | Admin that issued the pause |
| 2 | `ledger` | `number` | Ledger sequence at which the pause took effect |

**Indexer handler:** `handleCirclePaused` — sets `circles.paused = TRUE`

---

### `circle` / `resumed`

Emitted when the circle admin resumes a paused circle. Fund-moving operations
are re-enabled immediately.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"circle"` |
| 1 | `Symbol` | `"resumed"` |

**Data** — tuple `(Address, Address, u64)`

| Index | Field | Type | Description |
|-------|-------|------|-------------|
| 0 | `circle_address` | `string` | Circle contract address |
| 1 | `admin` | `string` | Admin that issued the resume |
| 2 | `ledger` | `number` | Ledger sequence at which the resume took effect |

**Indexer handler:** `handleCircleResumed` — sets `circles.paused = FALSE`

---

## Reputation events

Contract: `REPUTATION_ADDRESS` (env var)

All reputation events share `topic[0] = "reputation"`.

### `reputation` / `increment`

Emitted when a circle reports a completed round for a member, incrementing
their reputation score.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"reputation"` |
| 1 | `Symbol` | `"increment"` |

**Data** — `u32` (new total score)

| Field | Type | Description |
|-------|------|-------------|
| `score` | `number` | Member's new cumulative reputation score |

**Member address:** encoded as `topic[2]` (a third topic `Address`).

**Invariants**
- Only callers registered via `add_authorized_caller` (factory-deployed circles)
  can emit this event.
- Score is monotonically non-decreasing — a member's reputation can only grow.

**Indexer handler:** `handleReputationIncrement` — upserts `reputation` row

---

### `reputation` / `score_updated`

Emitted on every successful `increment` call in addition to the `increment`
event above. Carries both the member address and the full new score for
consumers that only subscribe to score change events.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"reputation"` |
| 1 | `Symbol` | `"score_updated"` |

**Data** — tuple `(Address, u32)`

| Index | Field | Type | Description |
|-------|-------|------|-------------|
| 0 | `member` | `string` | Member address |
| 1 | `new_total_score` | `number` | Member's new cumulative score |

**Indexer note:** The indexer does not currently process this event (the
`increment` event carries sufficient information). It is present for external
consumers that need a self-contained score-change notification.

---

### `reputation` / `caller_added`

Emitted when the factory registers a new circle as an authorized reputation
caller.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"reputation"` |
| 1 | `Symbol` | `"caller_added"` |

**Data** — `Address`

| Field | Type | Description |
|-------|------|-------------|
| `circle` | `string` | Circle contract address that was granted call rights |

---

### `reputation` / `caller_removed`

Emitted when the factory de-registers a circle from the authorized caller list.

**Topics**

| Index | Type | Value |
|-------|------|-------|
| 0 | `Symbol` | `"reputation"` |
| 1 | `Symbol` | `"caller_removed"` |

**Data** — `Address`

| Field | Type | Description |
|-------|------|-------------|
| `circle` | `string` | Circle contract address that had its call rights revoked |

---

## Event ordering guarantees

1. Within a single transaction events are emitted in source-code order; the
   indexer processes them in `event.id` ascending order to preserve this.
2. `factory/circle_created` is always the last event in a successful
   `create_circle` transaction — the circle's own `circle/initialized` event
   fires before it (inside the `invoke_contract` call at step 5).
3. `circle/active` fires in the same transaction as the last member's
   `circle/joined` event. The indexer relies on this to advance status in one
   ledger batch.
4. `circle/completed` fires in the same transaction as the final round's
   `circle/payout` event.

## Stability contract

Topics (topic[0] and topic[1]) and the **order and types** of data tuple fields
are considered stable. Adding a new trailing field to a data tuple is a
backwards-compatible change; reordering or removing fields is a breaking change
that requires a new event name.

Any breaking change must:
1. Update this document.
2. Update the corresponding `parseXxxEvent` / `handleXxxEvent` pair in
   `indexer/src/indexer.ts`.
3. Add or update tests in `indexer/src/indexer.test.ts` covering the new shape.
4. Bump the relevant contract version comment in the Rust source.
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

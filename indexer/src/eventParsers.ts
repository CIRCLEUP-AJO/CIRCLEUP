// --- eventParsers.ts ----------------------------------------------------------
//
// Pure, I/O-free functions that parse the data payloads of Soroban contract
// events into typed objects.  Extracted from indexer.ts to reduce that file's
// LOC and make the parsers independently testable.
//
// All three functions throw Error with a descriptive message when the payload
// is malformed — the caller (indexer.ts event handlers) catches and quarantines
// the event.  They have no dependencies on the indexer's database, RPC, or
// logger modules.
//
// --- Event catalog alignment (issue 82) --------------------------------------
//
// The documented contract event catalog (docs/EVENTS.md, contracts/circle and
// contracts/circle_factory) is the source of truth for the shapes parsed here.
// The parsers below are intentionally tolerant of *historical* shapes (e.g.
// `circle/initialized` emitted without the trailing `members` array, or
// integer fields arriving as plain `number` instead of `bigint`), but they are
// strict about *malformed* payloads: a bad payload always throws rather than
// producing an object with default/zeroed fields.
//
// Unknown event variants are never routed through these parsers.  The
// indexer's event dispatcher must classify an unrecognised topic as an
// explicit `unknown` result (see `classifyEventTopic` below) so that a newly
// added contract event variant is preserved and surfaced rather than silently
// dropped or coerced into a known event.
//
// Versioning rule: the event *topic* strings and the positional data tuple
// layout are the versioned boundary.  Adding a new variant is a non-breaking
// change (it decodes as `unknown` on older SDKs); changing the arity or field
// order of an existing variant is a breaking change and requires a new topic
// suffix (e.g. `circle/joined_v2`).

/** Version of the event decoding boundary implemented by this module. */
export const EVENT_DECODER_VERSION = 1 as const;

/**
 * Canonical list of event topics this decoder understands.  Any topic not in
 * this list must be surfaced as an `unknown` event, never dropped.
 */
export const KNOWN_EVENT_TOPICS = [
  "circle/initialized",
  "circle/joined",
  "circle/active",
  "circle/contributed",
  "circle/payout",
  "circle/completed",
  "circle/cancelled",
  "factory/circle_created",
] as const;

export type KnownEventTopic = (typeof KNOWN_EVENT_TOPICS)[number];

export type EventTopicClassification =
  | { kind: "known"; topic: KnownEventTopic }
  | { kind: "unknown"; topic: string };

/**
 * Classify a raw event topic string against the documented catalog.
 *
 * Unknown topics are returned as `{ kind: "unknown", topic }` so callers can
 * persist/forward them without guessing at a payload shape.  This is the
 * guard that prevents a new contract event variant from being silently
 * dropped or mistaken for a known event.
 */
export function classifyEventTopic(topic: unknown): EventTopicClassification {
  if (typeof topic !== "string" || topic.length === 0) {
    throw new Error(
      `event topic must be a non-empty string, got ${JSON.stringify(topic)}`,
    );
  }
  if ((KNOWN_EVENT_TOPICS as readonly string[]).includes(topic)) {
    return { kind: "known", topic: topic as KnownEventTopic };
  }
  return { kind: "unknown", topic };
}

export function parseInitializedEvent(value: unknown): {
  circleAddress: string;
  memberCount: number;
  roundAmount: bigint;
  members: string[] | null;
} {
  if (!Array.isArray(value) || value.length < 3) {
    throw new Error(
      `circle/initialized: expected data tuple [circle_address, member_count, round_amount] ` +
        `but received ${JSON.stringify(value)}`,
    );
  }
  const [circleAddress, memberCount, roundAmount] = value as [
    string,
    number,
    bigint | number,
  ];

  if (typeof circleAddress !== "string" || circleAddress.length === 0) {
    throw new Error(
      `circle/initialized: circle_address must be a non-empty string, got ${JSON.stringify(circleAddress)}`,
    );
  }
  if (
    typeof memberCount !== "number" ||
    !Number.isInteger(memberCount) ||
    memberCount < 2 ||
    memberCount > 256
  ) {
    throw new Error(
      `circle/initialized: member_count must be an integer in [2, 256], got ${JSON.stringify(memberCount)}`,
    );
  }

  let roundAmountBig: bigint;
  if (typeof roundAmount === "bigint") {
    roundAmountBig = roundAmount;
  } else if (typeof roundAmount === "number" && Number.isInteger(roundAmount) && roundAmount > 0) {
    roundAmountBig = BigInt(roundAmount);
  } else {
    throw new Error(
      `circle/initialized: round_amount must be a positive bigint or integer, got ${JSON.stringify(roundAmount)}`,
    );
  }
  if (roundAmountBig <= 0n) {
    throw new Error(
      `circle/initialized: round_amount must be a positive bigint, round_amount must be > 0, got ${roundAmountBig}`,
    );
  }

  // Historical shape: the original `circle/initialized` payload was a 3-tuple
  // without `members`.  A 4th element, when present, must be a valid address
  // array matching `member_count`; anything else is malformed.
  let members: string[] | null = null;
  if (value.length > 3) {
    const rawMembers = value[3];
    if (
      !Array.isArray(rawMembers) ||
      !rawMembers.every((m) => typeof m === "string" && m.length > 0)
    ) {
      throw new Error(
        `circle/initialized: members must be an array of addresses, got ${JSON.stringify(rawMembers)}`,
      );
    }
    if (rawMembers.length !== memberCount) {
      throw new Error(
        `circle/initialized: members length ${rawMembers.length} does not match member_count ${memberCount}`,
      );
    }
    if (new Set(rawMembers).size !== rawMembers.length) {
      throw new Error("circle/initialized: members must not contain duplicates");
    }
    members = rawMembers as string[];
  }

  return { circleAddress, memberCount, roundAmount: roundAmountBig, members };
}

/**
 * Parse the data payload of a `circle/joined` event.
 *
 * Contract data tuple (contracts/circle/src/lib.rs â€” `join` entry-point):
 *   (circle_address: Address, member: Address, join_order: u32, collateral: i128)
 *
 * Invariants:
 *   - `join_order` is in `[1, member_count]` (1-based join-queue position).
 *   - When `join_order == member_count` the circle transitions to Active and
 *     a `circle/active` event follows in the same transaction.
 *   - `collateral` equals `round_amount Ã— COLLATERAL_MULTIPLIER` (always â‰¥ 0).
 *
 * @throws `Error` with a descriptive message when the payload is malformed or
 *   any field has an unexpected type/value.
 */
export function parseJoinedEvent(value: unknown): {
  circleAddress: string;
  member: string;
  joinOrder: number;
  collateral: bigint;
} {
  if (!Array.isArray(value) || value.length < 4) {
    throw new Error(
      `circle/joined: expected data tuple [circle_address, member, join_order, collateral] ` +
        `but received ${JSON.stringify(value)}`,
    );
  }
  const [circleAddress, member, joinOrder, collateral] = value as [
    string,
    string,
    number,
    bigint | number,
  ];

  if (typeof circleAddress !== "string" || circleAddress.length === 0) {
    throw new Error(
      `circle/joined: circle_address must be a non-empty string, got ${JSON.stringify(circleAddress)}`,
    );
  }
  if (typeof member !== "string" || member.length === 0) {
    throw new Error(
      `circle/joined: member must be a non-empty string, got ${JSON.stringify(member)}`,
    );
  }
  if (typeof joinOrder !== "number" || !Number.isInteger(joinOrder) || joinOrder < 1) {
    throw new Error(
      `circle/joined: join_order must be a positive integer (â‰¥ 1), got ${JSON.stringify(joinOrder)}`,
    );
  }
  // collateral is i128 â†’ bigint after scValToNative; accept plain numbers too
  // (narrower integer types on older SDK versions).
  let collateralBig: bigint;
  if (typeof collateral === "bigint") {
    if (collateral < 0n) {
      throw new Error(
        `circle/joined: collateral must be a non-negative bigint or integer, got ${JSON.stringify(collateral.toString())}`,
      );
    }
    collateralBig = collateral;
  } else if (typeof collateral === "number" && Number.isInteger(collateral) && collateral >= 0) {
    collateralBig = BigInt(collateral);
  } else {
    throw new Error(
      `circle/joined: collateral must be a non-negative bigint or integer, got ${JSON.stringify(collateral)}`,
    );
  }

  return { circleAddress, member, joinOrder, collateral: collateralBig };
}

/**
 * Parse the data payload of a `factory/circle_created` event.
 *
 * Contract data tuple (contracts/circle_factory/src/lib.rs):
 *   (circle_address: Address, creator: Address, circle_index: u32)
 */
export function parseCircleCreatedEvent(value: unknown): {
  circleAddress: string;
  creator: string;
  circleIndex: number;
} {
  if (!Array.isArray(value) || value.length < 3) {
    throw new Error(
      `factory/circle_created: expected data tuple [address, creator, circle_index] ` +
        `but received ${JSON.stringify(value)}`,
    );
  }
  const [circleAddress, creator, circleIndex] = value as [string, string, number];
  if (typeof circleAddress !== "string" || circleAddress.length === 0) {
    throw new Error(
      `factory/circle_created: circle_address must be a non-empty string, got ${JSON.stringify(circleAddress)}`,
    );
  }
  if (typeof creator !== "string" || creator.length === 0) {
    throw new Error(
      `factory/circle_created: creator must be a non-empty string, got ${JSON.stringify(creator)}`,
    );
  }
  if (typeof circleIndex !== "number" || !Number.isInteger(circleIndex) || circleIndex < 0) {
    throw new Error(
      `factory/circle_created: circle_index must be a non-negative integer, got ${JSON.stringify(circleIndex)}`,
    );
  }
  return { circleAddress, creator, circleIndex };
}

/**
 * Decode a raw event into a discriminated union result.
 *
 * - `{ kind: "known", topic, payload }` — a documented event decoded by the
 *   matching parser above.
 * - `{ kind: "unknown", topic, rawData }` — a topic outside the documented
 *   catalog; the raw payload is preserved verbatim so integrators can inspect
 *   or forward it.
 *
 * Malformed payloads for a *known* topic throw (via the underlying parser) so
 * they can never be mistaken for a valid event with default values.
 */
export type DecodedEvent =
  | {
      kind: "known";
      topic: KnownEventTopic;
      payload: unknown;
    }
  | {
      kind: "unknown";
      topic: string;
      rawData: unknown;
    };

export function decodeEvent(topic: unknown, data: unknown): DecodedEvent {
  const classification = classifyEventTopic(topic);
  if (classification.kind === "unknown") {
    return { kind: "unknown", topic: classification.topic, rawData: data };
  }

  switch (classification.topic) {
    case "circle/initialized":
      return { kind: "known", topic: classification.topic, payload: parseInitializedEvent(data) };
    case "circle/joined":
      return { kind: "known", topic: classification.topic, payload: parseJoinedEvent(data) };
    case "factory/circle_created":
      return { kind: "known", topic: classification.topic, payload: parseCircleCreatedEvent(data) };
    default:
      // Known topic without a dedicated parser yet: preserve the raw payload
      // rather than inventing a shape.
      return { kind: "known", topic: classification.topic, payload: data };
  }
}

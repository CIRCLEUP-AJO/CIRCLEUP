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

/**
 * Stable decoder failure categories.  These are persisted with quarantined
 * failed-event records so operators can group, query, and triage malformed
 * payloads without scanning unrestricted logs.  Values are part of the
 * on-disk diagnostic contract — do not rename without a migration.
 */
export const DecoderFailureCategory = {
  /** Payload was not a tuple/array of the expected arity. */
  INVALID_SHAPE: "invalid_shape",
  /** A field had an unexpected type or an out-of-range value. */
  INVALID_FIELD: "invalid_field",
  /** Cross-field invariant violated (e.g. members length vs member_count). */
  INVARIANT_VIOLATION: "invariant_violation",
} as const;

export type DecoderFailureCategory =
  (typeof DecoderFailureCategory)[keyof typeof DecoderFailureCategory];

/**
 * Error thrown by the event parsers.  Carries a stable `category` so the
 * caller can quarantine the event with a machine-readable classification
 * while preserving the human-readable message for operator inspection.
 */
export class EventParseError extends Error {
  readonly category: DecoderFailureCategory;

  constructor(category: DecoderFailureCategory, message: string) {
    super(message);
    this.name = "EventParseError";
    this.category = category;
  }
}

export function parseInitializedEvent(value: unknown): {
  circleAddress: string;
  memberCount: number;
  roundAmount: bigint;
  members: string[] | null;
} {
  if (!Array.isArray(value) || value.length < 3) {
    throw new EventParseError(
      DecoderFailureCategory.INVALID_SHAPE,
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
    throw new EventParseError(
      DecoderFailureCategory.INVALID_FIELD,
      `circle/initialized: circle_address must be a non-empty string, got ${JSON.stringify(circleAddress)}`,
    );
  }
  if (
    typeof memberCount !== "number" ||
    !Number.isInteger(memberCount) ||
    memberCount < 2 ||
    memberCount > 256
  ) {
    throw new EventParseError(
      DecoderFailureCategory.INVALID_FIELD,
      `circle/initialized: member_count must be an integer in [2, 256], got ${JSON.stringify(memberCount)}`,
    );
  }

  let roundAmountBig: bigint;
  if (typeof roundAmount === "bigint") {
    roundAmountBig = roundAmount;
  } else if (typeof roundAmount === "number" && Number.isInteger(roundAmount) && roundAmount > 0) {
    roundAmountBig = BigInt(roundAmount);
  } else {
    throw new EventParseError(
      DecoderFailureCategory.INVALID_FIELD,
      `circle/initialized: round_amount must be a positive bigint or integer, got ${JSON.stringify(roundAmount)}`,
    );
  }
  if (roundAmountBig <= 0n) {
    throw new EventParseError(
      DecoderFailureCategory.INVALID_FIELD,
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
      throw new EventParseError(
        DecoderFailureCategory.INVALID_FIELD,
        `circle/initialized: members must be an array of addresses, got ${JSON.stringify(rawMembers)}`,
      );
    }
    if (rawMembers.length !== memberCount) {
      throw new EventParseError(
        DecoderFailureCategory.INVARIANT_VIOLATION,
        `circle/initialized: members length ${rawMembers.length} does not match member_count ${memberCount}`,
      );
    }
    if (new Set(rawMembers).size !== rawMembers.length) {
      throw new EventParseError(
        DecoderFailureCategory.INVARIANT_VIOLATION,
        "circle/initialized: members must not contain duplicates",
      );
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
    throw new EventParseError(
      DecoderFailureCategory.INVALID_SHAPE,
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
    throw new EventParseError(
      DecoderFailureCategory.INVALID_FIELD,
      `circle/joined: circle_address must be a non-empty string, got ${JSON.stringify(circleAddress)}`,
    );
  }
  if (typeof member !== "string" || member.length === 0) {
    throw new EventParseError(
      DecoderFailureCategory.INVALID_FIELD,
      `circle/joined: member must be a non-empty string, got ${JSON.stringify(member)}`,
    );
  }
  if (typeof joinOrder !== "number" || !Number.isInteger(joinOrder) || joinOrder < 1) {
    throw new EventParseError(
      DecoderFailureCategory.INVALID_FIELD,
      `circle/joined: join_order must be a positive integer (â‰¥ 1), got ${JSON.stringify(joinOrder)}`,
    );
  }
  // collateral is i128 â†’ bigint after scValToNative; accept plain numbers too
  // (narrower integer types on older SDK versions).
  let collateralBig: bigint;
  if (typeof collateral === "bigint") {
    if (collateral < 0n) {
      throw new EventParseError(
        DecoderFailureCategory.INVALID_FIELD,
        `circle/joined: collateral must be a non-negative bigint or integer, got ${JSON.stringify(collateral.toString())}`,
      );
    }
    collateralBig = collateral;
  } else if (typeof collateral === "number" && Number.isInteger(collateral) && collateral >= 0) {
    collateralBig = BigInt(collateral);
  } else {
    throw new EventParseError(
      DecoderFailureCategory.INVALID_FIELD,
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
    throw new EventParseError(
      DecoderFailureCategory.INVALID_SHAPE,
      `factory/circle_created: expected data tuple [address, creator, circle_index] ` +
        `but received ${JSON.stringify(value)}`,
    );
  }
  const [circleAddress, creator, circleIndex] = value as [string, string, number];
  if (typeof circleAddress !== "string" || circleAddress.length === 0) {
    throw new EventParseError(
      DecoderFailureCategory.INVALID_FIELD,
      `factory/circle_created: circle_address must be a non-empty string, got ${JSON.stringify(circleAddress)}`,
    );
  }
  if (typeof creator !== "string" || creator.length === 0) {
    throw new EventParseError(
      DecoderFailureCategory.INVALID_FIELD,
      `factory/circle_created: creator must be a non-empty string, got ${JSON.stringify(creator)}`,
    );
  }
  if (typeof circleIndex !== "number" || !Number.isInteger(circleIndex) || circleIndex < 0) {
    throw new EventParseError(
      DecoderFailureCategory.INVALID_FIELD,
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

/**
 * Log redaction helpers for the CircleUp indexer.
 *
 * # Principles
 *
 * - Full Stellar addresses (56-character G-/C- strkeys) are sensitive because
 *   they uniquely identify participants in savings circles and link financial
 *   activity to individuals.
 * - Transaction hashes (64 hex chars) allow full on-chain lookup of amounts
 *   and counterparties; they must not appear in plain log lines shipped to
 *   aggregators.
 * - Financial amounts (stroops bigints) are included only in aggregated or
 *   anonymised form (e.g. event counts), not paired with an individual address.
 *
 * # What appears in logs after redaction
 *
 * - Shortened address tokens: first 4 + last 4 characters, e.g.
 *   "GAZI…WN" — enough for correlation within a single debug session,
 *   not enough to reconstruct the full key.
 * - Tx correlation tokens: first 8 hex characters of the hash, prefixed with
 *   "tx:", e.g. "tx:3a4f8b2c" — allows log-line correlation without
 *   exposing the full hash.
 * - Event type tags (e.g. "circle/contributed"), ledger numbers, and round
 *   indices — none of these carry personal data.
 *
 * # What never appears in logs
 *
 * - Full addresses
 * - Full transaction hashes
 * - Signed or unsigned XDR
 * - Financial amounts paired with an individual address
 * - Raw error messages that may echo contract panic output (which can include
 *   argument values)
 *
 * Exported for unit tests and for use in the indexer and API modules.
 */

// ─── Address redaction ────────────────────────────────────────────────────────

/**
 * Returns true when `value` looks like a Stellar address (G- or C- strkey,
 * 56 characters).
 *
 * Consistent with the equivalent predicate in app/src/lib/telemetry.ts.
 */
export function looksLikeAddress(value: unknown): boolean {
  return (
    typeof value === "string" &&
    /^[GC][A-Z2-7]{55}$/.test(value)
  );
}

/**
 * Shorten a Stellar address to a safe display token:
 *   "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN"
 *   →  "GAAZ…CCWN"
 *
 * If `addr` is not a recognisable address string the value is returned as-is
 * so callers do not need to guard before calling.
 */
export function redactAddress(addr: unknown): string {
  if (typeof addr !== "string") return String(addr);
  if (!looksLikeAddress(addr)) return addr;
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

// ─── Transaction hash redaction ───────────────────────────────────────────────

/**
 * Returns true when `value` looks like a 64-character hex transaction hash.
 */
export function looksLikeTxHash(value: unknown): boolean {
  return typeof value === "string" && /^[0-9a-fA-F]{64}$/.test(value);
}

/**
 * Shorten a transaction hash to a safe correlation token:
 *   "3a4f8b2c1d..." → "tx:3a4f8b2c"
 *
 * The 8-character prefix is long enough to uniquely identify a transaction
 * within a debugging session and to correlate log lines, but too short to
 * look up the full transaction on a public explorer without context.
 */
export function redactTxHash(hash: unknown): string {
  if (typeof hash !== "string") return String(hash);
  if (!looksLikeTxHash(hash)) return hash;
  return `tx:${hash.slice(0, 8)}`;
}

// ─── Amount redaction ─────────────────────────────────────────────────────────

/**
 * Format a financial amount for logging in a way that is safe to emit when
 * NOT paired with a specific address.  Returns a bracketed stroops value.
 *
 *   formatAmount(10_000_000n)  →  "[10000000 stroops]"
 *   formatAmount("500000")     →  "[500000 stroops]"
 *
 * Do NOT call this alongside a redactAddress(member) in the same log line
 * unless the pairing is explicitly justified — amount + short address is
 * still linkable in low-entropy address spaces.
 */
export function formatAmount(stroops: bigint | string | number): string {
  return `[${stroops.toString()} stroops]`;
}
<<<<<<< HEAD

// ─── Failed-event payload redaction ───────────────────────────────────────────

/**
 * Keys whose values are treated as secrets and always replaced with a fixed
 * placeholder before a failed-event payload is persisted or logged.
 *
 * Matching is case-insensitive and substring-based so that variants such as
 * "apiKey", "API_SECRET", "x-auth-token" or "private_key" are all caught.
 */
const SECRET_KEY_PATTERNS: readonly RegExp[] = [
  /secret/i,
  /passw(or)?d/i,
  /token/i,
  /api[-_]?key/i,
  /private[-_]?key/i,
  /seed/i,
  /mnemonic/i,
  /credential/i,
  /authorization/i,
  /auth[-_]?header/i,
  /signature/i,
  /cookie/i,
];

/** Placeholder written in place of any redacted secret value. */
export const REDACTED_PLACEHOLDER = "[REDACTED]";

/** Returns true when a payload key name looks like it carries a secret. */
export function isSecretKey(key: string): boolean {
  return SECRET_KEY_PATTERNS.some((re) => re.test(key));
}

/**
 * Maximum depth walked when redacting a failed-event payload.  Deeper
 * structures are replaced with a truncation marker so that a hostile or
 * accidentally recursive payload cannot exhaust the stack.
 */
const MAX_REDACT_DEPTH = 8;

/**
 * Maximum number of array elements / object keys retained per container when
 * redacting a failed-event payload.
 */
const MAX_REDACT_ITEMS = 64;

/**
 * Maximum length of any single string value retained in a redacted payload.
 * Longer strings are truncated with an ellipsis marker.
 */
const MAX_REDACT_STRING_LENGTH = 512;

/**
 * Recursively redact a failed-event payload so it is safe to persist and to
 * surface in operator diagnostics.
 *
 * Rules applied, in order:
 *   1. Secret-looking keys (see {@link isSecretKey}) are replaced wholesale
 *      with {@link REDACTED_PLACEHOLDER}; their values are never inspected.
 *   2. Stellar addresses are shortened via {@link redactAddress}.
 *   3. Transaction hashes are shortened via {@link redactTxHash}.
 *   4. Strings that embed an address or tx hash are scrubbed in place.
 *   5. Strings longer than {@link MAX_REDACT_STRING_LENGTH} are truncated.
 *   6. Containers are bounded to {@link MAX_REDACT_ITEMS} entries and
 *      {@link MAX_REDACT_DEPTH} levels; excess is replaced with a marker.
 *   7. Bigints are rendered as strings; functions/symbols are dropped.
 *
 * The input is never mutated; a fresh structure is returned.
 */
export function redactFailedEventPayload(
  value: unknown,
  depth = 0,
): unknown {
  if (value === null || value === undefined) return value;

  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "function" || typeof value === "symbol") {
    return "[UNSERIALIZABLE]";
  }

  if (typeof value === "string") {
    return redactString(value);
  }

  if (depth >= MAX_REDACT_DEPTH) return "[TRUNCATED_DEPTH]";

  if (Array.isArray(value)) {
    const out: unknown[] = [];
    const limit = Math.min(value.length, MAX_REDACT_ITEMS);
    for (let i = 0; i < limit; i++) {
      out.push(redactFailedEventPayload(value[i], depth + 1));
    }
    if (value.length > limit) out.push("[TRUNCATED_ITEMS]");
    return out;
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>);
    const limit = Math.min(entries.length, MAX_REDACT_ITEMS);
    for (let i = 0; i < limit; i++) {
      const [k, v] = entries[i];
      if (isSecretKey(k)) {
        out[k] = REDACTED_PLACEHOLDER;
      } else {
        out[k] = redactFailedEventPayload(v, depth + 1);
      }
    }
    if (entries.length > limit) out["[TRUNCATED_ITEMS]"] = true;
    return out;
  }

  return "[UNSERIALIZABLE]";
}

/**
 * Scrub a single string value: shorten embedded addresses and tx hashes,
 * then bound the length.
 */
function redactString(input: string): string {
  let out = input;

  // Replace embedded Stellar addresses (G-/C- strkeys).
  out = out.replace(/[GC][A-Z2-7]{55}/g, (m) => redactAddress(m));

  // Replace embedded 64-hex tx hashes.
  out = out.replace(/\b[0-9a-fA-F]{64}\b/g, (m) => redactTxHash(m));

  if (out.length > MAX_REDACT_STRING_LENGTH) {
    out = `${out.slice(0, MAX_REDACT_STRING_LENGTH)}…[TRUNCATED]`;
  }

  return out;
}
=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7

/**
 * Privacy-safe diagnostics and log redaction for @circleup/sdk (Issue #912).
 *
 * Excludes private keys (S-keys), seed phrases, signed transaction envelopes (XDR),
 * URL credentials, and unbounded raw provider payloads from public error strings and diagnostics.
 */

const S_KEY_REGEX = /\bS[A-Za-z0-9]{55}\b/g;
const G_OR_C_ADDR_REGEX = /\b[GC][A-Za-z0-9]{55}\b/g;
const SEED_PHRASE_REGEX = /\b([a-z]{3,8}\s+){11,23}[a-z]{3,8}\b/gi;
const URL_CREDENTIALS_REGEX = /(https?:\/\/)([^:/@\s]+):([^@\s]+)@/gi;
const BASE64_XDR_REGEX = /\b(?:AAAA[A-Za-z0-9+/=]{60,}|[A-Za-z0-9+/=]{120,})\b/g;
const AUTH_HEADER_REGEX =
  /\b(authorization|proxy-authorization|x-api-key|api-key|x-auth-token)\b(\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?[^\s,;"']+/gi;
const BEARER_TOKEN_REGEX = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const SIGNED_XDR_REGEX =
  /\b(?:AAAAAg|AAAAAQ|AAAA[A-Za-z0-9+/=]{20,}|[A-Za-z0-9+/=]{100,})\b/g;
const SECRET_ASSIGNMENT_REGEX =
  /\b(secret|seed|mnemonic|private[_-]?key|password|passwd|api[_-]?key|token|credential)\b(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gi;
const WALLET_KEY_REGEX = /\b(?:S[A-Za-z0-9]{55}|[0-9a-fA-F]{64})\b/g;
const SENSITIVE_KEY_NAME_REGEX =
  /(secret|seed|mnemonic|private|password|passwd|api[_-]?key|token|credential|authorization|auth|cookie|session|wallet[_-]?key|signed[_-]?xdr|xdr)/i;
const REDACTED_VALUE = "[redacted]";

/** Maximum length for error detail messages from external providers. */
export const MAX_SAFE_DIAGNOSTIC_LENGTH = 200;

/**
 * Allowlisted diagnostic fields permitted in public serialized error summaries.
 */
export const ALLOWLISTED_DIAGNOSTIC_FIELDS = Object.freeze([
  "stage",
  "code",
  "retry",
  "retryable",
  "txHash",
  "message",
  "operation",
  "network",
  "contractError",
] as const);

export type AllowlistedDiagnosticField = (typeof ALLOWLISTED_DIAGNOSTIC_FIELDS)[number];

/** Check if a string is a valid 64-hex transaction hash. */
export function isSafeTxHash(hash: unknown): hash is string {
  return typeof hash === "string" && /^[0-9a-fA-F]{64}$/.test(hash);
}

/** Remove user/password credentials from an endpoint URL. */
export function sanitizeEndpointUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) {
      parsed.username = "";
      parsed.password = "";
    }
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return rawUrl.replace(URL_CREDENTIALS_REGEX, "$1");
  }
}

/**
 * Redact sensitive patterns from a text string.
 *
 * Masks URL credentials, authorization headers, bearer tokens, secret
 * assignments, wallet keys (S-keys and raw 64-hex keys), seed phrases, and
 * signed transaction XDR envelopes. Output is bounded to
 * `MAX_SAFE_DIAGNOSTIC_LENGTH` characters.
 */
export function redactSecrets(text: string): string {
  if (!text || typeof text !== "string") return "";

  let cleaned = text.replace(URL_CREDENTIALS_REGEX, "$1[redacted:auth]@");
  cleaned = cleaned.replace(AUTH_HEADER_REGEX, "$1$2[redacted:auth]");
  cleaned = cleaned.replace(BEARER_TOKEN_REGEX, "Bearer [redacted:auth]");
  cleaned = cleaned.replace(SECRET_ASSIGNMENT_REGEX, "$1$2[redacted:secret]");
  cleaned = cleaned.replace(S_KEY_REGEX, "[redacted:secret-key]");
  cleaned = cleaned.replace(WALLET_KEY_REGEX, "[redacted:wallet-key]");
  cleaned = cleaned.replace(SEED_PHRASE_REGEX, "[redacted:seed]");
  cleaned = cleaned.replace(SIGNED_XDR_REGEX, "[redacted:xdr]");
  cleaned = cleaned.replace(BASE64_XDR_REGEX, "[redacted:xdr]");

  if (cleaned.length > MAX_SAFE_DIAGNOSTIC_LENGTH) {
    cleaned = cleaned.slice(0, MAX_SAFE_DIAGNOSTIC_LENGTH - 3) + "...";
  }

  return cleaned;
}

/**
 * Recursively redact a value before serialization.
 *
 * Sensitive object keys (credentials, tokens, authorization headers, wallet
 * keys, signed XDR, etc.) are replaced wholesale, and all remaining string
 * values are passed through `redactSecrets`. Arrays and nested objects are
 * traversed to arbitrary depth. Cycles are replaced with `[redacted:cycle]`.
 */
export function redactForSerialization(
  value: unknown,
  seen: WeakSet<object> = new WeakSet(),
): unknown {
  if (value === null || value === undefined) return value;

  if (typeof value === "string") {
    return redactSecrets(value);
  }

  if (typeof value !== "object") {
    return value;
  }

  if (seen.has(value as object)) {
    return "[redacted:cycle]";
  }
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.map((item) => redactForSerialization(item, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_NAME_REGEX.test(key)) {
      out[key] = REDACTED_VALUE;
      continue;
    }
    out[key] = redactForSerialization(val, seen);
  }
  return out;
}

/**
 * Serialize a value to JSON after applying recursive redaction.
 * Guarantees no raw secrets or signed XDR reach the serialized output.
 */
export function safeSerialize(value: unknown): string {
  return JSON.stringify(redactForSerialization(value));
}

/**
 * Scrub addresses from text when privacy policy requires complete address hiding.
 */
export function redactAddresses(text: string): string {
  if (!text || typeof text !== "string") return "";
  return text.replace(G_OR_C_ADDR_REGEX, "[redacted:address]");
}

/**
 * Filter an object down to strictly allowlisted diagnostic fields and redact string values.
 */
export function sanitizeDiagnosticsRecord(
  record: Record<string, unknown>,
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};

  for (const key of ALLOWLISTED_DIAGNOSTIC_FIELDS) {
    if (!(key in record) || record[key] === undefined) continue;

    const val = record[key];
    if (key === "txHash") {
      if (isSafeTxHash(val)) {
        sanitized.txHash = (val as string).toLowerCase();
      }
    } else if (typeof val === "string") {
      sanitized[key] = redactSecrets(val);
    } else if (typeof val === "object" && val !== null) {
      sanitized[key] = redactForSerialization(val);
    } else {
      sanitized[key] = val;
    }
  }

  return sanitized;
}

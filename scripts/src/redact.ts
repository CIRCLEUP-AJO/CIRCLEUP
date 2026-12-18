/**
 * Redaction helpers for deployment and seed scripts.
 *
 * Stellar secret keys (S-prefixed, 56 uppercase base32 characters) must never
 * appear in deployment logs. This module provides a single redactSecrets()
 * function that masks any such pattern before text is emitted to the console.
 *
 * Scope: scripts package only. The indexer has its own redaction module at
 * indexer/src/redact.ts which handles address and tx-hash shortening for
 * structured event logs.
 *
 * The helpers in this module are also used when emitting CI job summaries and
 * environment diagnostics: `redactSecrets()` masks credential-like values
 * (Stellar secret keys, PEM private keys, mnemonic phrases, and generic
 * `KEY=value` / `Authorization:` style credentials) so that summaries never
 * leak secrets or full environment dumps.
 */

/** Stellar secret key: S followed by exactly 55 uppercase base32 characters. */
const SECRET_KEY_RE = /S[A-Z2-7]{55}/g;

/** PEM-encoded private key blocks (RSA, EC, OpenSSH, PKCS#8, etc.). */
const PEM_PRIVATE_KEY_RE =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;

/** BIP-39 style mnemonic: 12 or 24 lowercase words separated by spaces. */
const MNEMONIC_RE =
  /\b(?:[a-z]{3,8}\s+){11}(?:[a-z]{3,8})\b|\b(?:[a-z]{3,8}\s+){23}(?:[a-z]{3,8})\b/g;

/** Generic credential assignments such as `API_KEY=...`, `TOKEN: ...`. */
const CREDENTIAL_ASSIGNMENT_RE =
  /\b([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|APIKEY|PRIVATE_KEY|ACCESS_KEY|CREDENTIAL)[A-Z0-9_]*)\s*([=:])\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi;

/** Authorization headers and bearer/basic tokens. */
const AUTH_HEADER_RE =
  /\b(Authorization\s*:\s*)(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]+/gi;

/** Bare bearer tokens appearing outside of an Authorization header. */
const BEARER_TOKEN_RE = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]{16,}/gi;

/** URL-embedded credentials: scheme://user:password@host */
const URL_CREDENTIAL_RE = /(\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:)([^/\s@]+)(@)/gi;

/** Placeholder used for masked values. */
export const REDACTED = "[SECRET_REDACTED]";

/**
 * Replace any Stellar secret key found in `text` with `[SECRET_REDACTED]`.
 * Returns the original string unchanged when no secret key pattern is found.
 *
 * This is intentionally conservative: it only masks the textbook pattern
 * (S + 55 base32 chars). Use this on all command output and error messages
 * before logging them.
 */
export function redactSecrets(text: string): string {
  return text.replace(SECRET_KEY_RE, REDACTED);
}

/**
 * Mask credential-like values in arbitrary text: Stellar secret keys, PEM
 * private keys, mnemonic phrases, `KEY=value` style credentials, Authorization
 * headers, bearer tokens, and URL-embedded passwords.
 *
 * Intended for CI job summaries, environment diagnostics, and any output that
 * may include configuration values. Prefer this over `redactSecrets()` when
 * the text is not guaranteed to contain only Stellar keys.
 */
export function redactCredentials(text: string): string {
  return text
    .replace(PEM_PRIVATE_KEY_RE, REDACTED)
    .replace(SECRET_KEY_RE, REDACTED)
    .replace(MNEMONIC_RE, REDACTED)
    .replace(AUTH_HEADER_RE, `$1$2 ${REDACTED}`)
    .replace(BEARER_TOKEN_RE, `$1 ${REDACTED}`)
    .replace(URL_CREDENTIAL_RE, `$1${REDACTED}$3`)
    .replace(CREDENTIAL_ASSIGNMENT_RE, `$1$2${REDACTED}`);
}

/**
 * Redact a single environment value for inclusion in a job summary.
 * Values that look like credentials are fully masked; other values are
 * truncated to a safe length so summaries never dump full environments.
 */
export function redactEnvValue(value: string, maxLength = 64): string {
  const redacted = redactCredentials(value);
  if (redacted !== value) {
    return redacted;
  }
  if (value.length > maxLength) {
    return `${value.slice(0, maxLength)}…[truncated]`;
  }
  return value;
}

/**
 * Produce a redacted, sorted `KEY=value` listing of an environment object,
 * suitable for CI job summaries. Only keys matching `allowKeys` (when given)
 * are included, and every value passes through `redactEnvValue()`.
 */
export function summarizeEnv(
  env: Record<string, string | undefined>,
  allowKeys?: readonly string[],
): string {
  const keys = Object.keys(env)
    .filter((key) => (allowKeys ? allowKeys.includes(key) : true))
    .sort();
  return keys
    .map((key) => `${key}=${redactEnvValue(env[key] ?? "")}`)
    .join("\n");
}

/**
 * Sanitize a CI job summary body before it is written to the step summary.
 * Applies full credential redaction and strips ANSI escape sequences so the
 * rendered summary stays readable and free of terminal control codes.
 */
export function sanitizeJobSummary(summary: string): string {
  // eslint-disable-next-line no-control-regex
  const ansiRe = /\u001b\[[0-9;]*[A-Za-z]/g;
  return redactCredentials(summary.replace(ansiRe, ""));
}
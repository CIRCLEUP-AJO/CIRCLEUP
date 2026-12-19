import type { TxErrorCode, TxFailure } from './types';
/** Canonical guidance: never display errorMessage or serialize a failure object. */
const GUIDANCE: Record<TxErrorCode, string> = {
  invalid_argument: 'Review the input values before trying again.',
  network_mismatch: 'The app is configured for a different network. Reload before trying again.',
  account_not_found: 'Check the account on the selected network.',
  simulation_failed: 'The action could not be simulated. Refresh state and review eligibility.',
  network_error: 'The network is unavailable. Check the hash before considering another submission.',
  try_again_later: 'The RPC is busy. Check transaction status before trying another write.',
  tx_rejected: 'The network rejected the transaction. Review the action and account state.',
  tx_failed: 'The transaction failed on-chain. Refresh state before preparing another action.',
  tx_expired: 'The transaction expired. Check its final status before preparing another action.',
  stale_rpc: 'The RPC is behind the network. Try a status check later.',
  stale_state: 'Circle state changed. Refresh and review the action again.',
  timeout: 'Stopped waiting for confirmation. Check the transaction hash; it may still confirm.',
  outcome_unknown: 'Submission outcome is unknown. Check the hash; do not automatically resubmit.',
  unknown: 'Unable to complete the action. Copy the support summary for help.',
};
const OPERATIONS = ['create_circle','join','contribute','payout','close','mark_default','transaction_status'] as const;

/**
 * Support bundle format (allowlist only).
 *
 * Every field below is documented and safe to share. Nothing else is ever
 * serialized: no environment values, no secrets, no raw signed XDR, no
 * unrestricted logs, and no wallet identifiers.
 *
 * - `schema`: fixed format identifier for the bundle.
 * - `softwareVersion`: public package version string.
 * - `network`: coarse network label (`mainnet` | `testnet` | `custom`).
 * - `errorCategories`: deduplicated, allowlisted error categories only.
 * - `txHashes`: optional, opt-in public transaction identifiers (64 hex chars).
 * - `generatedAt`: ISO timestamp of local export.
 * - `consent`: statement describing what the user agreed to include.
 */
export const SUPPORT_BUNDLE_SCHEMA = 'support-bundle/v1' as const;
export const SUPPORT_BUNDLE_CONSENT =
  'Generated locally from an allowlist. Contains software version, network label, safe error categories, and (only if you opted in) public transaction hashes. Excludes secrets, environment values, raw signed XDR, wallet identifiers, and logs. Review before sharing.';

export interface SupportBundleInput {
  /** Public software version, e.g. from package.json. */
  softwareVersion: string;
  /** Network label; anything other than mainnet/testnet is normalized to 'custom'. */
  network: string;
  /** Error categories observed; unknown values are dropped. */
  errorCategories?: readonly string[];
  /** Opt-in public transaction identifiers. Omitted unless `includeTxHashes` is true. */
  txHashes?: readonly string[];
  /** Explicit user consent to include public transaction identifiers. */
  includeTxHashes?: boolean;
  /** Optional clock override for deterministic tests. */
  now?: Date;
}

export interface SupportBundle {
  schema: typeof SUPPORT_BUNDLE_SCHEMA;
  softwareVersion: string;
  network: 'mainnet' | 'testnet' | 'custom';
  errorCategories: TxErrorCode[];
  txHashes?: string[];
  generatedAt: string;
  consent: string;
}

const TX_HASH_RE = /^[a-fA-F0-9]{64}$/;
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/;

/** Redaction applied before serialization: strips anything not on the allowlist. */
export function redactSupportValue(value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'string') {
    // Drop anything that looks like a secret, header, key, or signed payload.
    if (/(authorization|bearer|secret|password|token|private[_-]?key|seed|mnemonic|xdr|signed)/i.test(value)) {
      return '[redacted]';
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(redactSupportValue).filter((v) => v !== undefined);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/(authorization|bearer|secret|password|token|private[_-]?key|seed|mnemonic|xdr|signed|env|log)/i.test(k)) {
        continue;
      }
      const redacted = redactSupportValue(v);
      if (redacted !== undefined) out[k] = redacted;
    }
    return out;
  }
  return value;
}

/**
 * Build a support bundle strictly from the allowlist. Fields are redacted
 * before serialization; unknown inputs are dropped rather than passed through.
 */
export function buildSupportBundle(input: SupportBundleInput): SupportBundle {
  const version = typeof input.softwareVersion === 'string' && VERSION_RE.test(input.softwareVersion)
    ? input.softwareVersion
    : 'unknown';
  const network: SupportBundle['network'] =
    input.network === 'mainnet' || input.network === 'testnet' ? input.network : 'custom';

  const categories = new Set<TxErrorCode>();
  for (const raw of input.errorCategories ?? []) {
    if (typeof raw === 'string' && Object.prototype.hasOwnProperty.call(GUIDANCE, raw)) {
      categories.add(raw as TxErrorCode);
    }
  }

  const bundle: SupportBundle = {
    schema: SUPPORT_BUNDLE_SCHEMA,
    softwareVersion: version,
    network,
    errorCategories: [...categories],
    generatedAt: (input.now ?? new Date()).toISOString(),
    consent: SUPPORT_BUNDLE_CONSENT,
  };

  if (input.includeTxHashes === true) {
    const hashes = new Set<string>();
    for (const raw of input.txHashes ?? []) {
      if (typeof raw === 'string' && TX_HASH_RE.test(raw)) hashes.add(raw.toLowerCase());
    }
    if (hashes.size > 0) bundle.txHashes = [...hashes];
  }

  return redactSupportValue(bundle) as SupportBundle;
}

/** Serialize a bundle after redaction. Never accepts raw logs or env data. */
export function serializeSupportBundle(bundle: SupportBundle): string {
  return JSON.stringify(redactSupportValue(bundle), null, 2);
}

/** Human-readable preview for review before sharing. */
export function previewSupportBundle(bundle: SupportBundle): string {
  const lines = [
    `Support bundle (${bundle.schema})`,
    `Software version: ${bundle.softwareVersion}`,
    `Network: ${bundle.network}`,
    `Error categories: ${bundle.errorCategories.length ? bundle.errorCategories.join(', ') : 'none'}`,
    `Transaction hashes: ${bundle.txHashes?.length ? bundle.txHashes.join(', ') : 'not included'}`,
    `Generated at: ${bundle.generatedAt}`,
    `Consent: ${bundle.consent}`,
  ];
  return lines.join('\n');
}

export interface SupportSummary {
  operation: string;
  network: 'mainnet' | 'testnet' | 'custom';
  category: TxErrorCode;
  txHash?: string;
}
export function transactionSupport(failure: TxFailure, operation: string, network: string): { message: string; diagnostics: SupportSummary } {
  const category: TxErrorCode = Object.prototype.hasOwnProperty.call(GUIDANCE, failure.errorCode ?? '') ? failure.errorCode! : 'unknown';
  return {
    message: GUIDANCE[category],
    diagnostics: {
      operation: (OPERATIONS as readonly string[]).includes(operation) ? operation : 'unknown',
      network: network === 'mainnet' || network === 'testnet' ? network : 'custom',
      category,
      ...(typeof failure.txHash === 'string' && TX_HASH_RE.test(failure.txHash) ? { txHash: failure.txHash.toLowerCase() } : {}),
    },
  };
}

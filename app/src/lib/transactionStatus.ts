import { NETWORK_PASSPHRASE } from './config';
export type TransactionStatus = 'not_found' | 'pending' | 'success' | 'failed' | 'unavailable';
export interface RecentTransaction { network: string; hash: string; accepted: boolean }
export const RECEIPTS_KEY = 'circleup.receipts.v1';
export function isTransactionHash(value: unknown): value is string { return typeof value === 'string' && /^[a-fA-F0-9]{64}$/.test(value); }
export function readReceipts(): RecentTransaction[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(RECEIPTS_KEY) || '[]');
    if (!Array.isArray(value)) return [];
    return value.slice(0, 20).flatMap((v) => v && typeof v.network === 'string' && v.network.length <= 200 && isTransactionHash(v.hash) ? [{ network: v.network, hash: v.hash.toLowerCase(), accepted: v.accepted === true }] : []);
  } catch { return []; }
}
export function rememberTransaction(hash: string, accepted: boolean): void {
  if (!isTransactionHash(hash)) return;
  try {
    const receipts = readReceipts();
    const old = receipts.find(v => v.network === NETWORK_PASSPHRASE && v.hash === hash.toLowerCase());
    localStorage.setItem(RECEIPTS_KEY, JSON.stringify([{ network: NETWORK_PASSPHRASE, hash: hash.toLowerCase(), accepted: accepted || old?.accepted === true }, ...receipts.filter(v => v.network !== NETWORK_PASSPHRASE || v.hash !== hash.toLowerCase())].slice(0, 20)));
    window.dispatchEvent(new Event('circleup:receipts'));
  } catch { /* Storage may be unavailable; submission must still proceed. */ }
}
/** Deadline bounds observation, including a hung RPC; it never cancels a chain transaction. */
export function boundedRead<T>(work: Promise<T>, ms = 8000, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); };
    const abort = () => { finish(); reject(new Error('Observation stopped')); };
    const timer = setTimeout(() => { finish(); reject(new Error('Read unavailable')); }, ms);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    work.then(v => { finish(); resolve(v); }, e => { finish(); reject(e); });
  });
}

/**
 * Safe recovery guidance for write operations. A timeout or an ambiguous
 * submission error does NOT mean the transaction failed: the wallet may have
 * signed and the RPC may have accepted it. Never automatically resubmit a
 * mutation; observe the known hash or refresh read state instead.
 */
export interface RecoveryGuidance {
  /** Whether the write is guarded against duplicates at the contract level. */
  contractIdempotent: boolean;
  /** Safe next step: look up the known hash or refresh read state. */
  action: 'observe_hash' | 'refresh_read_state';
  /** Human-readable guidance shown in transaction error UI. */
  message: string;
  /** True when automatic resubmission is unsafe and must be avoided. */
  resubmissionUnsafe: boolean;
}

export const RECOVERY_GUIDANCE: Record<'timeout' | 'ambiguous_submission' | 'duplicate_rejected' | 'status_unavailable', RecoveryGuidance> = {
  timeout: {
    contractIdempotent: false,
    action: 'observe_hash',
    resubmissionUnsafe: true,
    message: 'The request timed out after signing may have occurred. Do not resubmit automatically. Observe the transaction by its hash (recoverTransaction) or refresh the relevant read state to confirm the outcome.',
  },
  ambiguous_submission: {
    contractIdempotent: false,
    action: 'observe_hash',
    resubmissionUnsafe: true,
    message: 'The submission result is unknown. Do not resubmit automatically. Check the transaction by hash (recoverTransaction) or refresh read state before any retry.',
  },
  duplicate_rejected: {
    contractIdempotent: true,
    action: 'refresh_read_state',
    resubmissionUnsafe: false,
    message: 'The contract rejected a duplicate attempt. Refresh read state to confirm the original transaction succeeded; do not retry the mutation.',
  },
  status_unavailable: {
    contractIdempotent: false,
    action: 'refresh_read_state',
    resubmissionUnsafe: true,
    message: 'The status endpoint is unavailable. Do not resubmit. Retry observation by hash later or refresh read state to confirm the outcome.',
  },
};

export function getRecoveryGuidance(kind: keyof typeof RECOVERY_GUIDANCE): RecoveryGuidance {
  return RECOVERY_GUIDANCE[kind];
}

export interface RecoveryResult {
  status: TransactionStatus;
  guidance: RecoveryGuidance;
  /** True only when the transaction was observed as successful. */
  confirmed: boolean;
}

/**
 * Safe recovery helper: observes a known transaction hash (or refreshes read
 * state) without ever constructing, signing, or submitting a new transaction.
 * Uses boundedRead so a hung status endpoint resolves to 'unavailable'.
 */
export async function recoverTransaction(
  hash: string,
  fetchStatus: (hash: string) => Promise<TransactionStatus>,
  options: { ms?: number; signal?: AbortSignal; kind?: keyof typeof RECOVERY_GUIDANCE } = {},
): Promise<RecoveryResult> {
  const kind = options.kind ?? 'timeout';
  const guidance = getRecoveryGuidance(kind);
  if (!isTransactionHash(hash)) {
    return { status: 'not_found', guidance, confirmed: false };
  }
  try {
    const status = await boundedRead(fetchStatus(hash), options.ms, options.signal);
    return { status, guidance, confirmed: status === 'success' };
  } catch {
    return { status: 'unavailable', guidance: getRecoveryGuidance('status_unavailable'), confirmed: false };
  }
}

/**
 * Refreshes read state after an ambiguous write. This never submits a
 * transaction; it only re-runs the caller's read method.
 */
export async function refreshReadState<T>(
  read: () => Promise<T>,
  options: { ms?: number; signal?: AbortSignal } = {},
): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  try {
    return { ok: true, value: await boundedRead(read(), options.ms, options.signal) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Read unavailable' };
  }
}

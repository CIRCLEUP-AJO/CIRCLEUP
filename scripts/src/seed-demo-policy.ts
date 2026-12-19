import * as fs from "fs";
import * as path from "path";
import { redactSecrets } from "./redact";

export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

/**
 * Explicit allowlist of networks the demo seeder may ever touch. Anything not listed
 * here (including mainnet, pubnet, or an unset/ambiguous value) is refused outright.
 * There is deliberately no fallback to a production endpoint.
 */
export interface DemoNetworkPolicy {
  name: string;
  passphrase: string;
  /** Default RPC endpoint for this demo network, if any. Never a production endpoint. */
  defaultRpcUrl?: string;
}

export const SUPPORTED_DEMO_NETWORKS: readonly DemoNetworkPolicy[] = [
  {
    name: "testnet",
    passphrase: TESTNET_PASSPHRASE,
    defaultRpcUrl: "https://soroban-testnet.stellar.org",
  },
];

/** Environment variable that must be set to an explicit value before any write. */
export const DEMO_CONFIRM_ENV = "SEED_DEMO_CONFIRM";
/** Command-line flag that confirms writes when the env var is not used. */
export const DEMO_CONFIRM_FLAG = "--confirm-demo";
/** Command-line flag that requests a dry-run (no signing, no broadcast). */
export const DEMO_DRY_RUN_FLAG = "--dry-run";

export function getSupportedDemoNetwork(name: string): DemoNetworkPolicy | undefined {
  return SUPPORTED_DEMO_NETWORKS.find((policy) => policy.name === name);
}

export function isSupportedDemoNetwork(name: string): boolean {
  return getSupportedDemoNetwork(name) !== undefined;
}

/**
 * Resolves the demo network from an explicit name. Refuses empty, ambiguous, or
 * unsupported values (including mainnet) and never falls back to a production endpoint.
 */
export function resolveDemoNetwork(name: string | undefined): DemoNetworkPolicy {
  const trimmed = (name ?? "").trim();
  if (!trimmed) {
    throw new Error(
      `[seed] No demo network selected. Set an explicit network from the allowlist: ${SUPPORTED_DEMO_NETWORKS.map((p) => p.name).join(", ")}.`,
    );
  }
  const policy = getSupportedDemoNetwork(trimmed);
  if (!policy) {
    throw new Error(
      `[seed] Refusing unsupported network '${trimmed}'. Supported demo networks: ${SUPPORTED_DEMO_NETWORKS.map((p) => p.name).join(", ")}. Mainnet is never allowed.`,
    );
  }
  return policy;
}

/**
 * Resolves the RPC URL for a demo network. Only the allowlisted default or an
 * explicitly provided URL is accepted; a production-looking endpoint is refused.
 */
export function resolveDemoRpcUrl(policy: DemoNetworkPolicy, explicitRpcUrl?: string): string {
  const candidate = (explicitRpcUrl ?? policy.defaultRpcUrl ?? "").trim();
  if (!candidate) {
    throw new Error(`[seed] No RPC URL available for demo network '${policy.name}'; refusing to guess an endpoint.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`[seed] Invalid RPC URL '${candidate}' for demo network '${policy.name}'.`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`[seed] Unsupported RPC protocol '${parsed.protocol}' for demo network '${policy.name}'.`);
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "horizon.stellar.org" || host === "soroban.stellar.org" || host.endsWith(".stellar.org") && !host.includes("testnet")) {
    throw new Error(`[seed] Refusing production RPC endpoint '${host}'; demo seeding is testnet-only.`);
  }
  return candidate;
}

export interface DemoConfirmationInput {
  network: string;
  env?: Record<string, string | undefined>;
  args?: string[];
}

/**
 * Requires explicit confirmation before any signing or broadcast. Confirmation is
 * either the DEMO_CONFIRM_ENV variable set to the selected demo network name, or the
 * --confirm-demo flag. Dry-run never requires confirmation.
 */
export function assertDemoConfirmation(input: DemoConfirmationInput): void {
  const { network, env = process.env, args = [] } = input;
  const envValue = (env[DEMO_CONFIRM_ENV] ?? "").trim();
  if (envValue) {
    if (envValue !== network) {
      throw new Error(
        `[seed] ${DEMO_CONFIRM_ENV}='${envValue}' does not match selected demo network '${network}'; refusing writes.`,
      );
    }
    return;
  }
  if (args.includes(DEMO_CONFIRM_FLAG)) {
    return;
  }
  throw new Error(
    `[seed] Refusing to sign or broadcast without explicit confirmation. Set ${DEMO_CONFIRM_ENV}=${network} or pass ${DEMO_CONFIRM_FLAG}, or use ${DEMO_DRY_RUN_FLAG} to preview.`,
  );
}

export function isDryRunRequested(args: string[]): boolean {
  return args.includes(DEMO_DRY_RUN_FLAG);
}

export interface DryRunAction {
  step: string;
  description: string;
  /** Amount in stroops or human-readable units, when applicable. */
  amount?: string;
  /** Destination address or contract, when applicable. */
  target?: string;
}

export interface DryRunSummary {
  network: string;
  rpcUrl: string;
  identity: string;
  dryRun: true;
  actions: DryRunAction[];
  /** True when a prior circle exists and creation would be skipped. */
  skipCreate: boolean;
  priorCircleAddress?: string;
}

/**
 * Builds a human-readable dry-run summary of planned contract calls and amounts.
 * Pure function: performs no signing, no network calls, and no broadcast.
 */
export function buildDryRunSummary(input: {
  network: string;
  rpcUrl: string;
  members: string[];
  fundingAmount?: string;
  priorCircleAddress?: string;
}): DryRunSummary {
  const { network, rpcUrl, members, fundingAmount, priorCircleAddress } = input;
  const identity = deriveDemoIdentity(members);
  const actions: DryRunAction[] = [];
  const skipCreate = Boolean(priorCircleAddress);

  if (skipCreate) {
    actions.push({
      step: "create_circle",
      description: "Skipped: existing demo circle found for this identity.",
      target: priorCircleAddress,
    });
  } else {
    actions.push({
      step: "create_circle",
      description: `Would create demo circle for ${members.length} member(s).`,
    });
  }

  if (fundingAmount) {
    actions.push({
      step: "fund_account",
      description: "Would fund the demo account from the testnet friendbot.",
      amount: fundingAmount,
    });
  }

  actions.push({
    step: "invite_members",
    description: `Would invite ${members.length} member(s) to the demo circle.`,
  });

  return {
    network,
    rpcUrl,
    identity,
    dryRun: true,
    actions,
    skipCreate,
    priorCircleAddress,
  };
}

export function formatDryRunSummary(summary: DryRunSummary): string {
  const lines = [
    `[seed] DRY RUN — no signing or broadcast will occur.`,
    `[seed] Network: ${summary.network}`,
    `[seed] RPC: ${summary.rpcUrl}`,
    `[seed] Identity: ${summary.identity}`,
  ];
  if (summary.priorCircleAddress) {
    lines.push(`[seed] Existing demo circle: ${summary.priorCircleAddress}`);
  }
  for (const action of summary.actions) {
    const amount = action.amount ? ` (amount: ${action.amount})` : "";
    const target = action.target ? ` -> ${action.target}` : "";
    lines.push(`[seed]   - ${action.step}: ${action.description}${amount}${target}`);
  }
  return lines.join("\n");
}

/** File used to persist the demo circle identifier across runs. */
export const DEMO_CIRCLE_ID_FILE = ".seed-demo-circle.json";

export interface PersistedDemoCircle {
  version: 1;
  network: string;
  identity: string;
  circleAddress: string;
  createdAt: string;
}

export function readPersistedDemoCircle(filePath: string): PersistedDemoCircle | undefined {
  if (!fs.existsSync(filePath)) {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "circleAddress" in parsed &&
      typeof (parsed as PersistedDemoCircle).circleAddress === "string" &&
      "identity" in parsed &&
      typeof (parsed as PersistedDemoCircle).identity === "string"
    ) {
      return parsed as PersistedDemoCircle;
    }
  } catch {
    // Corrupt file: treat as absent so the caller can decide how to proceed.
  }
  return undefined;
}

export function writePersistedDemoCircle(filePath: string, record: PersistedDemoCircle): void {
  const temporaryPath = path.join(path.dirname(filePath), `.seed-demo-circle-${process.pid}.tmp`);
  fs.writeFileSync(temporaryPath, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporaryPath, filePath);
}

/**
 * Resolves the demo circle identifier for this run. An explicit identifier (from
 * CLI/env) always wins; otherwise a persisted identifier matching the same network
 * and identity is reused. Returns undefined when no prior circle is known.
 */
export function resolveDemoCircleIdentifier(input: {
  explicitCircleAddress?: string;
  persisted?: PersistedDemoCircle;
  network: string;
  members: string[];
}): string | undefined {
  const { explicitCircleAddress, persisted, network, members } = input;
  if (explicitCircleAddress && explicitCircleAddress.trim()) {
    return explicitCircleAddress.trim();
  }
  if (!persisted) {
    return undefined;
  }
  if (persisted.network !== network) {
    return undefined;
  }
  if (persisted.identity !== deriveDemoIdentity(members)) {
    return undefined;
  }
  return persisted.circleAddress;
}

/**
 * Deterministic, non-secret identifiers used to recognise a prior demo deployment.
 * These are derived from public values only (never from secret keys) so they can be
 * safely written on-chain and looked up again on a later run.
 */
export const DEMO_SEED_TAG = "soroban-demo-seed-v1";
export const DEMO_CIRCLE_MEMO = "demo-circle";

export function deriveDemoIdentity(members: string[]): string {
  const normalized = [...members].map((member) => member.trim()).sort();
  return `${DEMO_SEED_TAG}:${normalized.join(",")}`;
}

export function redactSeedError(message: string): string {
  return redactSecrets(message)
    .replace(/(https?:\/\/)[^/@\s]+@/gi, "$1[REDACTED]@")
    .replace(/(https?:\/\/[^\s?#]+)\?[^\s#]*/gi, "$1?[REDACTED]")
    .replace(/(["']?(?:api[_-]?key|token|secret|password|credential|authorization)["']?\s*[:=]\s*["']?)[^"'`,\s}]+/gi, "$1[REDACTED]");
}

export interface SeedManifestNetwork {
  network: string;
  networkPassphrase: string;
}

export interface SeedTransaction {
  step: string;
  hash: string;
  status: "pending" | "submitted" | "confirmed" | "failed" | "timeout";
}

export interface SeedJournal {
  runId: string;
  status: "in_progress" | "completed" | "failed";
  network: string;
  members: string[];
  completedSteps: string[];
  transactions: SeedTransaction[];
  startedAt: string;
  updatedAt: string;
  currentStep?: string;
  circleAddress?: string;
  completedAt?: string;
  failure?: string;
}

export function assertAlwaysCreate(args: string[]): void {
  if (!args.includes("--always-create")) {
    throw new Error(
      "Refusing to create a new on-chain demo circle. Reruns always create new state; pass --always-create to confirm.",
    );
  }
}

/**
 * Guards a rerun that would create a duplicate circle. Requires both an explicit
 * --always-create flag and an explicit confirmation of the demo network.
 */
export function assertNoDuplicateCreate(args: string[], network: string, env: Record<string, string | undefined> = process.env): void {
  assertAlwaysCreate(args);
  assertDemoConfirmation({ network, env, args });
}

export type SeedStepStatus = "completed" | "unresolved" | "pending";

export interface SeedStepReport {
  step: string;
  status: SeedStepStatus;
  detail?: string;
  hash?: string;
}

export interface SeedPreflightReport {
  network: string;
  rpcUrl: string;
  identity: string;
  dryRun: true;
  steps: SeedStepReport[];
  priorCircleAddress?: string;
  priorRunId?: string;
  /** True when a prior create_circle may have succeeded and must not be repeated. */
  createBlocked: boolean;
  /** True when a prior create_circle timed out and its outcome is unknown. */
  createUnresolved: boolean;
}

export interface SeedPreflightOptions {
  network: string;
  rpcUrl: string;
  manifest: SeedManifestNetwork;
  members: string[];
  priorJournal?: SeedJournal;
  /** Looks up an existing demo circle by deterministic identity. */
  findCircle?: (identity: string) => Promise<string | undefined>;
  /** Looks up a transaction by hash to resolve a previously ambiguous timeout. */
  lookupTransaction?: (hash: string) => Promise<SeedTransaction["status"] | undefined>;
}

function isCreateStep(step: string): boolean {
  return step === "create_circle" || step.startsWith("create_circle");
}

/**
 * Inspects current testnet state before any write. Never treats a timeout as proof
 * that a prior call failed: timeouts are reported as "unresolved".
 */
export async function preflightSeed(options: SeedPreflightOptions): Promise<SeedPreflightReport> {
  const { network, rpcUrl, manifest, members, priorJournal } = options;

  const policy = resolveDemoNetwork(network);
  if (manifest.network !== policy.name || manifest.networkPassphrase !== policy.passphrase) {
    throw new Error("[seed] Deployment manifest does not match the selected demo network; refusing preflight.");
  }

  const identity = deriveDemoIdentity(members);
  const steps: SeedStepReport[] = [];
  let createBlocked = false;
  let createUnresolved = false;
  let priorCircleAddress: string | undefined;
  let priorRunId: string | undefined;

  if (priorJournal) {
    priorRunId = priorJournal.runId;
    if (priorJournal.circleAddress) {
      priorCircleAddress = priorJournal.circleAddress;
    }
    for (const transaction of priorJournal.transactions) {
      let status: SeedStepStatus;
      if (transaction.status === "confirmed") {
        status = "completed";
      } else if (transaction.status === "failed") {
        status = "pending";
      } else {
        // pending / submitted / timeout: outcome unknown, must not be retried blindly.
        status = "unresolved";
        if (options.lookupTransaction) {
          const resolved = await options.lookupTransaction(transaction.hash);
          if (resolved === "confirmed") {
            status = "completed";
          } else if (resolved === "failed") {
            status = "pending";
          }
        }
      }
      if (isCreateStep(transaction.step)) {
        if (status === "completed") {
          createBlocked = true;
        } else if (status === "unresolved") {
          createUnresolved = true;
        }
      }
      steps.push({ step: transaction.step, status, hash: transaction.hash });
    }
  }

  if (options.findCircle) {
    const found = await options.findCircle(identity);
    if (found) {
      priorCircleAddress = found;
      createBlocked = true;
      if (!steps.some((step) => isCreateStep(step.step) && step.status === "completed")) {
        steps.push({ step: "create_circle", status: "completed", detail: "matching circle found on-chain" });
      }
    }
  }

  if (!steps.some((step) => step.step === "create_circle")) {
    steps.push({ step: "create_circle", status: createBlocked ? "completed" : "pending" });
  }

  return {
    network,
    rpcUrl,
    identity,
    dryRun: true,
    steps,
    priorCircleAddress,
    priorRunId,
    createBlocked,
    createUnresolved,
  };
}

/**
 * Decides whether a create_circle write may proceed. Only allowed when no prior
 * matching state exists and no unresolved create is recorded.
 */
export function canCreateCircle(report: SeedPreflightReport): boolean {
  return !report.createBlocked && !report.createUnresolved;
}

export function assertSeedNetwork(
  network: string,
  configuredPassphrase: string,
  rpcPassphrase: string,
  manifest: SeedManifestNetwork,
): void {
  const policy = resolveDemoNetwork(network);
  if (
    configuredPassphrase !== policy.passphrase ||
    rpcPassphrase !== policy.passphrase ||
    manifest.network !== policy.name ||
    manifest.networkPassphrase !== policy.passphrase
  ) {
    throw new Error("[seed] Network, RPC, or deployment manifest mismatch; refusing funding and contract writes.");
  }
}

export function recordSeedTransaction(
  journal: SeedJournal,
  step: string,
  hash: string,
  status: SeedTransaction["status"],
): void {
  const existing = journal.transactions.find((transaction) => transaction.hash === hash);
  if (existing) {
    existing.status = status;
  } else {
    journal.transactions.push({ step, hash, status });
  }
  journal.updatedAt = new Date().toISOString();
}

export function writeSeedJournal(outputPath: string, journal: SeedJournal): void {
  journal.updatedAt = new Date().toISOString();
  let runs: unknown[] = [];
  if (fs.existsSync(outputPath)) {
    const previous: unknown = JSON.parse(fs.readFileSync(outputPath, "utf8"));
    if (typeof previous === "object" && previous !== null && "runs" in previous && Array.isArray(previous.runs)) {
      runs = previous.runs;
    } else {
      runs = [previous];
    }
  }
  const runIndex = runs.findIndex(
    (entry) => typeof entry === "object" && entry !== null && "runId" in entry && entry.runId === journal.runId,
  );
  if (runIndex === -1) {
    runs.push(journal);
  } else {
    runs[runIndex] = journal;
  }
  const temporaryPath = path.join(path.dirname(outputPath), `.seeded-${process.pid}.tmp`);
  fs.writeFileSync(temporaryPath, `${JSON.stringify({ version: 1, runs }, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporaryPath, outputPath);
}
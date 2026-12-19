#!/usr/bin/env ts-node
/**
 * validate-env.ts — Environment profile validation (Issue #84)
 *
 * Validates the active environment profile and rejects incompatible
 * network / contract address combinations.  Profile values come from a
 * named profile file (profiles/<profile>.env) merged on top of the package
 * .env file so operators can switch profiles without editing live configs.
 *
 * Profiles:
 *   testnet   — Stellar Testnet; empty contract addresses are acceptable.
 *   staging   — Staging network; all contract addresses must be set.
 *   production — Mainnet; testnet RPC and testnet passphrases are rejected.
 *
 * Usage:
 *   npx ts-node src/validate-env.ts [--profile <name>] [--component <name>]
 *
 * Options:
 *   --profile   testnet | staging | production  (default: read CIRCLEUP_PROFILE env var)
 *   --component app | indexer | scripts | all   (default: all)
 *
 * Exit codes:
 *   0 — Profile is valid; safe to start the component.
 *   1 — Profile is invalid; do not deploy or start the component.
 *
 * This script is read-only and safe for contributor machines.
 */

import fs from 'fs';
import path from 'path';

// ── Types ─────────────────────────────────────────────────────────────────────

type Profile = 'testnet' | 'staging' | 'production';
type Component = 'app' | 'indexer' | 'scripts';

interface ValidationResult {
  name: string;
  pass: boolean;
  message: string;
}

interface EnvMap {
  [key: string]: string;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const ROOT = path.resolve(__dirname, '..', '..');
const PROFILES_DIR = path.join(ROOT, 'profiles');

/** RPC hostnames that identify the Stellar Testnet. */
const TESTNET_RPC_PATTERNS = [
  'soroban-testnet.stellar.org',
  'testnet.stellar.org',
  'testnet',
];

/** The canonical Testnet network passphrase. */
const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';

/** The canonical Mainnet network passphrase. */
const MAINNET_PASSPHRASE = 'Public Global Stellar Network ; September 2015';

/** Variables that must not be empty in staging and production. */
const CONTRACT_VARS = [
  'CIRCLE_FACTORY_ADDRESS',
  'REPUTATION_ADDRESS',
  'USDC_ADDRESS',
];

<<<<<<< HEAD
/** Candidate locations of the deployment output emitted by deploy scripts. */
const DEPLOYMENT_OUTPUT_CANDIDATES = [
  path.join(ROOT, 'deployments', 'deployment.json'),
  path.join(ROOT, 'scripts', 'deployment.json'),
  path.join(ROOT, 'deployment.json'),
];

/** Stellar contract (C...) address: 56 base32 chars, no 0/1/8/9. */
const CONTRACT_ADDRESS_PATTERN = /^C[A-Z2-7]{55}$/;

/** Stellar account (G...) address: 56 base32 chars, no 0/1/8/9. */
const ACCOUNT_ADDRESS_PATTERN = /^G[A-Z2-7]{55}$/;

/** Deployment output schema (see scripts/src/deploy.ts). */
interface DeploymentOutput {
  network?: string;
  networkPassphrase?: string;
  networkPassphraseFingerprint?: string;
  rpcUrl?: string;
  contracts?: Record<string, string>;
  [key: string]: unknown;
}

=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
// ── Argument parsing ──────────────────────────────────────────────────────────

function parseArgs(): { profile: Profile; components: Component[] } {
  const argv = process.argv.slice(2);

  let profileArg: string | undefined =
    argv[argv.indexOf('--profile') + 1] ??
    process.env.CIRCLEUP_PROFILE;

  let componentArg: string | undefined =
    argv[argv.indexOf('--component') + 1] ?? 'all';

  const validProfiles: Profile[] = ['testnet', 'staging', 'production'];
  const validComponents: Array<Component | 'all'> = ['app', 'indexer', 'scripts', 'all'];

  if (!profileArg || !validProfiles.includes(profileArg as Profile)) {
    console.error(
      `Error: --profile must be one of: ${validProfiles.join(', ')}\n` +
        `Got: ${profileArg ?? '(unset)'}\n` +
        'Set CIRCLEUP_PROFILE or pass --profile <name>',
    );
    process.exit(1);
  }

  if (!validComponents.includes(componentArg as Component | 'all')) {
    console.error(
      `Error: --component must be one of: ${validComponents.join(', ')}\n` +
        `Got: ${componentArg}`,
    );
    process.exit(1);
  }

  const components: Component[] =
    componentArg === 'all' ? ['app', 'indexer', 'scripts'] : [componentArg as Component];

  return { profile: profileArg as Profile, components };
}

// ── Env file loading ──────────────────────────────────────────────────────────

/** Parse a KEY=VALUE env file, ignoring comments and blank lines. */
function parseEnvFile(filePath: string): EnvMap {
  const result: EnvMap = {};
  if (!fs.existsSync(filePath)) return result;

  const lines = fs.readFileSync(filePath, 'utf8').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    result[key] = value;
  }
  return result;
}

/**
 * Load environment for a component by merging, in order:
 *   1. Component .env.example (defaults / documentation)
 *   2. Profile file (profiles/<profile>.env)
 *   3. Component .env (local overrides, if present — not committed)
 *   4. Actual process.env (CI / shell overrides take highest precedence)
 */
function loadEnv(component: Component, profile: Profile): EnvMap {
  const componentDir = path.join(ROOT, component);
  const exampleFile = path.join(componentDir, '.env.example');
  const profileFile = path.join(PROFILES_DIR, `${profile}.env`);
  const localFile = path.join(componentDir, '.env');

  const merged: EnvMap = {
    ...parseEnvFile(exampleFile),
    ...parseEnvFile(profileFile),
    ...parseEnvFile(localFile),
  };

  // Process env vars take precedence over all files
  for (const key of Object.keys(merged)) {
    if (process.env[key] !== undefined) {
      merged[key] = process.env[key]!;
    }
  }

  return merged;
}

// ── Validation rules ──────────────────────────────────────────────────────────

function pass(name: string, message: string): ValidationResult {
  return { name, pass: true, message };
}

function fail(name: string, message: string): ValidationResult {
  return { name, pass: false, message };
}

/** Rule: production must not use a testnet RPC URL. */
function ruleNoTestnetRpcInProduction(
  env: EnvMap,
  profile: Profile,
): ValidationResult {
  const rpcKey = 'STELLAR_RPC_URL';
  const rpcUrl = env[rpcKey] ?? env['NEXT_PUBLIC_STELLAR_RPC_URL'] ?? '';

  if (profile !== 'production') {
    return pass('rpc-url', `Profile=${profile}: RPC URL check relaxed (${rpcUrl || 'unset'})`);
  }

  const isTestnet = TESTNET_RPC_PATTERNS.some(p =>
    rpcUrl.toLowerCase().includes(p.toLowerCase()),
  );

  if (!rpcUrl) {
    return fail(
      'rpc-url',
      `[PRODUCTION] STELLAR_RPC_URL is not set — production must have an explicit mainnet RPC`,
    );
  }

  if (isTestnet) {
    return fail(
      'rpc-url',
      `[PRODUCTION] STELLAR_RPC_URL contains a testnet hostname: "${rpcUrl}"\n` +
        '  Production must never silently fall back to testnet. Set a mainnet RPC URL.',
    );
  }

  return pass('rpc-url', `[PRODUCTION] RPC URL is set and does not reference testnet: ${rpcUrl}`);
}

/** Rule: production must use the mainnet passphrase. */
function ruleProductionPassphrase(
  env: EnvMap,
  profile: Profile,
): ValidationResult {
  const passphraseKey = 'NETWORK_PASSPHRASE';
  const passphrase =
    env[passphraseKey] ?? env['NEXT_PUBLIC_NETWORK_PASSPHRASE'] ?? '';

  if (profile === 'testnet') {
    return pass('passphrase', `Profile=testnet: passphrase check relaxed`);
  }

  if (profile === 'staging') {
    if (passphrase === TESTNET_PASSPHRASE || !passphrase) {
      return fail(
        'passphrase',
        `[STAGING] NETWORK_PASSPHRASE is "${passphrase || 'unset'}".\n` +
          '  Staging should use its own dedicated network, not the public testnet passphrase.\n' +
          '  If this is intentional, explicitly document it in the profile file.',
      );
    }
    return pass('passphrase', `[STAGING] Passphrase is set and not the public testnet passphrase`);
  }

  // production
  if (passphrase !== MAINNET_PASSPHRASE) {
    return fail(
      'passphrase',
      `[PRODUCTION] NETWORK_PASSPHRASE must be "${MAINNET_PASSPHRASE}".\n` +
        `  Got: "${passphrase || '(unset)'}"`,
    );
  }

  return pass('passphrase', `[PRODUCTION] Passphrase is the correct mainnet passphrase`);
}

/** Rule: staging and production must have all contract addresses set. */
function ruleContractAddresses(
  env: EnvMap,
  profile: Profile,
): ValidationResult {
  if (profile === 'testnet') {
    return pass(
      'contract-addresses',
      `Profile=testnet: empty contract addresses are acceptable for local dev`,
    );
  }

  const missing = CONTRACT_VARS.filter(k => !env[k]);

  if (missing.length > 0) {
    return fail(
      'contract-addresses',
      `[${profile.toUpperCase()}] Missing contract addresses: ${missing.join(', ')}\n` +
        '  All contract addresses must be set explicitly in staging and production.',
    );
  }

  return pass(
    'contract-addresses',
    `[${profile.toUpperCase()}] All contract addresses are set: ${CONTRACT_VARS.join(', ')}`,
  );
}

/** Rule: network and contract addresses must be mutually consistent. */
function ruleNetworkContractCompatibility(
  env: EnvMap,
  profile: Profile,
): ValidationResult {
  const rpcUrl = env['STELLAR_RPC_URL'] ?? env['NEXT_PUBLIC_STELLAR_RPC_URL'] ?? '';
  const factoryAddr = env['CIRCLE_FACTORY_ADDRESS'] ?? env['NEXT_PUBLIC_CIRCLE_FACTORY_ADDRESS'] ?? '';

  // If the RPC is mainnet but addresses look like testnet placeholders, warn
  const isTestnetRpc = TESTNET_RPC_PATTERNS.some(p =>
    rpcUrl.toLowerCase().includes(p.toLowerCase()),
  );
  const addressesSet = CONTRACT_VARS.some(k => !!env[k]);

  if (profile === 'production' && isTestnetRpc && addressesSet) {
    return fail(
      'network-contract-compat',
      `[PRODUCTION] A testnet RPC URL is paired with non-empty contract addresses.\n` +
        '  This combination will reject valid mainnet transactions.\n' +
        `  RPC: ${rpcUrl}\n  CIRCLE_FACTORY_ADDRESS: ${factoryAddr}`,
    );
  }

  if (profile === 'staging' && isTestnetRpc) {
    // Staging on testnet is a known pattern — warn but don't fail
    console.log(
      `  [warn] staging is using a testnet RPC (${rpcUrl}). ` +
        'If this is intentional, document it in profiles/staging.env.',
    );
  }

  return pass('network-contract-compat', 'Network and contract address combination is consistent');
}

/** Rule: no production secrets in profile files (basic check). */
function ruleNoSecretsInProfileFile(profile: Profile): ValidationResult {
  const profileFile = path.join(PROFILES_DIR, `${profile}.env`);
  if (!fs.existsSync(profileFile)) {
    return pass('no-profile-secrets', `profiles/${profile}.env not found — nothing to check`);
  }

  const content = fs.readFileSync(profileFile, 'utf8');

  // Private keys are 56 chars for Stellar (Sxxx...) or 64-char hex strings
  const secretPatterns = [
    /^S[A-Z2-7]{55}$/m,               // Stellar secret key
    /SECRET[_\s]*KEY\s*=\s*S[A-Z]/im, // SECRET_KEY=S...
    /PRIVATE[_\s]*KEY\s*=\s*\S/im,    // PRIVATE_KEY=...
  ];

  for (const pattern of secretPatterns) {
    if (pattern.test(content)) {
      return fail(
        'no-profile-secrets',
        `profiles/${profile}.env appears to contain a secret key or private key.\n` +
          '  Profile files must not store secrets — use environment variables or a secret manager.',
      );
    }
  }

  return pass('no-profile-secrets', `profiles/${profile}.env contains no obvious secrets`);
}

<<<<<<< HEAD
// ── Deployment output helpers ─────────────────────────────────────────────────

/** Locate the deployment output file, if one exists. */
function findDeploymentOutput(): string | null {
  const override = process.env.DEPLOYMENT_OUTPUT_FILE;
  if (override) {
    return fs.existsSync(override) ? override : null;
  }
  for (const candidate of DEPLOYMENT_OUTPUT_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/** Read and parse the deployment output, returning null when absent/invalid. */
function loadDeploymentOutput(): { file: string; data: DeploymentOutput } | null {
  const file = findDeploymentOutput();
  if (!file) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as DeploymentOutput;
    if (!parsed || typeof parsed !== 'object') return null;
    return { file, data: parsed };
  } catch {
    return null;
  }
}

/** Stable, non-reversible fingerprint of a network passphrase. */
function passphraseFingerprint(passphrase: string): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const crypto = require('crypto') as typeof import('crypto');
  return crypto.createHash('sha256').update(passphrase, 'utf8').digest('hex').slice(0, 16);
}

/** Resolve a contract address from env, checking both plain and NEXT_PUBLIC_ forms. */
function resolveContractAddress(env: EnvMap, key: string): string {
  return env[key] ?? env[`NEXT_PUBLIC_${key}`] ?? '';
}

/** Resolve the network passphrase from env, checking both plain and NEXT_PUBLIC_ forms. */
function resolvePassphrase(env: EnvMap): string {
  return env['NETWORK_PASSPHRASE'] ?? env['NEXT_PUBLIC_NETWORK_PASSPHRASE'] ?? '';
}

/** Rule: contract addresses must be well-formed Stellar contract (C...) addresses. */
function ruleContractAddressFormat(env: EnvMap, profile: Profile): ValidationResult {
  const invalid: string[] = [];

  for (const key of CONTRACT_VARS) {
    const value = resolveContractAddress(env, key);
    if (!value) continue; // emptiness handled by ruleContractAddresses
    if (!CONTRACT_ADDRESS_PATTERN.test(value)) {
      invalid.push(`${key}="${value}"`);
    }
  }

  if (invalid.length > 0) {
    return fail(
      'contract-address-format',
      `[${profile.toUpperCase()}] Malformed contract address(es): ${invalid.join(', ')}\n` +
        '  Contract addresses must be 56-character Stellar contract IDs starting with "C".',
    );
  }

  return pass('contract-address-format', 'All configured contract addresses are well-formed');
}

/**
 * Rule: when a deployment output exists, the component configuration must
 * agree with it on network identity (passphrase fingerprint) and contract
 * addresses.  This prevents app/indexer configs from being generated from a
 * deployment output that belongs to a different network.
 */
function ruleDeploymentIdentityMatch(
  env: EnvMap,
  profile: Profile,
  deployment: { file: string; data: DeploymentOutput } | null,
): ValidationResult {
  if (!deployment) {
    return pass(
      'deployment-identity',
      'No deployment output found — skipping deployment cross-check',
    );
  }

  const { file, data } = deployment;
  const problems: string[] = [];

  // 1. Validate the deployment output itself.
  const deployPassphrase = typeof data.networkPassphrase === 'string' ? data.networkPassphrase : '';
  if (!deployPassphrase) {
    problems.push('deployment output is missing networkPassphrase');
  }

  const declaredFingerprint =
    typeof data.networkPassphraseFingerprint === 'string'
      ? data.networkPassphraseFingerprint
      : '';
  if (deployPassphrase && declaredFingerprint) {
    const actual = passphraseFingerprint(deployPassphrase);
    if (actual !== declaredFingerprint) {
      problems.push(
        `deployment output fingerprint mismatch: declared "${declaredFingerprint}", ` +
          `computed "${actual}"`,
      );
    }
  }

  // 2. Validate deployment contract addresses.
  const deployContracts = data.contracts ?? {};
  for (const key of CONTRACT_VARS) {
    const value = deployContracts[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !CONTRACT_ADDRESS_PATTERN.test(value)) {
      problems.push(`deployment output has malformed ${key}: "${String(value)}"`);
    }
  }

  // 3. Cross-check the component's passphrase against the deployment output.
  const envPassphrase = resolvePassphrase(env);
  if (deployPassphrase && envPassphrase && envPassphrase !== deployPassphrase) {
    problems.push(
      `network passphrase conflict: config has "${envPassphrase}", ` +
        `deployment output (${path.relative(ROOT, file)}) has "${deployPassphrase}"`,
    );
  }

  // 4. Cross-check contract addresses against the deployment output.
  for (const key of CONTRACT_VARS) {
    const deployValue = deployContracts[key];
    const envValue = resolveContractAddress(env, key);
    if (deployValue && envValue && deployValue !== envValue) {
      problems.push(
        `${key} conflict: config has "${envValue}", ` +
          `deployment output has "${deployValue}"`,
      );
    }
  }

  if (problems.length > 0) {
    return fail(
      'deployment-identity',
      `[${profile.toUpperCase()}] Configuration conflicts with deployment output ` +
        `(${path.relative(ROOT, file)}):\n  - ${problems.join('\n  - ')}`,
    );
  }

  return pass(
    'deployment-identity',
    `Configuration matches deployment output network identity (${data.network ?? 'unnamed'}) ` +
      'and contract addresses',
  );
}

// ── Per-component validation ──────────────────────────────────────────────────

function validateComponent(
  component: Component,
  profile: Profile,
  deployment: { file: string; data: DeploymentOutput } | null,
): ValidationResult[] {
=======
// ── Per-component validation ──────────────────────────────────────────────────

function validateComponent(component: Component, profile: Profile): ValidationResult[] {
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  const env = loadEnv(component, profile);

  const rules: Array<() => ValidationResult> = [
    () => ruleNoTestnetRpcInProduction(env, profile),
    () => ruleProductionPassphrase(env, profile),
    () => ruleContractAddresses(env, profile),
<<<<<<< HEAD
    () => ruleContractAddressFormat(env, profile),
    () => ruleNetworkContractCompatibility(env, profile),
    () => ruleDeploymentIdentityMatch(env, profile, deployment),
=======
    () => ruleNetworkContractCompatibility(env, profile),
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
    () => ruleNoSecretsInProfileFile(profile),
  ];

  return rules.map(fn => {
    try {
      return fn();
    } catch (err) {
      return fail('internal', `Validation rule threw: ${(err as Error).message}`);
    }
  });
}

// ── Runner ────────────────────────────────────────────────────────────────────

function run(): void {
  const { profile, components } = parseArgs();

  console.log(`CircleUp environment profile validation`);
  console.log(`Profile:    ${profile}`);
  console.log(`Components: ${components.join(', ')}\n`);

  // Check that the profile file exists (warn, not fail, for testnet)
  const profileFile = path.join(PROFILES_DIR, `${profile}.env`);
  if (!fs.existsSync(profileFile)) {
    const severity = profile === 'testnet' ? '[warn]' : '[error]';
    console.log(
      `  ${severity} profiles/${profile}.env not found. ` +
        'Create it from profiles/testnet.env as a template.\n',
    );
    if (profile !== 'testnet') {
      process.exit(1);
    }
  }

<<<<<<< HEAD
  const deployment = loadDeploymentOutput();
  if (deployment) {
    console.log(
      `Deployment output: ${path.relative(ROOT, deployment.file)} ` +
        `(network: ${deployment.data.network ?? 'unnamed'})\n`,
    );
  } else {
    console.log('Deployment output: none found — skipping deployment cross-check\n');
  }

=======
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
  let allPassed = true;

  for (const component of components) {
    console.log(`── ${component} ──`);
<<<<<<< HEAD
    const results = validateComponent(component, profile, deployment);
=======
    const results = validateComponent(component, profile);
>>>>>>> 8656d251e2c0c919f4390658b5586de751a526c7
    for (const r of results) {
      const icon = r.pass ? '✓' : '✗';
      const label = r.pass ? 'PASS' : 'FAIL';
      console.log(`  [${label}] ${icon} ${r.name}: ${r.message}`);
      if (!r.pass) allPassed = false;
    }
    console.log('');
  }

  if (allPassed) {
    console.log(`Profile "${profile}" is valid for: ${components.join(', ')}`);
    process.exit(0);
  } else {
    console.log(
      `Profile "${profile}" validation failed. ` +
        'Fix the issues above before deploying or starting services.',
    );
    process.exit(1);
  }
}

run();

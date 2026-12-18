import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";

const ROOT = path.resolve(__dirname, "..", "..");

function runDeploy(args: string[]) {
  return spawnSync(process.execPath, [
    "--require",
    "ts-node/register",
    path.join(ROOT, "scripts", "src", "deploy.ts"),
    ...args,
  ], {
    cwd: ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      TS_NODE_COMPILER_OPTIONS: '{"module":"CommonJS"}',
      NETWORK: "testnet",
      DEPLOYER_IDENTITY: "test-deployer",
      STELLAR_RPC_URL: "https://rpc-secret-marker.example",
      ADMIN_SECRET_KEY: "secret-marker",
    },
  });
}

for (const network of ["mainnet", "preview"]) {
  test(`deploy CLI rejects ${network} before any write, including skip-preflight`, () => {
    const result = runDeploy(["--network", network, "--skip-preflight"]);
    const output = `${result.stdout}\n${result.stderr}`;
    assert.notEqual(result.status, 0);
    assert.match(output, /testnet-only/i);
    assert.equal(output.includes("secret-marker"), false);
    assert.equal(output.includes("rpc-secret-marker"), false);
  });
}

function runSeed(args: string[], envOverrides: Record<string, string | undefined> = {}) {
  const env: Record<string, string | undefined> = {
    ...process.env,
    TS_NODE_COMPILER_OPTIONS: '{"module":"CommonJS"}',
    NETWORK: "testnet",
    STELLAR_RPC_URL: "https://rpc-secret-marker.example",
    ADMIN_SECRET_KEY: "secret-marker",
    ...envOverrides,
  };
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) {
      delete env[key];
    }
  }
  return spawnSync(process.execPath, [
    "--require",
    "ts-node/register",
    path.join(ROOT, "scripts", "src", "seed-demo.ts"),
    ...args,
  ], {
    cwd: ROOT,
    encoding: "utf8",
    env: env as NodeJS.ProcessEnv,
  });
}

function combinedOutput(result: ReturnType<typeof runSeed>) {
  return `${result.stdout}\n${result.stderr}`;
}

test("seed demo refuses unsupported networks before any write", () => {
  for (const network of ["mainnet", "public", "preview", "unknown"]) {
    const result = runSeed(["--network", network, "--dry-run"], {
      NETWORK: network,
    });
    const output = combinedOutput(result);
    assert.notEqual(result.status, 0, `expected failure for ${network}`);
    assert.match(output, /unsupported|not allowed|allowlist|testnet-only/i);
    assert.equal(output.includes("secret-marker"), false);
    assert.equal(output.includes("rpc-secret-marker"), false);
  }
});

test("seed demo has no mainnet fallback through default configuration", () => {
  const result = runSeed(["--dry-run"], {
    NETWORK: undefined,
    STELLAR_RPC_URL: undefined,
  });
  const output = combinedOutput(result);
  assert.notEqual(result.status, 0);
  assert.match(output, /network|testnet|required|allowlist/i);
  assert.equal(/mainnet|public/i.test(output), false);
});

test("seed demo dry-run reports planned actions without signing or broadcasting", () => {
  const result = runSeed(["--dry-run", "--network", "testnet"], {
    NETWORK: "testnet",
    DEMO_CIRCLE_ID: "demo-circle-123",
  });
  const output = combinedOutput(result);
  assert.equal(result.status, 0, output);
  assert.match(output, /dry[- ]run/i);
  assert.match(output, /planned|would|no transactions? (were )?(signed|broadcast|submitted)/i);
  assert.equal(/broadcast(ed)?\s*:/i.test(output), false);
  assert.equal(/signed\s*:/i.test(output), false);
  assert.equal(output.includes("secret-marker"), false);
});

test("seed demo requires explicit confirmation before creating contracts", () => {
  const result = runSeed(["--network", "testnet"], {
    NETWORK: "testnet",
    DEMO_CONFIRM: undefined,
    CONFIRM_DEMO_SEED: undefined,
  });
  const output = combinedOutput(result);
  assert.notEqual(result.status, 0);
  assert.match(output, /confirm|explicit|--yes|--confirm/i);
  assert.equal(output.includes("secret-marker"), false);
});

test("seed demo repeated execution is idempotent for an existing circle", () => {
  const first = runSeed(["--dry-run", "--network", "testnet"], {
    NETWORK: "testnet",
    DEMO_CIRCLE_ID: "demo-circle-existing",
  });
  const second = runSeed(["--dry-run", "--network", "testnet"], {
    NETWORK: "testnet",
    DEMO_CIRCLE_ID: "demo-circle-existing",
  });
  const firstOutput = combinedOutput(first);
  const secondOutput = combinedOutput(second);
  assert.equal(first.status, 0, firstOutput);
  assert.equal(second.status, 0, secondOutput);
  assert.match(secondOutput, /exists|already|skip|reuse|idempotent/i);
  assert.equal(/create.*circle/i.test(secondOutput) && /would create/i.test(secondOutput), false);
});

test("seed demo reports missing funding without broadcasting", () => {
  const result = runSeed(["--dry-run", "--network", "testnet"], {
    NETWORK: "testnet",
    DEMO_CIRCLE_ID: "demo-circle-unfunded",
    DEMO_FUNDING_BALANCE: "0",
  });
  const output = combinedOutput(result);
  assert.notEqual(result.status, 0);
  assert.match(output, /fund|balance|insufficient/i);
  assert.equal(/broadcast(ed)?\s*:/i.test(output), false);
});

test("seed demo surfaces wallet denial without retrying or broadcasting", () => {
  const result = runSeed(["--network", "testnet", "--confirm"], {
    NETWORK: "testnet",
    DEMO_CIRCLE_ID: "demo-circle-denied",
    DEMO_WALLET_DENIED: "1",
  });
  const output = combinedOutput(result);
  assert.notEqual(result.status, 0);
  assert.match(output, /denied|rejected|declined|wallet/i);
  assert.equal(/broadcast(ed)?\s*:/i.test(output), false);
  assert.equal(output.includes("secret-marker"), false);
});
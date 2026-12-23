import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { validateManifest, writeManifest, type ManifestInput } from "./deployment-manifest";

const ARTIFACT_CONTENT: Record<string, Buffer> = {
  "reputation.wasm": Buffer.from("deterministic-reputation-wasm"),
  "circle_factory.wasm": Buffer.from("deterministic-factory-wasm"),
  "circle.wasm": Buffer.from("deterministic-circle-wasm"),
};

function artifactHash(name: string): string {
  return crypto.createHash("sha256").update(ARTIFACT_CONTENT[name]).digest("hex");
}

const input: ManifestInput = {
  network: "testnet",
  deployerPublicKey: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
  rustToolchain: "1.81.0",
  sorobanSdkVersion: "21.7.7",
  gitCommit: "1".repeat(40),
  reputation: {
    contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
    wasmHash: artifactHash("reputation.wasm"),
    deployTxHash: "a".repeat(64),
    deployedAtLedger: 10,
  },
  circleFactory: {
    contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHK3M",
    wasmHash: artifactHash("circle_factory.wasm"),
    deployTxHash: "b".repeat(64),
    deployedAtLedger: 11,
  },
  circlWasmHash: artifactHash("circle.wasm"),
  usdc: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
};

function inTempDirectory(run: (directory: string) => void): void {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "circleup-manifest-"));
  try {
    run(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function createArtifacts(directory: string): string {
  const wasmDirectory = path.join(directory, "wasm");
  fs.mkdirSync(wasmDirectory);
  for (const [name, content] of Object.entries(ARTIFACT_CONTENT)) {
    fs.writeFileSync(path.join(wasmDirectory, name), content);
  }
  return wasmDirectory;
}

function createManifest(directory: string): { manifestPath: string; wasmDirectory: string } {
  const manifestPath = path.join(directory, "manifest.json");
  const wasmDirectory = createArtifacts(directory);
  writeManifest(input, manifestPath);
  return { manifestPath, wasmDirectory };
}

function readManifest(manifestPath: string): Record<string, any> {
  return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
}

function writeRawManifest(manifestPath: string, manifest: Record<string, any>): void {
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

test("writes a versioned deployment record bound to the source revision and built WASM", () => {
  inTempDirectory((directory) => {
    const { manifestPath, wasmDirectory } = createManifest(directory);
    const manifest = readManifest(manifestPath);
    const manifestBefore = fs.readFileSync(manifestPath);
    const artifactBefore = Object.fromEntries(
      Object.keys(ARTIFACT_CONTENT).map((name) => [
        name,
        fs.readFileSync(path.join(wasmDirectory, name)),
      ]),
    );

    assert.equal(manifest.manifestVersion, "3");
    assert.equal(manifest.build.gitCommit, input.gitCommit);
    assert.equal(
      validateManifest(manifestPath, "testnet", wasmDirectory).ok,
      true,
    );
    assert.deepEqual(fs.readFileSync(manifestPath), manifestBefore);
    for (const [name, content] of Object.entries(artifactBefore)) {
      assert.deepEqual(fs.readFileSync(path.join(wasmDirectory, name)), content);
    }
  });
});

test("rejects a missing artifact hash in a malformed manifest", () => {
  inTempDirectory((directory) => {
    const { manifestPath, wasmDirectory } = createManifest(directory);
    const manifest = readManifest(manifestPath);
    delete manifest.contracts.circleFactory.wasmHash;
    writeRawManifest(manifestPath, manifest);

    const result = validateManifest(manifestPath, "testnet", wasmDirectory);
    assert.equal(result.ok, false);
    assert.match(result.errors.join("\n"), /contracts\.circleFactory\.wasmHash/i);
  });
});

test("rejects a stale declared hash when a local WASM differs", () => {
  inTempDirectory((directory) => {
    const { manifestPath, wasmDirectory } = createManifest(directory);
    fs.writeFileSync(path.join(wasmDirectory, "reputation.wasm"), "different build output");

    const result = validateManifest(manifestPath, "testnet", wasmDirectory);
    assert.equal(result.ok, false);
    assert.match(result.errors.join("\n"), /artifact hash mismatch.*reputation\.wasm/is);
  });
});

test("rejects missing local WASM outputs", () => {
  inTempDirectory((directory) => {
    const { manifestPath, wasmDirectory } = createManifest(directory);
    fs.rmSync(path.join(wasmDirectory, "circle.wasm"));

    const result = validateManifest(manifestPath, "testnet", wasmDirectory);
    assert.equal(result.ok, false);
    assert.match(result.errors.join("\n"), /required contract artifact is missing.*circle\.wasm/i);
  });
});

test("rejects an inconsistent network identity", () => {
  inTempDirectory((directory) => {
    const { manifestPath, wasmDirectory } = createManifest(directory);
    const result = validateManifest(manifestPath, "mainnet", wasmDirectory);

    assert.equal(result.ok, false);
    assert.match(result.errors.join("\n"), /network mismatch/i);
  });
});

test("rejects malformed source revisions", () => {
  inTempDirectory((directory) => {
    const manifestPath = path.join(directory, "manifest.json");
    assert.throws(
      () => writeManifest({ ...input, gitCommit: "short" }, manifestPath),
      /gitCommit must be a full/i,
    );
  });
});

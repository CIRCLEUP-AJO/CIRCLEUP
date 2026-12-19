# Reproducible Builds

This document describes how to verify CircleUp build artifacts from a clean
checkout without deployment credentials or live network access. It covers both
the Soroban WASM contracts and the npm workspace packages (SDK, indexer, app).

Reproducibility CI is automated in
[`.github/workflows/reproducibility.yml`](../.github/workflows/reproducibility.yml).
This document explains what that workflow does and how to replicate it locally.

---

## Prerequisites

### Rust toolchain (contracts only)

The pinned toolchain is declared in `contracts/rust-toolchain.toml`:

```
channel  = "1.81.0"
targets  = ["wasm32-unknown-unknown"]
components = ["rustfmt", "clippy"]
```

Install [rustup](https://rustup.rs/), then from the `contracts/` directory run:

```sh
rustup show          # triggers auto-install of the pinned toolchain
rustup show active-toolchain
```

The active toolchain must match `1.81.0`. Do not set `RUSTUP_TOOLCHAIN` or use
`cargo +<other>` — overriding the toolchain locally will produce different WASM
bytes and cause the hash check to fail.

### Node.js and npm (npm workspace packages)

Required Node range: `>=18.18.0 <19 || >=22 <23 || >=24 <25`  
Required npm range: `>=9 <12`  
Declared package manager: `npm@11.16.0`

The CI matrix exercises Node 18, 22, and 24. Use one of these versions for
local verification. Use `node --version` and `npm --version` to confirm.

### No deployment credentials needed

Reproducibility verification requires no wallet keys, no `STELLAR_RPC_URL`
pointed at a live network, and no deployment environment variables. The checks
only rebuild and hash artifacts; they never submit transactions.

---

## Verifying Soroban WASM artifacts

### What determines artifact bytes

Every byte in a WASM artifact is fully determined by:

1. The Rust toolchain version (`contracts/rust-toolchain.toml` → `1.81.0`)
2. The `soroban-sdk` version (`contracts/Cargo.toml` → `29.0.1`)
3. The release profile flags (`opt-level = "z"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`)
4. The contract source code and all transitive dependencies, locked in `contracts/Cargo.lock`

Changing any of these inputs changes the output hashes.

### Step-by-step verification

```sh
# 1. Start from a clean checkout (no uncommitted source changes, no cached target/)
git stash    # or verify git status is clean

# 2. Navigate to the contracts workspace
cd contracts

# 3. Confirm the active toolchain matches the pin
rustup show active-toolchain
# Expected output starts with: 1.81.0-...

# 4. First build
cargo build --release --target wasm32-unknown-unknown

# 5. Record first-pass hashes
mkdir -p ../.repro/first-pass
cp target/wasm32-unknown-unknown/release/*.wasm ../.repro/first-pass/
(cd ../.repro/first-pass && sha256sum *.wasm | sort -k2 > ../first-pass.sha256)
cat ../.repro/first-pass.sha256

# 6. Clean and rebuild (second pass)
cargo clean
cargo build --release --target wasm32-unknown-unknown

mkdir -p ../.repro/second-pass
cp target/wasm32-unknown-unknown/release/*.wasm ../.repro/second-pass/
(cd ../.repro/second-pass && sha256sum *.wasm | sort -k2 > ../second-pass.sha256)

# 7. Confirm both passes are identical
diff ../.repro/first-pass.sha256 ../.repro/second-pass.sha256
# No output = identical. Any diff = nondeterminism, see below.

# 8. Compare against the reviewed expected hashes
cd ..
npx ts-node scripts/src/check-artifact-hashes.ts
# Passes when hashes match contracts/expected-hashes.json.
# Fails with a clear diff when any artifact has drifted.
```

### Updating expected hashes after a source or toolchain change

```sh
# After changing contract source, Cargo.toml deps, or rust-toolchain.toml:
cd contracts
cargo build --release --target wasm32-unknown-unknown
cd ..
npm run hash-artifacts --workspace=scripts
# Regenerates contracts/expected-hashes.json.
# Commit rust-toolchain.toml + expected-hashes.json together in the same PR.
```

---

## Verifying npm workspace packages

### Lockfile integrity

The root `package-lock.json` is the single source of truth. Nested lockfiles
inside individual workspace directories are rejected by CI. Verify the lockfile
is consistent with all workspace `package.json` manifests:

```sh
# From the repository root
npm ci               # installs exactly what the lockfile specifies
npm run ci:verify    # checks lockfile consistency and rejects nested lockfiles
```

If `npm ci` modifies `package-lock.json`, the lockfile is stale. Regenerate it
with `npm install` and commit the result.

### Building each package from source

```sh
# From the repository root (installs once, all workspaces share node_modules)
npm ci

# SDK
npm run build --workspace=sdk
npm test --workspace=sdk

# Indexer (TypeScript → dist/)
npm run build --workspace=indexer
npm test --workspace=indexer

# App (Next.js production build — requires the contract address env vars to be
# set; for hash-only verification, empty strings are acceptable)
NEXT_PUBLIC_CIRCLE_FACTORY_ADDRESS="" \
NEXT_PUBLIC_REPUTATION_ADDRESS="" \
NEXT_PUBLIC_USDC_ADDRESS="" \
npm run build --workspace=app
```

### Confirming no toolchain drift in CI

The CI `workspace-lockfile` job runs `npm ci --workspaces` and verifies that
the lockfile is unchanged post-install. If a workspace `package.json` has been
edited without regenerating the root lockfile, this job fails. Run
`npm install` from the root to resync, then commit.

---

## Common causes of nondeterminism

### WASM artifacts

| Cause | Symptom | Fix |
|---|---|---|
| Wrong Rust toolchain | Different hashes on second build, or mismatch vs expected-hashes.json | Run `rustup show` and confirm `1.81.0` is active |
| `RUSTUP_TOOLCHAIN` env override | Toolchain validation step fails | Unset `RUSTUP_TOOLCHAIN`; let rust-toolchain.toml govern |
| `codegen-units > 1` | WASM bytes differ across machines | The release profile pins `codegen-units = 1`; never override |
| `lto = false` | Different optimization passes per machine | The release profile pins `lto = true`; never override |
| Uncommitted source changes | First pass matches second pass but not expected-hashes.json | Run `git stash` before verifying; commit source changes and regenerate hashes together |
| Stale `Cargo.lock` | Dependency versions differ from what CI uses | Run `cargo update` only deliberately; commit `Cargo.lock` |
| Incremental compilation artefacts in `target/` | First and second pass differ | Run `cargo clean` before each pass; the CI workflow does this explicitly |
| New soroban-sdk patch release on crates.io | Hashes change unexpectedly after `cargo update` | Pin to an exact version in `Cargo.toml`, not a range |

### npm workspace packages

| Cause | Symptom | Fix |
|---|---|---|
| Wrong Node.js version | Build output differs or type errors appear | Use a supported version (18, 22, or 24) |
| Stale `package-lock.json` | `npm ci` modifies the lockfile | Run `npm install` from the root and commit the updated lockfile |
| Nested `package-lock.json` in a workspace | CI rejects the lockfile | Delete the nested file; only the root lockfile is used |
| `node_modules` cache from a different Node version | Type-check or build errors | Delete `node_modules` and run `npm ci` |
| TypeScript version drift | Compiler errors or changed `.d.ts` output | The root `devDependencies` pins TypeScript; check `npm ls typescript` |

---

## Investigating a hash mismatch safely

1. **Identify which artifact changed.** The `check-artifact-hashes.ts` script
   prints the expected vs actual hash for each file. Only the changed artifact
   needs investigation.

2. **Confirm the toolchain.** Run `rustc --version` and compare to `contracts/rust-toolchain.toml`.
   A toolchain mismatch is the most common cause and is fixed by running
   `rustup show` from `contracts/`.

3. **Check for source changes.** Run `git status` and `git diff contracts/`.
   Uncommitted changes produce different WASM bytes. Stash or commit them, then rebuild.

4. **Check `Cargo.lock`.** Run `git diff contracts/Cargo.lock`. An unreviewed
   dependency update changes artifact bytes. Revert with `git checkout contracts/Cargo.lock`
   if the update was unintentional.

5. **Isolate first vs second pass.** If the two build passes differ from each
   other (but not from expected-hashes.json), the nondeterminism is in the
   compiler rather than the source. This is unusual with the current pinned
   profile; file an issue with the `rustc --version` output and both hash files.

6. **Never update expected-hashes.json without reviewing the diff.** The hash
   file is the reviewed record of what this commit produces. Update it only
   intentionally after understanding why the bytes changed.

---

## Relationship to CI

The `.github/workflows/reproducibility.yml` workflow:

- Builds the WASM artifacts twice from a clean state using the pinned toolchain
- Compares first-pass vs second-pass SHA-256 hashes (must be identical)
- Verifies both against `contracts/expected-hashes.json` (must match the reviewed record)
- Generates `contracts/provenance.json` with toolchain evidence
- Uploads the WASM files, hash files, and provenance as release artifacts

The workflow runs on every push or pull request that touches `contracts/**`.
It never deploys contracts or submits transactions.

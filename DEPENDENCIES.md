# Runtime Dependencies

A quick-audit view of each workspace's key runtime dependencies and their
current pinned major version. Run `npm outdated --workspaces` for the full
report.

## sdk (`@circleup/sdk`)

| Package | Major | Purpose |
|---------|-------|---------|
| `@stellar/stellar-sdk` | 17 | Stellar / Soroban RPC client, XDR, contract invocation |

## indexer (`@circleup/indexer`)

| Package | Major | Purpose |
|---------|-------|---------|
| `@stellar/stellar-sdk` | 17 | Soroban event polling, XDR decoding |
| `cors` | 2 | CORS middleware for Express |
| `dotenv` | 18 | Environment variable loading |
| `express` | 5 | REST API server |
| `express-rate-limit` | 8 | Per-route rate limiting |
| `pg` | 8 | PostgreSQL client / connection pool |
| `pino` | 9 | Structured JSON logging |

## app (`@circleup/app`)

| Package | Major | Purpose |
|---------|-------|---------|
| `@circleup/sdk` | 0.1 | SDK client (workspace dep) |
| `@stellar/stellar-sdk` | 17 | Wallet integration, contract calls |
| `@stellar/freighter-api` | 6 | Freighter wallet browser extension |
| `clsx` | 2 | Conditional className composition |
| `lucide-react` | 1 | Icon set |
| `next` | 16 | Next.js App Router (React 18/19) |
| `react` | 18 | UI runtime |
| `react-dom` | 19 | DOM rendering |

## scripts (`@circleup/scripts`)

| Package | Major | Purpose |
|---------|-------|---------|
| `@stellar/stellar-sdk` | 17 | Contract deployment, testnet seeding |
| `dotenv` | 18 | Environment loading for deploy scripts |
| `ts-node` | 10 | TypeScript execution for CLI scripts |

## Root

The root `package.json` has no direct runtime dependencies — it is a
workspace-only manifest that delegates to the four workspaces above.
The only root devDependency is `typescript`.

## Dependency Boundaries

The four workspaces have different runtime environments and trust boundaries.
Keep dependencies flowing in the directions below so that browser bundles never
pull in server-only code and contract tooling never pulls in frontend
libraries.

### Intended dependency graph

| From | To | Allowed? | Notes |
|------|----|----------|-------|
| `app` (`@circleup/app`) | `sdk` (`@circleup/sdk`) | Yes — runtime | Browser-safe SDK client |
| `indexer` (`@circleup/indexer`) | `sdk` (`@circleup/sdk`) | Yes — **type-only** | Shared types/XDR shapes only; no runtime import |
| `scripts` (`@circleup/scripts`) | `sdk` (`@circleup/sdk`) | Yes — **type-only** | Shared types only; no runtime import |
| `app` | `indexer` | **No** | Server-only DB/Express code must not reach the browser |
| `indexer` | `app` | **No** | No frontend/React dependencies in the server |
| `scripts` | `app` | **No** | No frontend/React dependencies in CLI tooling |
| `app` | `scripts` | **No** | Deploy/seed tooling is not browser-safe |
| `indexer` | `scripts` | **No** | Keep server and CLI tooling decoupled |
| `scripts` | `indexer` | **No** | Keep CLI tooling and server decoupled |

### Type-only vs. runtime imports

- A **runtime import** (`import { x } from '@circleup/...'`, `require(...)`,
  or a value re-export) creates real coupling: it is bundled and executed in
  the importing workspace's environment.
- A **type-only import** (`import type { X } from '@circleup/...'`, or an
  inline `import { type X }`) is erased at compile time and creates no runtime
  coupling. Type-only imports from `sdk` are permitted in `indexer` and
  `scripts`; runtime imports from `sdk` are not.
- `app` may import `sdk` at runtime, but should still prefer `import type` for
  purely type-level usage to keep bundles small.

### Automated check

`scripts/check-boundaries.ts` (run via `npm run check:boundaries`, and in CI)
scans workspace source files for cross-package imports and fails on any
prohibited edge listed above. Type-only imports are detected and reported
separately from runtime imports so the distinction stays visible.

### Requesting an exception

Exceptions must be explicit, narrow, and reviewable:

1. Add an entry to the `EXCEPTIONS` list in `scripts/check-boundaries.ts`
   naming the exact `from` workspace, `to` workspace, import kind
   (`runtime` or `type`), and a `reason`.
2. Keep the entry as narrow as possible — prefer a single file path or symbol
   over a whole-package allowance.
3. Open a PR containing the exception entry and a short justification
   (why the dependency is safe in that runtime environment, and what would
   remove the need for it). Exceptions are reviewed like any other code change
   and should be revisited/removed when no longer needed.

## Auditing

```bash
# Check for outdated packages across all workspaces
npm outdated --workspaces

# Audit for known vulnerabilities
npm audit --omit=dev --audit-level=high

# Rust dependency audit
cd contracts && cargo audit

# Rust license + advisory policy
cd contracts && cargo deny check licenses advisories
```

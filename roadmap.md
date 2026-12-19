# CircleUp Roadmap

This document groups the 125 proposals in [issues.md](./issues.md) by system area,
identifies genuine prerequisites between them, and distinguishes work that is
ready to implement from work that requires a protocol or product decision first.

Each item links back to its numbered entry in issues.md. This roadmap does not
assign priorities, delivery dates, or approval — those decisions belong to the
team. Status is maintained by updating issues.md; this document only describes
grouping and sequencing.

---

## How to read this document

**Ready** — The scope, affected files, and acceptance criteria in issues.md are
clear enough to begin implementation without resolving an open question first.

**Exploratory** — The item requires a protocol or product decision before the
implementation approach is known. The decision needed is stated inline.

**Prerequisite noted** — Where one item genuinely blocks another (e.g. a
contract event must exist before the indexer can consume it), that dependency is
called out. Where no dependency is stated, items in the same group can be
tackled in any order.

---

## 1. Contracts

The three Soroban contracts (circle_factory, circle, reputation) are the
protocol layer. Changes here affect WASM artifact hashes and require a full
test+reproducibility pass before deployment.

### 1a. circle_factory

| # | Title | Status |
|---|---|---|
| [73](./issues.md#issue-73-add-explicit-auth-and-init-guards-in-circle_factory-initialize) | Add explicit auth and init guards in `initialize` | Ready |
| [74](./issues.md#issue-74-review-create_circle-salt-generation-to-avoid-collisions) | Review `create_circle` salt generation to avoid collisions | Ready |
| [75](./issues.md#issue-75-add-validation-for-member-duplicates-in-create_circle) | Add validation for member duplicates in `create_circle` | Ready |
| [76](./issues.md#issue-76-document-event-payload-shapes-emitted-by-circle_factory) | Document event payload shapes emitted by circle_factory | Ready |
| [77](./issues.md#issue-77-add-a-getter-to-fetch-factory-admin-and-usdc-token-from-on-chain-state) | Add getter for factory admin and USDC token | Ready |
| [107](./issues.md#issue-107-audit-factorycircle_created-event-parameters-for-compatibility-with-the-indexer) | Audit `factory.circle_created` event parameters for indexer compatibility | **Prerequisite for #50, #56** |

### 1b. circle

| # | Title | Status |
|---|---|---|
| [78](./issues.md#issue-78-add-on-chain-validation-for-round_deadline_ledgers-minimums-and-maximums) | On-chain validation for `round_deadline_ledgers` bounds | Ready |
| [79](./issues.md#issue-79-add-a-dedicated-close-authorization-rule-and-collateral-release-audit) | Dedicated close authorization rule and collateral release audit | Ready |
| [80](./issues.md#issue-80-clarify-cancelled-status-semantics-and-add-explicit-supported-path) | Clarify Cancelled status semantics | Exploratory — decision needed: which actor(s) may cancel and under what conditions |
| [81](./issues.md#issue-81-protect-join-from-duplicate-member-collateral-transfer-in-edge-cases) | Protect `join` from duplicate collateral transfer | Ready |
| [82](./issues.md#issue-82-add-explicit-active-status-transition-only-after-all-members-have-joined) | Active transition only after all members joined | Ready |
| [83](./issues.md#issue-83-ensure-contribute-rejects-contributions-after-deadline-and-before-payout) | `contribute` rejects after deadline / before payout | Ready |
| [84](./issues.md#issue-84-improve-mark_default-to-only-flag-members-who-missed-the-current-round) | `mark_default` flags only current-round non-contributors | Ready |
| [86](./issues.md#issue-86-add-contract-level-invariants-to-prevent-pot-overpayment-or-underpayment) | Contract-level pot overpayment/underpayment invariants | Ready |
| [87](./issues.md#issue-87-make-penalty-reduction-and-collateral-release-arithmetic-explicit) | Make penalty reduction and collateral release arithmetic explicit | Ready |
| [88](./issues.md#issue-88-add-a-query-to-read-member-collateral-and-default-count-from-the-contract) | Query for member collateral and default count | **Prerequisite for #117** |
| [89](./issues.md#issue-89-verify-the-circle-contract-handles-maximum-member-list-sizes-safely) | Verify contract handles maximum member list sizes | Ready |
| [96](./issues.md#issue-96-remove-unwrap-calls-where-contract-logic-can-return-graceful-errors) | Remove `unwrap()` calls; return graceful errors | Ready |
| [97](./issues.md#issue-97-add-a-fallback-for-missing-config-state-rather-than-panicking) | Fallback for missing Config state (no panic) | Ready |
| [98](./issues.md#issue-98-add-on-chain-audit-event-for-circleclosed-and-circlecancelled) | On-chain audit event for `circle.closed` and `circle.cancelled` | **Prerequisite for indexer #52 audit row** |
| [99](./issues.md#issue-99-ensure-get_current_round-returns-a-stable-state-when-the-contract-is-not-active) | `get_current_round` stable when not Active | **Prerequisite for SDK #117** |
| [100](./issues.md#issue-100-add-event-emission-for-every-state-transition-including-join-and-completion) | Event emission for every state transition | **Prerequisite for indexer #50, #64** |
| [102](./issues.md#issue-102-add-safe-token-transfer-failure-handling-for-usdc-transfers) | Safe token transfer failure handling | Ready |
| [103](./issues.md#issue-103-add-an-initialize-guard-on-the-circle-contract-to-protect-reentrancy) | Initialize guard against reentrancy | Ready |
| [104](./issues.md#issue-104-add-explicit-checks-for-round_amount-overflow-and-signed-integer-bounds) | `round_amount` overflow and signed integer bounds | Ready |
| [106](./issues.md#issue-106-add-a-contract-level-helper-to-compute-the-current-pot-amount) | Contract-level helper to compute current pot | Ready |
| [108](./issues.md#issue-108-add-a-contract-event-for-circlejoined-with-the-joining-member-and-order) | Contract event for `circle.joined` with member and order | **Prerequisite for indexer #51** |
| [111](./issues.md#issue-111-use-consts-for-penalty-basis-points-and-round-deadlines-in-contract-code) | Use consts for penalty basis points and round deadlines | Ready |

### 1c. reputation

| # | Title | Status |
|---|---|---|
| [93](./issues.md#issue-93-add-authorized-caller-checks-to-reputationincrement-and-document-them) | Authorized caller checks for `reputation.increment` | Exploratory — decision needed: which contracts are trusted callers |
| [94](./issues.md#issue-94-improve-reputation-contract-event-naming-and-total-score-semantics) | Improve reputation event naming and score semantics | Exploratory — decision needed: cumulative vs per-round score definition |
| [105](./issues.md#issue-105-add-reputation-contract-initialization-test-and-admin-auth-test) | Reputation contract initialization and admin auth tests | Ready (depends on #93 if auth model changes) |

### 1d. Cross-contract and event shape

| # | Title | Status |
|---|---|---|
| [95](./issues.md#issue-95-add-namespace-consistency-to-contract-event-symbols) | Namespace consistency for contract event symbols | Exploratory — decision needed: stable event symbol schema that the indexer can version-detect |
| [109](./issues.md#issue-109-document-contract-invariants-and-public-api-in-readme-or-separate-docs) | Document contract invariants and public API | Ready |
| [112](./issues.md#issue-112-add-blockchain-gas-and-storage-estimation-guidance-to-contract-docs) | Gas and storage estimation guidance | Ready |

### 1e. Contract tests

| # | Title | Status |
|---|---|---|
| [85](./issues.md#issue-85-add-test-coverage-for-payout-when-only-one-member-remains) | Test coverage: payout when one member remains | Ready |
| [90](./issues.md#issue-90-add-tests-for-contract-initialization-with-minimal-valid-input) | Tests: initialization with minimal valid input | Ready |
| [91](./issues.md#issue-91-add-tests-for-mark_default-immediately-after-deadline-boundary) | Tests: `mark_default` immediately after deadline | Ready |
| [92](./issues.md#issue-92-add-tests-for-close-after-completion-and-after-cancellation) | Tests: `close` after completion and cancellation | Ready (depends on #80 for Cancelled semantics) |
| [101](./issues.md#issue-101-add-contract-tests-for-invalid-join-order-and-address-mismatches) | Tests: invalid join order and address mismatches | Ready |
| [110](./issues.md#issue-110-add-type-safe-wrapper-methods-in-contract-tests-to-reduce-repetitive-setup) | Type-safe wrapper methods in contract tests | Ready |

---

## 2. SDK

The SDK (`sdk/`) sits between the contracts and the app. Changes here are
semver-sensitive: a type or API change must be reflected in both the app and the
indexer client before merging.

| # | Title | Status | Notes |
|---|---|---|---|
| [42](./issues.md#issue-42-add-typed-shared-definitions-for-circle-api-models) | Typed shared definitions for circle API models | Ready | **Prerequisite for #3, #114** |
| [113](./issues.md#issue-113-add-improved-error-propagation-in-sdk-transaction-methods) | Improved error propagation in transaction methods | Ready | |
| [114](./issues.md#issue-114-replace-raw-any-returns-from-simulateandread-with-typed-read-only-results) | Replace `any` returns from `simulateAndRead` | Ready | Depends on #42 |
| [115](./issues.md#issue-115-add-retry-configuration-and-backoff-to-sdk-tx-polling-loops) | Retry configuration and backoff for tx polling | Ready | |
| [116](./issues.md#issue-116-add-helper-methods-for-contract-argument-construction) | Helper methods for contract argument construction | Ready | |
| [117](./issues.md#issue-117-add-typed-wrappers-for-getconfig-getstatus-and-getcurrentround) | Typed wrappers for `getConfig`, `getStatus`, `getCurrentRound` | Ready | Depends on contracts #88, #99 |
| [118](./issues.md#issue-118-add-network-configuration-helpers-for-testnet-and-mainnet-constants) | Network configuration helpers (testnet/mainnet) | Ready | |
| [119](./issues.md#issue-119-add-a-shared-export-for-stroopstousdc-and-usdctostroops-in-sdk) | Shared export for stroop/USDC conversions | **Prerequisite for app #4, #22** | |
| [120](./issues.md#issue-120-add-input-validation-for-sdk-configuration-object-and-contract-addresses) | Input validation for SDK config and contract addresses | Ready | |
| [121](./issues.md#issue-121-add-a-getfullstate-helper-that-returns-cached-circle-state-if-available) | `getFullState` with cached circle state | Ready | |
| [122](./issues.md#issue-122-add-docs-and-examples-for-using-the-sdk-in-the-repo-readme) | SDK docs and examples in README | Ready | |
| [123](./issues.md#issue-123-add-a-typed-txresult-union-or-result-object-for-success-and-failure) | Typed `TxResult` union for success/failure | Ready | **Prerequisite for app #8, #31** |
| [124](./issues.md#issue-124-add-a-dedicated-circleclient-method-for-hascontributed-with-clearer-semantics) | Dedicated `hasContributed` method with clear semantics | Ready | |
| [125](./issues.md#issue-125-add-a-helper-to-fetch-replicated-indexer-data-from-the-sdk-where-contracts-cannot) | Helper to fetch replicated indexer data from SDK | Exploratory — decision needed: which data lives in indexer vs contract |

---

## 3. Indexer

The indexer (`indexer/`) polls Soroban RPC and writes to Postgres. Its REST API
is consumed by the app. Changes to event handling depend on the contract event
shapes being stable (see contracts section above).

### 3a. Poll loop and reliability

| # | Title | Status | Notes |
|---|---|---|---|
| [50](./issues.md#issue-50-harden-indexer-event-loop-against-missing-or-malformed-event-topics) | Harden event loop against malformed topics | Ready | Depends on contracts #100 for complete event set |
| [51](./issues.md#issue-51-prevent-duplicate-ingestion-of-the-same-event-on-restart) | Prevent duplicate ingestion on restart | Ready | |
| [52](./issues.md#issue-52-add-transaction-boundaries-around-indexer-writes) | Transaction boundaries around indexer writes | Ready | |
| [53](./issues.md#issue-53-add-postgres-connection-retry-logic-in-pool-initialization) | Postgres connection retry at pool initialization | Ready | |
| [54](./issues.md#issue-54-add-startup-validation-of-required-env-vars-in-indexer) | Startup validation of required env vars | Ready | |
| [55](./issues.md#issue-55-support-custom-event-poll-interval-and-event-limit-via-env-vars) | Configurable poll interval and event limit | Ready | |
| [64](./issues.md#issue-64-record-indexer-event-processing-latency-and-error-counts-in-logs) | Record event processing latency and error counts | Ready | |
| [71](./issues.md#issue-71-add-graceful-shutdown-handling-for-the-indexer-event-poller) | Graceful shutdown for event poller | Ready | |
| [72](./issues.md#issue-72-add-more-robust-retry-on-transient-soroban-rpc-failures) | Robust retry on transient Soroban RPC failures | Ready | |

### 3b. Database

| # | Title | Status | Notes |
|---|---|---|---|
| [56](./issues.md#issue-56-add-missing-usdc_address-reference-or-remove-dead-config-usage) | Resolve dead `USDC_ADDRESS` config usage | Ready | |
| [61](./issues.md#issue-61-add-schema-versioning-and-migration-status-outputs) | Schema versioning and migration status output | Ready | |
| [62](./issues.md#issue-62-add-db-indexes-for-frequent-query-fields-and-verify-explain-plans) | DB indexes and explain plan verification | Ready | |
| [67](./issues.md#issue-67-add-typed-query-helper-return-values-instead-of-any-in-poolts) | Typed query helper returns in `pool.ts` | Ready | |

### 3c. REST API

| # | Title | Status | Notes |
|---|---|---|---|
| [45](./issues.md#issue-45-add-pagination-and-sorting-support-to-circles-api) | Pagination and sorting for `GET /circles` | **Prerequisite for app #1, filter/page work** | |
| [46](./issues.md#issue-46-add-status-filtering-to-circles-list-endpoint) | Status filtering for circles list | Depends on #45 | |
| [47](./issues.md#issue-47-add-a-summary-endpoint-for-activecomplete-circle-counts) | Summary endpoint for active/completed counts | Ready | |
| [48](./issues.md#issue-48-improve-health-endpoint-to-include-database-and-rpc-status) | Health endpoint: database and RPC status | Ready | |
| [49](./issues.md#issue-49-add-request-logging-and-structured-errors-to-indexer-api) | Request logging and structured errors | Ready | |
| [57](./issues.md#issue-57-add-query-parameter-support-for-member-based-reputation-endpoint-filtering) | Member-based reputation endpoint filtering | Ready | |
| [58](./issues.md#issue-58-improve-circlesaddressrounds-endpoint-to-include-round-status) | `GET /circles/:address/rounds` round status | Ready | |
| [59](./issues.md#issue-59-ensure-circlesaddressmembers-returns-consistent-totals-on-empty-contributions) | Members endpoint consistent totals with no contributions | Ready | |
| [60](./issues.md#issue-60-add-an-indexer-state-audit-query-that-returns-last-ledger-and-event-counts) | Indexer state audit: last ledger and event counts | Ready | |
| [63](./issues.md#issue-63-add-api-rate-limiting-or-cors-origin-validation-for-the-indexer) | Rate limiting or CORS origin validation | Exploratory — decision needed: allowed origins and rate-limit policy |
| [65](./issues.md#issue-65-add-a-safe-fallback-for-an-empty-circle-address-in-the-api-routes) | Safe fallback for empty circle address in routes | Ready | |
| [66](./issues.md#issue-66-improve-error-messages-for-missing-circle-or-reputation-rows) | Better error messages for missing rows | Ready | |
| [68](./issues.md#issue-68-add-a-dedicated-endpoint-to-fetch-all-members-for-a-circle) | Dedicated endpoint to fetch all members | Ready | |
| [69](./issues.md#issue-69-add-better-grouping-for-contributionsdefaultspayouts-by-round) | Group contributions/defaults/payouts by round | Ready | |
| [70](./issues.md#issue-70-add-a-read-only-api-to-retrieve-member-specific-contribution-history) | Member-specific contribution history endpoint | Ready | |

---

## 4. App

The app (`app/`) is a Next.js frontend. App issues have no contract or indexer
prerequisites unless noted; they can proceed in parallel with backend work as
long as the indexer API endpoints they consume exist.

### 4a. Homepage and circle list

| # | Title | Status | Notes |
|---|---|---|---|
| [1](./issues.md#issue-1-improve-homepage-circle-list-error-handling) | Improve homepage circle list error handling | Ready | |
| [2](./issues.md#issue-2-add-loading-state-to-homepage-while-circles-load) | Loading state while circles load | Ready | |
| [3](./issues.md#issue-3-replace-any-with-typed-circle-data-on-homepage-and-card-components) | Replace `any` with typed circle data | Ready — depends on SDK #42 |
| [33](./issues.md#issue-33-improve-status-chip-text-and-semantics-on-circle-cards) | Status chip text and semantics | Ready | |
| [34](./issues.md#issue-34-add-screen-reader-announcements-for-status-chips-and-round-progress) | Screen-reader announcements for status chips | Ready | |
| [35](./issues.md#issue-35-make-homepage-hero-copy-and-cta-more-actionable) | Homepage hero copy and CTA | Ready | |
| [36](./issues.md#issue-36-add-a-dedicated-section-for-protocol-guarantees-in-homepage-content) | Protocol guarantees section in homepage | Ready | |
| [41](./issues.md#issue-41-add-page-level-performance-improvements-for-circle-list-rendering) | Page-level performance for circle list | Ready | |

### 4b. Filter, pagination, and URL state

| # | Title | Status | Notes |
|---|---|---|---|
| [45](./issues.md#issue-45-add-pagination-and-sorting-support-to-circles-api)* | *(indexer #45 — API prerequisite)* | **Must land first** | |
| [46](./issues.md#issue-46-add-status-filtering-to-circles-list-endpoint)* | *(indexer #46 — status filter prerequisite)* | **Must land first** | |

*The app-side filter and pagination controls (homepage `parseBrowseParams`, the
filter nav, the sort select) are already implemented and tested. UI work here
waits only on the indexer API surface being stable.*

### 4c. Circle detail page

| # | Title | Status | Notes |
|---|---|---|---|
| [7](./issues.md#issue-7-fix-circle-action-eligibility-logic-in-circledetailclient) | Fix action eligibility logic | Ready | |
| [8](./issues.md#issue-8-improve-user-feedback-for-contract-action-failures) | User feedback for contract action failures | Ready — enhanced by SDK #123 |
| [9](./issues.md#issue-9-prevent-invite-link-input-from-depending-on-window-during-ssr) | Prevent `window` dependency during SSR | Ready | |
| [14](./issues.md#issue-14-add-404-handling-for-unknown-circle-addresses) | 404 for unknown circle addresses | Ready | |
| [18](./issues.md#issue-18-improve-loading-and-error-states-on-circle-detail-page) | Loading and error states on circle detail | Ready | |
| [19](./issues.md#issue-19-add-explicit-indexer-outage-state-to-circle-detail-and-reputation-pages) | Explicit indexer outage state | Ready | |
| [20](./issues.md#issue-20-correct-contribute-button-enablement-based-on-current-round-data) | Contribute button enablement from round data | Ready — depends on indexer #58 |
| [21](./issues.md#issue-21-show-round-deadline-countdown-or-status-on-circle-detail) | Round deadline countdown/status display | Ready — depends on indexer #58 |
| [25](./issues.md#issue-25-remove-direct-any-types-from-circledetailclient-data-models) | Remove `any` from CircleDetailClient models | Ready — depends on SDK #42 |
| [26](./issues.md#issue-26-add-inline-explanation-for-join-and-contribute-workflow-in-detail-page) | Inline join/contribute workflow explanation | Ready | |
| [27](./issues.md#issue-27-improve-member-contribution-status-display-in-rotation-order) | Member contribution status display in rotation | Ready | |
| [28](./issues.md#issue-28-add-multi-action-spinner-state-and-disable-repeated-contract-calls) | Multi-action spinner; disable repeat calls | Ready | |
| [31](./issues.md#issue-31-add-contract-action-retry-guidance-after-timeouts-or-network-failures) | Contract action retry guidance | Ready — enhanced by SDK #123 |
| [38](./issues.md#issue-38-add-a-stable-fallback-for-unavailable-circle-detail-members-data) | Stable fallback when members data unavailable | Ready | |
| [44](./issues.md#issue-44-add-a-read-only-circle-details-header-when-the-data-object-is-absent) | Read-only details header when data absent | Ready | |

### 4d. Create circle page

| # | Title | Status | Notes |
|---|---|---|---|
| [5](./issues.md#issue-5-harden-createpage-wallet-connection-validation) | Harden wallet connection validation | Ready | |
| [6](./issues.md#issue-6-add-validation-for-member-addresses-on-create-page) | Validate member addresses | Ready | |
| [17](./issues.md#issue-17-add-accessible-labels-and-error-text-for-create-form-fields) | Accessible labels and error text | Ready | |
| [32](./issues.md#issue-32-display-circle-creation-transaction-hash-after-create-flow) | Display creation tx hash after flow | Ready | |
| [39](./issues.md#issue-39-refine-createpage-summary-card-calculation-to-ignore-blank-members) | Summary card ignores blank members | Ready | |
| [40](./issues.md#issue-40-update-create-form-to-enforce-minimum-and-maximum-member-counts) | Enforce min/max member counts in form | Ready — depends on contracts for authoritative values |
| [43](./issues.md#issue-43-fix-issue-where-the-create-page-never-re-enables-after-a-failing-submit) | Re-enable create form after failed submit | Ready | |

### 4e. Reputation page

| # | Title | Status | Notes |
|---|---|---|---|
| [10](./issues.md#issue-10-add-a-reputation-badge-legend-and-accessibility-labeling) | Reputation badge legend and a11y labeling | Ready | |
| [11](./issues.md#issue-11-normalize-reputation-endpoint-response-shapes) | Normalize reputation endpoint response shapes | Ready — depends on indexer API |
| [12](./issues.md#issue-12-add-deliberate-refresh-behavior-for-reputation-page-data) | Deliberate refresh for reputation data | Ready | |
| [15](./issues.md#issue-15-add-404-handling-for-unknown-reputation-members) | 404 for unknown reputation members | Ready | |

### 4f. Wallet and contract interaction

| # | Title | Status | Notes |
|---|---|---|---|
| [29](./issues.md#issue-29-improve-wallet-button-error-handling-and-unsupported-wallet-fallback) | Wallet button error and unsupported-wallet fallback | Ready | |
| [30](./issues.md#issue-30-support-detecting-when-freighter-is-not-installed-or-permissions-are-denied) | Detect Freighter not installed or denied | Exploratory — decision needed: which wallet adapters to support beyond Freighter |

### 4g. Shared / cross-cutting

| # | Title | Status | Notes |
|---|---|---|---|
| [4](./issues.md#issue-4-standardize-usdc-stroop-formatting-across-frontend-and-sdk) | Standardize USDC/stroop formatting | Ready — depends on SDK #119 |
| [13](./issues.md#issue-13-add-page-metadata-for-all-app-routes) | Page metadata for all routes | Ready | |
| [16](./issues.md#issue-16-enforce-mobile-friendly-layout-for-circle-detail-and-create-pages) | Mobile-friendly layout | Ready | |
| [22](./issues.md#issue-22-add-consistent-numeric-formatting-for-usdc-amounts-on-all-pages) | Consistent USDC amount formatting | Ready — depends on SDK #119 |
| [23](./issues.md#issue-23-validate-required-environment-variables-at-app-startup) | Validate env vars at app startup | Ready | |
| [24](./issues.md#issue-24-improve-error-boundary-behavior-for-page-fetches-in-nextjs-app) | Error boundary for page fetches | Ready | |
| [37](./issues.md#issue-37-ensure-fetch-calls-are-safe-when-indexer-url-is-misconfigured) | Safe fetch when indexer URL misconfigured | Ready | |

---

## 5. Operations and contributor experience

| # | Title | Status | Notes |
|---|---|---|---|
| [109](./issues.md#issue-109-document-contract-invariants-and-public-api-in-readme-or-separate-docs) | Document contract invariants and public API | Ready | |
| [112](./issues.md#issue-112-add-blockchain-gas-and-storage-estimation-guidance-to-contract-docs) | Gas and storage estimation guidance | Ready | |
| [122](./issues.md#issue-122-add-docs-and-examples-for-using-the-sdk-in-the-repo-readme) | SDK docs and examples in README | Ready | |

---

## Cross-cutting dependency summary

The following are the only genuine blocking relationships across areas:

| Prerequisite | Unblocks |
|---|---|
| Indexer #45 (pagination API) | App filter/pagination UI enhancements |
| Indexer #46 (status filter API) | App status filter UI |
| Indexer #58 (rounds with status) | App #20, #21 (deadline/contribute button) |
| SDK #42 (typed circle models) | App #3, #25 |
| SDK #119 (stroop/USDC exports) | App #4, #22 |
| SDK #123 (TxResult union) | App #8, #31 |
| Contracts #88, #99 (member/round reads) | SDK #117 |
| Contracts #95 (event namespace stability) | Indexer event schema versioning |
| Contracts #100 (complete event set) | Indexer #50, #64 |
| Contracts #107 (factory event audit) | Indexer #50, #56 |
| Contracts #108 (circle.joined event) | Indexer #51 (dedup strategy) |

All other items within an area are independent of each other unless noted in the
area tables above.

---

## Exploratory items — open decisions needed

These items cannot be scoped to implementation until the stated question is resolved.

| # | Title | Decision needed |
|---|---|---|
| [30](./issues.md#issue-30-support-detecting-when-freighter-is-not-installed-or-permissions-are-denied) | Freighter / wallet detection | Which wallet adapters does the app commit to supporting beyond Freighter? |
| [63](./issues.md#issue-63-add-api-rate-limiting-or-cors-origin-validation-for-the-indexer) | Rate limiting / CORS | What are the allowed origins? Should limits be per-IP or global? |
| [80](./issues.md#issue-80-clarify-cancelled-status-semantics-and-add-explicit-supported-path) | Cancelled semantics | Which actors may cancel, under what preconditions, and is cancellation reversible? |
| [93](./issues.md#issue-93-add-authorized-caller-checks-to-reputationincrement-and-document-them) | Reputation auth model | Which contracts are trusted to call `reputation.increment` on mainnet? |
| [94](./issues.md#issue-94-improve-reputation-contract-event-naming-and-total-score-semantics) | Reputation score semantics | Is the score cumulative (total circles completed) or per-round? How does it decay? |
| [95](./issues.md#issue-95-add-namespace-consistency-to-contract-event-symbols) | Event symbol schema | What is the stable versioned naming convention for all contract event topics? |
| [125](./issues.md#issue-125-add-a-helper-to-fetch-replicated-indexer-data-from-the-sdk-where-contracts-cannot) | SDK/indexer data boundary | Which data is authoritative on-chain vs only in the indexer? |

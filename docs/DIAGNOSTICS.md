# Privacy-Safe Transaction Diagnostics (issue #1047)

This document inventories every field the SDK and app currently emit for
transaction troubleshooting, defines the allowlist that makes up the stable
diagnostic structure, and states the consent and retention expectations for
applications that transmit diagnostics to their own support systems.

## 1. Inventory of existing diagnostic surfaces

| Surface | Where | Fields carried | Sensitive material kept out |
|---|---|---|---|
| `TxMetadata` + `sanitizeTxMetadata` | `sdk/src/types.ts` | Flat caller correlation scalars (`operation`, `uiRequestId`, `attempt`, …) | Secrets by key name or value, signed-XDR-length strings, non-scalars, >32 keys |
| `TxLogEvent` + `TxLogger` | `sdk/src/client.ts` | `phase`, `ctx`, `contractId`, `method`, `txHash`, `ledger`, `errorCode`, sanitised `metadata` | Signing keypair, secret seed, signed XDR, raw `ScVal` arguments |
| `TxResult` / `TxFailure` | `sdk/src/types.ts` | `txHash`, `ledger`, `returnValue`, `errorMessage`, `errorCode`, `mismatches`, sanitised `metadata` | Same as above; `errorMessage` is display-only and never forwarded to diagnostics |
| `TxErrorCode` categories | `sdk/src/types.ts` | 11 stable codes (`invalid_argument` … `unknown`) | Raw error strings are mapped to categories, not copied |
| App telemetry events | `app/src/lib/telemetry.ts` | Stage name, method, elapsed ms, error category, network label | Addresses, hashes, XDR, ScVals, user-entered text, raw messages |
| App contract error model | `app/src/lib/contractErrors.ts` | Stable `ContractErrorCode` + user-facing message | `raw` is retained in-process only, never transmitted |
| **New: `TxDiagnostic`** | `sdk/src/diagnostics.ts` | See allowlist below | Everything listed in §3 |

## 2. The diagnostic allowlist

A `TxDiagnostic` (`sdk/src/diagnostics.ts`, re-exported from
`@circleup/sdk`) carries exactly these fields — asserted by
`TX_DIAGNOSTIC_FIELDS` and enforced by tests in
`sdk/src/__tests__/txDiagnostics.test.ts`:

| Field | Type | Rule | Purpose |
|---|---|---|---|
| `schema` | `1` | Fixed constant | Lets consumers version-gate parsing |
| `phase` | `"simulated" \| "submitted" \| "confirmed" \| "failed"` | Enum member | Identifies the action phase reached |
| `network` | `"testnet" \| "mainnet" \| "unknown"` | Derived from the config passphrase; the passphrase and `rpcUrl` are never emitted | Network identifier |
| `operation` | `string` | Trimmed label, ≤64 chars, word/`.`/`:`/`-` charset; dropped if it is a strkey (seed, G…, C…) or over-long | Caller correlation label |
| `txHash` | `string` | Hex-only, 8–128 chars, lowercased; anything else is dropped | Transaction hash when available |
| `ledger` | `number` | Safe non-negative integer only | Confirming ledger |
| `errorCode` | `TxErrorCode` | Must be one of the 11 documented SDK categories | Error category |
| `redacted` | `string[]` | Fixed labels from the serializer's own vocabulary naming dropped fields | Explains absences without echoing values |

Truncation and redaction rules, applied per field:

- `operation`: values failing the charset/length/strkey checks are dropped, and
  `"operation"` is appended to `redacted`. No placeholder is substituted — a
  placeholder would still leak length information.
- `txHash`: non-hex values (e.g. sentinel blobs or XDR fragments) are dropped
  with `"txHash"` recorded in `redacted`.
- `ledger` / `errorCode`: non-safe integers and unknown categories are dropped
  the same way.
- `serializeTxDiagnostic` performs a final seed-pattern scan of the emitted
  JSON; if a seed-shaped string were ever present it re-serialises from the
  safe scalar subset only.

The serializer is typed, not reflective: it reads only the named scalar
fields of its input and never traverses nested objects, so sentinel secrets
nested inside `returnValue`, `errorMessage`, raw config, or metadata bags
cannot reach the output — `returnValue`, `errorMessage`, `mismatches`,
contract addresses, and the RPC URL are never read at all.

## 3. Excluded by construction

- Credentials: Stellar secret seeds (`S…` strkeys), any secret-named metadata
  key, wallet signing material.
- Signed transaction data: signed or unsigned transaction XDR, base64
  envelopes, assembly payloads.
- Raw environment contents: `CircleUpConfig.rpcUrl`,
  `networkPassphrase`, contract addresses, `indexerUrl`, `process.env`
  values (the network passphrase maps only to a coarse identifier).
- Raw correlation metadata: only the `operation` label survives; request ids,
  attempts, and any other caller keys are not forwarded.
- Raw error strings: only the `errorCode` category is emitted.

## 4. Consuming diagnostics

```ts
import {
  serializeTxDiagnostic,
  type TxDiagnosticSink,
} from "@circleup/sdk";

const sink: TxDiagnosticSink = (d) => {
  // d is JSON-safe; serialise with the stable key order the docs define.
  supportLog.write(serializeTxDiagnostic(d));
};

// Opt in per client; one diagnostic per lifecycle phase per write.
client.setDiagnosticSink(sink);

// Or derive one from a result you already hold:
const result = await circleClient.contribute(keypair, {
  metadata: { operation: "ui-contribute" },
});
if (!result.success) {
  ticket.attach(serializeTxDiagnostic(client.toDiagnostic(result)));
}
```

Diagnostics are opt-in and silent by default; a throwing sink can never
change a transaction outcome. `isTxDiagnostic` validates inbound payloads
against the documented field set before a support system trusts them.

## 5. Consent and retention expectations for transmitting diagnostics

Applications that forward `TxDiagnostic`s to their own support systems are
expected to:

1. Obtain consent. Diagnostics must be transmitted only after the user has
   opted in (an explicit setting, a support-flow action such as "attach
   diagnostics to my report", or an accepted privacy notice). The SDK emits
   nothing unless a sink is registered; registering one is the integrator's
   consent checkpoint.
2. Disclose the field set. Surface the allowlist in §2 to the user; it is the
   complete set of what leaves the device. The payload contains no wallet
   addresses, amounts, member lists, or free-form user input.
3. Bound retention. Retain diagnostics no longer than the support case
   requires (recommended ≤ 90 days), then delete them. Transaction hashes and
   timestamps are the only indirectly identifying material present, and both
   are public on-ledger data.
4. Do not enrich. Joining diagnostics with user records, session data, IP
   addresses, or product analytics re-introduces the linkage this structure is
   designed to avoid. Keep the diagnostic payload exactly as serialised.
5. Prefer transport-level protection. Send diagnostics over TLS and restrict
   access on the receiving system to support staff working an open case.
6. Honour deletion requests. Because the payload is small, keyed by
   `txHash` + `operation`, satisfying a deletion request is a single-record
   removal; implement it as part of the retention pipeline.

# Support

Need help with CircleUp? Here's where to go depending on what you need.

---

## 📖 Documentation

Start with the [README](./README.md) — it covers setup, environment variables, contracts reference, and the API.

---

## 🐛 Found a Bug?

Open a [Bug Report issue](https://github.com/CIRCLEUP-AJO/CIRCLEUP/issues/new?template=bug_report.md).

Please include:
- What you expected vs what happened
- Steps to reproduce
- Your environment (OS, Node version, network)

**Never include in a public issue:**
- Secret seed phrases, mnemonic words, or private keys
- Signed XDR transactions or raw envelopes
- API keys, database credentials, or environment secrets
- Real production wallet addresses that contain funds you do not control

Use placeholder values (e.g. `GAAAA...`, `"testnet contract"`) instead of real
production data.  If your report accidentally contains any of the above, close
the issue immediately and open a private report via [SECURITY.md](./SECURITY.md).

---

## 📦 Support Bundle

When a maintainer asks for diagnostics, generate a **support bundle** instead of
pasting logs or environment files. The bundle is built from a strict allowlist,
is **opt-in**, and is **previewable** before anything leaves your machine.

### Generating and previewing

```bash
# Preview only — prints the bundle to stdout, writes nothing
npm run support:bundle -- --preview

# Write the bundle to a local file for review
npm run support:bundle -- --out support-bundle.json

# Include selected public transaction identifiers (opt-in, off by default)
npm run support:bundle -- --out support-bundle.json --include-tx-ids
```

Always run `--preview` (or open the written file) and read it end to end before
sharing. Redaction happens **before** serialization, so the preview shows
exactly what will be shared.

### What is included (allowlist)

Every field in the bundle is documented here. Nothing else is exported.

| Field | Example | Why it is included |
| --- | --- | --- |
| `bundleVersion` | `1` | Format version so maintainers can parse the file |
| `generatedAt` | `2025-01-01T00:00:00.000Z` | Timestamp of the export |
| `softwareVersion` | `1.4.2` | Identifies the build under investigation |
| `networkLabel` | `testnet` / `mainnet` | Network the issue occurred on |
| `errorCategories` | `["rpc_timeout", "invalid_signature"]` | Safe, enumerated error classes only |
| `publicTransactionIds` | `["a1b2..."]` | **Opt-in only** (`--include-tx-ids`); public ledger hashes, never signed envelopes |

### What is excluded

The bundle never contains:

- Secret seed phrases, mnemonics, or private keys
- Wallet identifiers or addresses
- Raw signed XDR, transaction envelopes, or transaction payloads
- API keys, authorization headers, database credentials, or any environment values
- Unrestricted logs or stack traces

### Consent and retention

Generating a bundle is entirely opt-in and runs locally; nothing is uploaded
automatically. The bundle is written only where you point `--out`, and you
control its retention — delete the file once the issue is resolved. Public
transaction identifiers are included only when you explicitly pass
`--include-tx-ids`, and they are public ledger data. If you are unsure whether a
field is safe to share, do not share the bundle; open a private report via
[SECURITY.md](./SECURITY.md) instead.

---

## 💡 Have a Feature Idea?

Open a [Feature Request issue](https://github.com/CIRCLEUP-AJO/CIRCLEUP/issues/new?template=feature_request.md).

---

## 🔐 Found a Security Vulnerability?

**Do not open a public issue.** See [SECURITY.md](./SECURITY.md) for how to report it privately.

---

## 💬 General Questions

For general questions about how CircleUp works, open a [GitHub Discussion](https://github.com/CIRCLEUP-AJO/CIRCLEUP/discussions) or ask in the community.

---

## 🌐 Stellar / Soroban Questions

For questions about Stellar or Soroban specifically:

- [Stellar Developers Docs](https://developers.stellar.org)
- [Stellar Discord](https://discord.gg/stellardev)
- [Soroban Examples](https://soroban.stellar.org/docs)

---

## ⏱ Response Time

This is an open-source project maintained by volunteers. We aim to respond to issues within a few days. Security reports are prioritised — see [SECURITY.md](./SECURITY.md) for the response timeline.

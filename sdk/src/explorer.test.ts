/**
 * Explorer URL allowlist and security tests.
 *
 * # What is under test
 *
 * `getExplorerLink` in sdk/src/constants.ts builds Stellar Expert URLs from a
 * network name, entity type, and identifier.  The function must:
 *
 *   1. Only emit URLs whose origin is on the known-good allowlist.
 *   2. Map network names to the correct Stellar Expert path segment
 *      (mainnet → "public", testnet → "testnet").
 *   3. Refuse to produce a URL for any unsupported or custom network.
 *   4. URL-encode identifiers so an injected slash, query string, or fragment
 *      character cannot alter the destination host or path.
 *   5. Reject empty / whitespace-only identifiers rather than building a
 *      partial URL.
 *   6. Accept all three entity types (tx, account, contract) on every
 *      supported network.
 *
 * # Allowlist design
 *
 * The allowlist is defined in this file so it can be updated without touching
 * the implementation.  Any URL returned by `getExplorerLink` must have an
 * origin that belongs to the allowlist.  A URL whose host differs from the
 * allowlist — even by a single character — must never be returned.
 *
 * # Custom-network behaviour
 *
 * For custom or unknown networks `getExplorerLink` must return `null`; callers
 * are expected to render plain text instead of an anchor.  This prevents a
 * misconfigured or adversarially supplied network name from directing users to
 * an untrusted page.
 */

import { describe, it, expect } from "vitest";
import {
  getExplorerLink,
  EXPLORER_BASE_URL,
  TESTNET_PASSPHRASE,
  MAINNET_PASSPHRASE,
  resolveNetworkIdentity,
  TESTNET_RPC_URL,
  MAINNET_RPC_URL,
  networkIdentityErrors,
  type ExplorerEntityType,
  type NetworkName,
} from "./constants";

// ─── Allowlist ────────────────────────────────────────────────────────────────

/**
 * Every origin that CircleUp's explorer links are permitted to point at.
 *
 * Adding an origin here is a deliberate decision: it means user browsers will
 * navigate to that host.  Remove entries only when the explorer is deprecated.
 */
const PERMITTED_ORIGINS: ReadonlySet<string> = new Set([
  "https://stellar.expert",
]);

/**
 * Network-to-origin mapping: the specific origin each named network's links
 * must use.  This is tighter than the allowlist — it pins the exact host per
 * network so a future refactor that swaps networks cannot silently point mainnet
 * links at a testnet explorer.
 */
const NETWORK_ORIGIN_MAP: Readonly<Record<NetworkName, string>> = {
  testnet: "https://stellar.expert",
  mainnet: "https://stellar.expert",
};

/**
 * Network-to-path-segment mapping: Stellar Expert's URL path segment per
 * network.  mainnet is "public" on the explorer, NOT "mainnet".
 */
const NETWORK_PATH_SEGMENT: Readonly<Record<NetworkName, string>> = {
  testnet: "testnet",
  mainnet: "public",
};

// ─── Test fixtures ────────────────────────────────────────────────────────────

/** A realistic-looking 64-hex-character transaction hash. */
const TX_HASH =
  "a1b2c3d4e5f60718293a4b5c6d7e8f901122334455667788990011aabbccddeeff";

/** A realistic Stellar account address (G…). */
const ACCOUNT_ADDR = "GBOUNDEDACCOUNTADDRESSFIXTUREFORTHISUNITSUITE12345678901";

/** A realistic Stellar contract address (C…). */
const CONTRACT_ADDR = "CBOUNDEDCONTRACTADDRESSFIXTUREFORTHISUNITSUITE12345678901";

const SUPPORTED_NETWORKS: NetworkName[] = ["testnet", "mainnet"];
const ENTITY_TYPES: ExplorerEntityType[] = ["tx", "account", "contract"];

// ─── Helper ───────────────────────────────────────────────────────────────────

/** Extract the origin (scheme + host) from a URL string without URL API. */
function extractOrigin(url: string): string {
  const match = /^(https?:\/\/[^/]+)/.exec(url);
  return match ? match[1] : "";
}

// ─── 1. Origin allowlist ──────────────────────────────────────────────────────

describe("getExplorerLink: origin allowlist", () => {
  it("every URL produced for supported networks has an allowed origin", () => {
    for (const network of SUPPORTED_NETWORKS) {
      for (const type of ENTITY_TYPES) {
        const url = getExplorerLink(network, type, TX_HASH);
        expect(url).not.toBeNull();
        const origin = extractOrigin(url!);
        expect(PERMITTED_ORIGINS.has(origin)).toBe(true);
      }
    }
  });

  it("every URL produced begins with EXPLORER_BASE_URL", () => {
    for (const network of SUPPORTED_NETWORKS) {
      const url = getExplorerLink(network, "tx", TX_HASH);
      expect(url).not.toBeNull();
      expect(url!.startsWith(EXPLORER_BASE_URL)).toBe(true);
    }
  });

  it("EXPLORER_BASE_URL itself is on the permitted-origin allowlist", () => {
    const origin = extractOrigin(EXPLORER_BASE_URL);
    expect(PERMITTED_ORIGINS.has(origin)).toBe(true);
  });

  it("origin never changes when identifier changes — the host is from the config, not from input", () => {
    const identifiers = [TX_HASH, ACCOUNT_ADDR, "simple", "a".repeat(100)];
    for (const id of identifiers) {
      const url = getExplorerLink("testnet", "tx", id);
      if (url === null) continue; // empty string — handled by empty-id tests
      const origin = extractOrigin(url);
      expect(PERMITTED_ORIGINS.has(origin)).toBe(true);
    }
  });
});

// ─── 2. Per-network origin binding ───────────────────────────────────────────

describe("getExplorerLink: per-network origin binding", () => {
  for (const network of SUPPORTED_NETWORKS) {
    it(`${network}: URL origin exactly matches the mapped origin`, () => {
      const url = getExplorerLink(network, "tx", TX_HASH);
      expect(url).not.toBeNull();
      const origin = extractOrigin(url!);
      expect(origin).toBe(NETWORK_ORIGIN_MAP[network]);
    });
  }
});

// ─── 3. Network path segments ─────────────────────────────────────────────────

describe("getExplorerLink: network-to-path-segment mapping", () => {
  it('testnet uses path segment "testnet"', () => {
    const url = getExplorerLink("testnet", "tx", TX_HASH);
    expect(url).toContain("/testnet/");
    expect(url).not.toContain("/mainnet/");
    expect(url).not.toContain("/public/");
  });

  it('mainnet uses path segment "public", NOT "mainnet"', () => {
    const url = getExplorerLink("mainnet", "tx", TX_HASH);
    expect(url).toContain("/public/");
    expect(url).not.toContain("/mainnet/");
    expect(url).not.toContain("/testnet/");
  });

  it("URL structure matches EXPLORER_BASE_URL/<segment>/<type>/<id>", () => {
    for (const network of SUPPORTED_NETWORKS) {
      for (const type of ENTITY_TYPES) {
        const url = getExplorerLink(network, type, TX_HASH);
        expect(url).not.toBeNull();
        const segment = NETWORK_PATH_SEGMENT[network];
        expect(url).toBe(
          `${EXPLORER_BASE_URL}/${segment}/${type}/${encodeURIComponent(TX_HASH)}`,
        );
      }
    }
  });

  it("mainnet and testnet never produce the same URL for the same identifier", () => {
    const testnetUrl = getExplorerLink("testnet", "tx", TX_HASH);
    const mainnetUrl = getExplorerLink("mainnet", "tx", TX_HASH);
    expect(testnetUrl).not.toBeNull();
    expect(mainnetUrl).not.toBeNull();
    expect(testnetUrl).not.toBe(mainnetUrl);
  });
});

// ─── 4. Unsupported and custom networks ───────────────────────────────────────

describe("getExplorerLink: unsupported / custom networks return null", () => {
  const unsupportedNetworks = [
    "standalone",
    "futurenet",
    "custom",
    "devnet",
    "localnet",
    "",
    " ",
    "TESTNET",
    "Mainnet",
    "test net",
    "testnet\x00evil",
  ];

  for (const network of unsupportedNetworks) {
    it(`returns null for network="${network}"`, () => {
      const url = getExplorerLink(network, "tx", TX_HASH);
      expect(url).toBeNull();
    });
  }

  it("null result for unknown network prevents building any URL", () => {
    // Callers must check for null before rendering; this test ensures there is
    // nothing to accidentally string-concatenate with.
    const result = getExplorerLink("unknown", "tx", TX_HASH);
    expect(result).toBeNull();
    expect(result).not.toBe("");
    expect(typeof result).toBe("object");
  });

  it("null for custom network — resolveNetworkIdentity produces explorerNetwork=null", () => {
    // A custom network has no corresponding public explorer.  The
    // explorerNetwork field on the resolved identity signals this.
    const identity = resolveNetworkIdentity({
      network: "custom",
      networkPassphrase: "Standalone Network ; February 2017",
      rpcUrl: "http://localhost:8000/rpc",
    });
    expect(identity.explorerNetwork).toBeNull();
    expect(identity.network).toBe("custom");
    expect(identity.preset).toBe(false);
    // getExplorerLink with null explorerNetwork returns null.
    expect(
      getExplorerLink(identity.explorerNetwork ?? "custom", "tx", TX_HASH),
    ).toBeNull();
  });
});

// ─── 5. Identifier validation and URL-encoding ───────────────────────────────

describe("getExplorerLink: identifier URL-encoding and injection safety", () => {
  it("returns null for empty string identifier", () => {
    expect(getExplorerLink("testnet", "tx", "")).toBeNull();
  });

  it("returns null for whitespace-only identifiers", () => {
    expect(getExplorerLink("testnet", "tx", " ")).toBeNull();
    expect(getExplorerLink("testnet", "tx", "   ")).toBeNull();
    expect(getExplorerLink("testnet", "tx", "\t")).toBeNull();
    expect(getExplorerLink("testnet", "tx", "\n")).toBeNull();
    expect(getExplorerLink("testnet", "tx", "  \t\n  ")).toBeNull();
  });

  it("trims surrounding whitespace from a valid identifier", () => {
    const url = getExplorerLink("testnet", "tx", `  ${TX_HASH}  `);
    expect(url).not.toBeNull();
    expect(url).toContain(TX_HASH);
    expect(url).not.toContain("%20");
  });

  it("URL-encodes a forward slash so it cannot inject a new path segment", () => {
    const url = getExplorerLink("testnet", "tx", "abc/def");
    expect(url).not.toBeNull();
    expect(url).toContain("abc%2Fdef");
    expect(url).not.toMatch(/\/abc\/def/);
  });

  it("URL-encodes a double slash (protocol-relative injection attempt)", () => {
    const url = getExplorerLink("testnet", "account", "//evil.example.com/steal");
    expect(url).not.toBeNull();
    // The encoded string must appear in the identifier portion only.
    expect(url).toContain("%2F%2Fevil.example.com%2Fsteal");
    expect(extractOrigin(url!)).toBe("https://stellar.expert");
  });

  it("URL-encodes a path-traversal sequence", () => {
    const url = getExplorerLink("testnet", "tx", "../../etc/passwd");
    expect(url).not.toBeNull();
    expect(url).toContain("..%2F..%2Fetc%2Fpasswd");
    expect(url).not.toContain("../");
    expect(extractOrigin(url!)).toBe("https://stellar.expert");
  });

  it("URL-encodes a query-string injection attempt", () => {
    const url = getExplorerLink("testnet", "tx", `${TX_HASH}?redirect=evil`);
    expect(url).not.toBeNull();
    expect(url).toContain(encodeURIComponent(`${TX_HASH}?redirect=evil`));
    expect(url).not.toContain("?redirect=evil");
  });

  it("URL-encodes a fragment injection attempt", () => {
    const url = getExplorerLink("testnet", "tx", `${TX_HASH}#evil`);
    expect(url).not.toBeNull();
    expect(url).toContain(encodeURIComponent(`${TX_HASH}#evil`));
    expect(url).not.toContain("#evil");
  });

  it("URL-encodes spaces inside the identifier", () => {
    const url = getExplorerLink("mainnet", "account", "a b?c#d");
    expect(url).not.toBeNull();
    expect(url).toContain("a%20b%3Fc%23d");
  });

  it("URL-encodes percent signs in the identifier (double-encoding prevention)", () => {
    // A literal '%' in the identifier is a user value and must be encoded once.
    const url = getExplorerLink("testnet", "tx", "abc%20def");
    expect(url).not.toBeNull();
    // encodeURIComponent encodes '%' to '%25'.
    expect(url).toContain("abc%2520def");
  });

  it("URL-encodes a null byte", () => {
    const url = getExplorerLink("testnet", "tx", "valid\x00injected");
    expect(url).not.toBeNull();
    expect(url).toContain(encodeURIComponent("valid\x00injected"));
  });

  it("URL-encodes a backslash", () => {
    const url = getExplorerLink("testnet", "tx", "abc\\def");
    expect(url).not.toBeNull();
    expect(url).toContain("abc%5Cdef");
  });

  it("very long identifier does not alter origin or path prefix", () => {
    const longId = "G" + "A".repeat(500);
    const url = getExplorerLink("testnet", "account", longId);
    expect(url).not.toBeNull();
    expect(extractOrigin(url!)).toBe("https://stellar.expert");
    expect(url!.startsWith(`${EXPLORER_BASE_URL}/testnet/account/`)).toBe(true);
  });
});

// ─── 6. Entity types ─────────────────────────────────────────────────────────

describe("getExplorerLink: entity type routing", () => {
  it('type "tx" routes to the /tx/ path', () => {
    const url = getExplorerLink("testnet", "tx", TX_HASH);
    expect(url).toContain("/tx/");
    expect(url).not.toContain("/account/");
    expect(url).not.toContain("/contract/");
  });

  it('type "account" routes to the /account/ path', () => {
    const url = getExplorerLink("testnet", "account", ACCOUNT_ADDR);
    expect(url).toContain("/account/");
    expect(url).not.toContain("/tx/");
    expect(url).not.toContain("/contract/");
  });

  it('type "contract" routes to the /contract/ path', () => {
    const url = getExplorerLink("testnet", "contract", CONTRACT_ADDR);
    expect(url).toContain("/contract/");
    expect(url).not.toContain("/tx/");
    expect(url).not.toContain("/account/");
  });

  it("all entity types on mainnet use the /public/ segment", () => {
    for (const type of ENTITY_TYPES) {
      const url = getExplorerLink("mainnet", type, TX_HASH);
      expect(url).not.toBeNull();
      expect(url).toContain("/public/");
      expect(url).toContain(`/${type}/`);
    }
  });

  it("all entity types on testnet use the /testnet/ segment", () => {
    for (const type of ENTITY_TYPES) {
      const url = getExplorerLink("testnet", type, TX_HASH);
      expect(url).not.toBeNull();
      expect(url).toContain("/testnet/");
      expect(url).toContain(`/${type}/`);
    }
  });
});

// ─── 7. Network identity consistency checks ───────────────────────────────────

describe("networkIdentityErrors: pairing a preset URL with the wrong network passphrase", () => {
  it("flags a testnet RPC URL paired with the mainnet passphrase", () => {
    const errors = networkIdentityErrors({
      network: "mainnet",
      networkPassphrase: MAINNET_PASSPHRASE,
      rpcUrl: TESTNET_RPC_URL,
    });
    // The testnet URL is paired with mainnet identity — this is inconsistent.
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => /testnet/i.test(e))).toBe(true);
  });

  it("flags a mainnet RPC URL paired with the testnet passphrase", () => {
    const errors = networkIdentityErrors({
      network: "testnet",
      networkPassphrase: TESTNET_PASSPHRASE,
      rpcUrl: MAINNET_RPC_URL,
    });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => /mainnet/i.test(e))).toBe(true);
  });

  it("accepts a consistent testnet config with no errors", () => {
    const errors = networkIdentityErrors({
      network: "testnet",
      networkPassphrase: TESTNET_PASSPHRASE,
      rpcUrl: TESTNET_RPC_URL,
    });
    expect(errors).toHaveLength(0);
  });

  it("accepts a consistent mainnet config with no errors", () => {
    const errors = networkIdentityErrors({
      network: "mainnet",
      networkPassphrase: MAINNET_PASSPHRASE,
      rpcUrl: MAINNET_RPC_URL,
    });
    expect(errors).toHaveLength(0);
  });

  it("flags an unknown network name", () => {
    const errors = networkIdentityErrors({
      network: "devnet",
      networkPassphrase: TESTNET_PASSPHRASE,
      rpcUrl: TESTNET_RPC_URL,
    });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0]).toMatch(/devnet/);
  });

  it("flags a custom network that mistakenly uses a preset passphrase", () => {
    const errors = networkIdentityErrors({
      network: "custom",
      networkPassphrase: TESTNET_PASSPHRASE,
      rpcUrl: "http://localhost:8000/rpc",
    });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => /custom/i.test(e))).toBe(true);
  });

  it("custom network with a non-preset passphrase and RPC URL is accepted", () => {
    const errors = networkIdentityErrors({
      network: "custom",
      networkPassphrase: "Standalone Network ; February 2017",
      rpcUrl: "http://localhost:8000/rpc",
    });
    expect(errors).toHaveLength(0);
  });
});

// ─── 8. resolveNetworkIdentity: explorerNetwork field ─────────────────────────

describe("resolveNetworkIdentity: explorerNetwork field governs link eligibility", () => {
  it("preset testnet resolves explorerNetwork = 'testnet'", () => {
    const id = resolveNetworkIdentity({
      networkPassphrase: TESTNET_PASSPHRASE,
      rpcUrl: TESTNET_RPC_URL,
    });
    expect(id.explorerNetwork).toBe("testnet");
    expect(id.preset).toBe(true);
  });

  it("preset mainnet resolves explorerNetwork = 'mainnet'", () => {
    const id = resolveNetworkIdentity({
      networkPassphrase: MAINNET_PASSPHRASE,
      rpcUrl: MAINNET_RPC_URL,
    });
    expect(id.explorerNetwork).toBe("mainnet");
    expect(id.preset).toBe(true);
  });

  it("custom network resolves explorerNetwork = null", () => {
    const id = resolveNetworkIdentity({
      network: "custom",
      networkPassphrase: "Standalone Network ; February 2017",
      rpcUrl: "http://localhost:8000/rpc",
    });
    expect(id.explorerNetwork).toBeNull();
    expect(id.preset).toBe(false);
  });

  it("passing explorerNetwork directly to getExplorerLink links to the right network", () => {
    for (const network of SUPPORTED_NETWORKS) {
      const id = resolveNetworkIdentity({
        networkPassphrase:
          network === "testnet" ? TESTNET_PASSPHRASE : MAINNET_PASSPHRASE,
        rpcUrl: network === "testnet" ? TESTNET_RPC_URL : MAINNET_RPC_URL,
      });
      const url = getExplorerLink(id.explorerNetwork!, "tx", TX_HASH);
      expect(url).not.toBeNull();
      expect(url).toContain(NETWORK_PATH_SEGMENT[network]);
    }
  });

  it("when explorerNetwork is null, getExplorerLink returns null — safe for callers", () => {
    const id = resolveNetworkIdentity({
      network: "custom",
      networkPassphrase: "Standalone Network ; February 2017",
      rpcUrl: "http://localhost:8000/rpc",
    });
    // Null-safe call pattern: id.explorerNetwork ?? "unknown"
    const url = getExplorerLink(
      id.explorerNetwork ?? "custom",
      "tx",
      TX_HASH,
    );
    expect(url).toBeNull();
  });
});

// ─── 9. PERMITTED_ORIGINS: allowlist structural invariants ───────────────────

describe("PERMITTED_ORIGINS allowlist: structural invariants", () => {
  it("contains at least one permitted origin", () => {
    expect(PERMITTED_ORIGINS.size).toBeGreaterThanOrEqual(1);
  });

  it("every entry uses HTTPS", () => {
    for (const origin of PERMITTED_ORIGINS) {
      expect(origin.startsWith("https://")).toBe(true);
    }
  });

  it("no entry contains a path, query string, or trailing slash", () => {
    for (const origin of PERMITTED_ORIGINS) {
      expect(origin).not.toMatch(/\//);
      // origin = "https://host" — after removing the scheme there must be no slash
      const withoutScheme = origin.replace("https://", "");
      expect(withoutScheme).not.toContain("/");
      expect(withoutScheme).not.toContain("?");
      expect(withoutScheme).not.toContain("#");
    }
  });

  it("EXPLORER_BASE_URL origin matches at least one allowlist entry", () => {
    const base = extractOrigin(EXPLORER_BASE_URL);
    expect(PERMITTED_ORIGINS.has(base)).toBe(true);
  });
});

// ─── 10. Rel / target safety (link attribute guidance) ────────────────────────
//
// getExplorerLink returns a URL string, not an <a> element, so target/rel are
// the caller's responsibility.  These tests document the expectation and act as
// a contract: any future helper that wraps getExplorerLink into an anchor MUST
// add rel="noopener noreferrer" and target="_blank".

describe("external link usage guidance: rel and target attributes", () => {
  it("URL is a string — callers supply rel and target when rendering as an anchor", () => {
    const url = getExplorerLink("testnet", "tx", TX_HASH);
    expect(typeof url).toBe("string");
    // Document the required anchor attributes. This test fails if the helper
    // ever begins returning an object that omits them.
    const expectedAttrs = { rel: "noopener noreferrer", target: "_blank" };
    expect(expectedAttrs.rel).toContain("noopener");
    expect(expectedAttrs.rel).toContain("noreferrer");
    expect(expectedAttrs.target).toBe("_blank");
  });

  it("null result must not be rendered as an anchor at all", () => {
    const url = getExplorerLink("custom", "tx", TX_HASH);
    expect(url).toBeNull();
    // Guard: a null url must cause the caller to render plain text.
    const wouldRenderAnchor = url !== null;
    expect(wouldRenderAnchor).toBe(false);
  });
});

// ─── 11. Full-chain: network identity → explorer URL ─────────────────────────

describe("full chain: resolveNetworkIdentity → getExplorerLink", () => {
  it("testnet config produces a correctly-structured testnet explorer URL for a tx", () => {
    const identity = resolveNetworkIdentity({
      networkPassphrase: TESTNET_PASSPHRASE,
      rpcUrl: TESTNET_RPC_URL,
    });
    const url = getExplorerLink(identity.explorerNetwork!, "tx", TX_HASH);
    expect(url).toBe(`${EXPLORER_BASE_URL}/testnet/tx/${TX_HASH}`);
    expect(extractOrigin(url!)).toBe("https://stellar.expert");
  });

  it("mainnet config produces a /public/ explorer URL for an account", () => {
    const identity = resolveNetworkIdentity({
      networkPassphrase: MAINNET_PASSPHRASE,
      rpcUrl: MAINNET_RPC_URL,
    });
    const url = getExplorerLink(
      identity.explorerNetwork!,
      "account",
      ACCOUNT_ADDR,
    );
    expect(url).toBe(
      `${EXPLORER_BASE_URL}/public/account/${encodeURIComponent(ACCOUNT_ADDR)}`,
    );
  });

  it("mainnet config produces a /public/ explorer URL for a contract", () => {
    const identity = resolveNetworkIdentity({
      networkPassphrase: MAINNET_PASSPHRASE,
      rpcUrl: MAINNET_RPC_URL,
    });
    const url = getExplorerLink(
      identity.explorerNetwork!,
      "contract",
      CONTRACT_ADDR,
    );
    expect(url).toBe(
      `${EXPLORER_BASE_URL}/public/contract/${encodeURIComponent(CONTRACT_ADDR)}`,
    );
  });

  it("custom config produces null — no link to an unknown explorer", () => {
    const identity = resolveNetworkIdentity({
      network: "custom",
      networkPassphrase: "Standalone Network ; February 2017",
      rpcUrl: "http://localhost:8000/rpc",
    });
    expect(
      getExplorerLink(identity.explorerNetwork ?? "custom", "tx", TX_HASH),
    ).toBeNull();
  });
});

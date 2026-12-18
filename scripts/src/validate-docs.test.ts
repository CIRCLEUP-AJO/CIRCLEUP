import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import {
  extractMarkdownLinks,
  resolveLocalLink,
  validateDocs,
  slugifyHeading,
  extractHeadings,
  isExternalUrl,
  isIgnoredTarget,
  DEFAULT_IGNORED_PATTERNS,
} from "./validate-docs.js";

function writeFile(root: string, relPath: string, content: string): string {
  const full = join(root, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf8");
  return full;
}

describe("isExternalUrl", () => {
  it("treats http and https URLs as external", () => {
    expect(isExternalUrl("https://example.com")).toBe(true);
    expect(isExternalUrl("http://example.com/path")).toBe(true);
  });

  it("treats mailto and other schemes as external", () => {
    expect(isExternalUrl("mailto:someone@example.com")).toBe(true);
    expect(isExternalUrl("tel:+1234567890")).toBe(true);
    expect(isExternalUrl("ftp://example.com/file")).toBe(true);
  });

  it("treats protocol-relative URLs as external", () => {
    expect(isExternalUrl("//example.com/path")).toBe(true);
  });

  it("does not treat relative paths as external", () => {
    expect(isExternalUrl("./docs/guide.md")).toBe(false);
    expect(isExternalUrl("../README.md")).toBe(false);
    expect(isExternalUrl("docs/guide.md")).toBe(false);
    expect(isExternalUrl("#heading")).toBe(false);
  });
});

describe("slugifyHeading", () => {
  it("lowercases and replaces spaces with hyphens", () => {
    expect(slugifyHeading("Getting Started")).toBe("getting-started");
  });

  it("strips punctuation", () => {
    expect(slugifyHeading("What's New?")).toBe("whats-new");
    expect(slugifyHeading("API: Reference (v2)")).toBe("api-reference-v2");
  });

  it("preserves hyphens and underscores", () => {
    expect(slugifyHeading("my-heading_name")).toBe("my-heading_name");
  });

  it("collapses multiple spaces", () => {
    expect(slugifyHeading("Multiple   Spaces")).toBe("multiple-spaces");
  });
});

describe("extractHeadings", () => {
  it("extracts ATX headings", () => {
    const md = [
      "# Title",
      "",
      "Some text",
      "",
      "## Section One",
      "",
      "### Sub Section",
    ].join("\n");
    expect(extractHeadings(md)).toEqual([
      "title",
      "section-one",
      "sub-section",
    ]);
  });

  it("ignores headings inside fenced code blocks", () => {
    const md = [
      "# Real Heading",
      "",
      "```markdown",
      "# Not A Heading",
      "```",
      "",
      "## Another Real",
    ].join("\n");
    expect(extractHeadings(md)).toEqual(["real-heading", "another-real"]);
  });

  it("handles duplicate headings with numeric suffixes", () => {
    const md = ["## Setup", "", "## Setup", "", "## Setup"].join("\n");
    expect(extractHeadings(md)).toEqual(["setup", "setup-1", "setup-2"]);
  });
});

describe("extractMarkdownLinks", () => {
  it("extracts inline links with text and target", () => {
    const md = "See [the guide](./guide.md) for details.";
    const links = extractMarkdownLinks(md);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      text: "the guide",
      target: "./guide.md",
      line: 1,
    });
  });

  it("extracts reference-style link definitions", () => {
    const md = [
      "See [the guide][guide] for details.",
      "",
      "[guide]: ./guide.md",
    ].join("\n");
    const links = extractMarkdownLinks(md);
    const targets = links.map((l) => l.target);
    expect(targets).toContain("./guide.md");
  });

  it("extracts image links", () => {
    const md = "![diagram](./diagram.png)";
    const links = extractMarkdownLinks(md);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      target: "./diagram.png",
      line: 1,
    });
  });

  it("ignores links inside fenced code blocks", () => {
    const md = [
      "```markdown",
      "[not a link](./missing.md)",
      "```",
      "",
      "[real link](./real.md)",
    ].join("\n");
    const links = extractMarkdownLinks(md);
    expect(links).toHaveLength(1);
    expect(links[0].target).toBe("./real.md");
  });

  it("ignores links inside inline code spans", () => {
    const md = "Use `[text](./missing.md)` syntax.";
    const links = extractMarkdownLinks(md);
    expect(links).toHaveLength(0);
  });

  it("reports accurate line numbers", () => {
    const md = ["# Title", "", "Line three [link](./a.md)", "", "[b](./b.md)"].join(
      "\n",
    );
    const links = extractMarkdownLinks(md);
    expect(links.map((l) => l.line)).toEqual([3, 5]);
  });

  it("strips optional link titles", () => {
    const md = '[guide](./guide.md "The Guide")';
    const links = extractMarkdownLinks(md);
    expect(links[0].target).toBe("./guide.md");
  });
});

describe("isIgnoredTarget", () => {
  it("ignores targets matching default patterns", () => {
    expect(isIgnoredTarget("https://example.com")).toBe(true);
    expect(isIgnoredTarget("mailto:a@b.com")).toBe(true);
  });

  it("ignores documented exception patterns", () => {
    expect(isIgnoredTarget("./generated/api.md", ["generated/"])).toBe(true);
    expect(isIgnoredTarget("./CHANGELOG.md", ["CHANGELOG.md"])).toBe(true);
  });

  it("does not ignore normal relative paths", () => {
    expect(isIgnoredTarget("./docs/guide.md")).toBe(false);
  });

  it("exposes default ignored patterns", () => {
    expect(Array.isArray(DEFAULT_IGNORED_PATTERNS)).toBe(true);
    expect(DEFAULT_IGNORED_PATTERNS.length).toBeGreaterThan(0);
  });
});

describe("resolveLocalLink", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "validate-docs-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("resolves a valid relative file link", () => {
    writeFile(root, "docs/guide.md", "# Guide\n");
    writeFile(root, "README.md", "See [guide](./docs/guide.md).\n");
    const result = resolveLocalLink(root, "README.md", "./docs/guide.md");
    expect(result.ok).toBe(true);
  });

  it("resolves a parent-relative link", () => {
    writeFile(root, "README.md", "# Root\n");
    writeFile(root, "docs/guide.md", "See [root](../README.md).\n");
    const result = resolveLocalLink(root, "docs/guide.md", "../README.md");
    expect(result.ok).toBe(true);
  });

  it("resolves a link to a directory with an index file", () => {
    writeFile(root, "docs/index.md", "# Docs\n");
    writeFile(root, "README.md", "See [docs](./docs/).\n");
    const result = resolveLocalLink(root, "README.md", "./docs/");
    expect(result.ok).toBe(true);
  });

  it("resolves a link to a directory containing README.md", () => {
    writeFile(root, "docs/README.md", "# Docs\n");
    writeFile(root, "README.md", "See [docs](./docs).\n");
    const result = resolveLocalLink(root, "README.md", "./docs");
    expect(result.ok).toBe(true);
  });

  it("reports a missing file", () => {
    writeFile(root, "README.md", "See [missing](./missing.md).\n");
    const result = resolveLocalLink(root, "README.md", "./missing.md");
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/missing|not found|does not exist/i);
  });

  it("resolves percent-encoded paths", () => {
    writeFile(root, "docs/my guide.md", "# Guide\n");
    writeFile(root, "README.md", "See [guide](./docs/my%20guide.md).\n");
    const result = resolveLocalLink(root, "README.md", "./docs/my%20guide.md");
    expect(result.ok).toBe(true);
  });

  it("resolves percent-encoded paths with special characters", () => {
    writeFile(root, "docs/café.md", "# Café\n");
    writeFile(root, "README.md", "See [cafe](./docs/caf%C3%A9.md).\n");
    const result = resolveLocalLink(root, "README.md", "./docs/caf%C3%A9.md");
    expect(result.ok).toBe(true);
  });

  it("resolves a valid heading fragment in the same file", () => {
    writeFile(
      root,
      "README.md",
      ["# Title", "", "## Getting Started", "", "See [start](#getting-started)."].join(
        "\n",
      ),
    );
    const result = resolveLocalLink(root, "README.md", "#getting-started");
    expect(result.ok).toBe(true);
  });

  it("resolves a heading fragment case-insensitively", () => {
    writeFile(
      root,
      "README.md",
      ["# Title", "", "## Getting Started", "", "See [start](#Getting-Started)."].join(
        "\n",
      ),
    );
    const result = resolveLocalLink(root, "README.md", "#Getting-Started");
    expect(result.ok).toBe(true);
  });

  it("reports a missing heading fragment", () => {
    writeFile(
      root,
      "README.md",
      ["# Title", "", "See [nope](#does-not-exist)."].join("\n"),
    );
    const result = resolveLocalLink(root, "README.md", "#does-not-exist");
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/heading|fragment|anchor/i);
  });

  it("resolves a file link with a valid fragment", () => {
    writeFile(root, "docs/guide.md", ["# Guide", "", "## Install"].join("\n"));
    writeFile(root, "README.md", "See [install](./docs/guide.md#install).\n");
    const result = resolveLocalLink(
      root,
      "README.md",
      "./docs/guide.md#install",
    );
    expect(result.ok).toBe(true);
  });

  it("reports a file link with a missing fragment", () => {
    writeFile(root, "docs/guide.md", ["# Guide", "", "## Install"].join("\n"));
    writeFile(root, "README.md", "See [x](./docs/guide.md#missing).\n");
    const result = resolveLocalLink(
      root,
      "README.md",
      "./docs/guide.md#missing",
    );
    expect(result.ok).toBe(false);
  });

  it("does not require exact heading capitalization", () => {
    writeFile(
      root,
      "README.md",
      ["# Title", "", "## API Reference", "", "See [api](#api-reference)."].join(
        "\n",
      ),
    );
    const result = resolveLocalLink(root, "README.md", "#api-reference");
    expect(result.ok).toBe(true);
  });
});

describe("validateDocs", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "validate-docs-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("passes when all local links resolve", () => {
    writeFile(root, "docs/guide.md", "# Guide\n");
    writeFile(
      root,
      "README.md",
      ["# Project", "", "See [guide](./docs/guide.md)."].join("\n"),
    );
    const result = validateDocs(root, ["README.md"]);
    expect(result.errors).toHaveLength(0);
  });

  it("reports broken links with source file, line, and link text", () => {
    writeFile(
      root,
      "README.md",
      ["# Project", "", "See [the missing guide](./docs/missing.md)."].join("\n"),
    );
    const result = validateDocs(root, ["README.md"]);
    expect(result.errors).toHaveLength(1);
    const err = result.errors[0];
    expect(err.file).toBe("README.md");
    expect(err.line).toBe(3);
    expect(err.text).toBe("the missing guide");
    expect(err.target).toBe("./docs/missing.md");
  });

  it("ignores external URLs", () => {
    writeFile(
      root,
      "README.md",
      [
        "# Project",
        "",
        "See [site](https://example.com/docs).",
        "Mail [us](mailto:team@example.com).",
      ].join("\n"),
    );
    const result = validateDocs(root, ["README.md"]);
    expect(result.errors).toHaveLength(0);
  });

  it("ignores links inside code examples", () => {
    writeFile(
      root,
      "README.md",
      [
        "# Project",
        "",
        "```markdown",
        "[example](./does-not-exist.md)",
        "```",
        "",
        "Inline: `[example](./also-missing.md)`",
      ].join("\n"),
    );
    const result = validateDocs(root, ["README.md"]);
    expect(result.errors).toHaveLength(0);
  });

  it("respects documented exceptions", () => {
    writeFile(
      root,
      "README.md",
      [
        "# Project",
        "",
        "See [generated](./generated/api.md).",
        "See [changelog](./CHANGELOG.md).",
      ].join("\n"),
    );
    const result = validateDocs(root, ["README.md"], {
      ignore: ["generated/", "CHANGELOG.md"],
    });
    expect(result.errors).toHaveLength(0);
  });

  it("validates links across multiple files", () => {
    writeFile(root, "docs/guide.md", "See [root](../README.md).\n");
    writeFile(
      root,
      "README.md",
      ["# Project", "", "See [guide](./docs/guide.md)."].join("\n"),
    );
    const result = validateDocs(root, ["README.md", "docs/guide.md"]);
    expect(result.errors).toHaveLength(0);
  });

  it("reports errors from nested files with correct relative paths", () => {
    writeFile(
      root,
      "docs/guide.md",
      ["# Guide", "", "See [broken](./nope.md)."].join("\n"),
    );
    const result = validateDocs(root, ["docs/guide.md"]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].file).toBe("docs/guide.md");
    expect(result.errors[0].line).toBe(3);
  });

  it("handles percent-encoded links end to end", () => {
    writeFile(root, "docs/my guide.md", "# Guide\n");
    writeFile(
      root,
      "README.md",
      ["# Project", "", "See [guide](./docs/my%20guide.md)."].join("\n"),
    );
    const result = validateDocs(root, ["README.md"]);
    expect(result.errors).toHaveLength(0);
  });

  it("handles directory links end to end", () => {
    writeFile(root, "docs/index.md", "# Docs\n");
    writeFile(
      root,
      "README.md",
      ["# Project", "", "See [docs](./docs/)."].join("\n"),
    );
    const result = validateDocs(root, ["README.md"]);
    expect(result.errors).toHaveLength(0);
  });

  it("handles fragment-only links end to end", () => {
    writeFile(
      root,
      "README.md",
      [
        "# Project",
        "",
        "## Install",
        "",
        "Jump to [install](#install).",
        "Jump to [missing](#missing).",
      ].join("\n"),
    );
    const result = validateDocs(root, ["README.md"]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].target).toBe("#missing");
  });
});
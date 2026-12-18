#!/usr/bin/env node
/**
 * validate-docs.ts
 *
 * Narrow Markdown link checker for repository-internal documentation links.
 *
 * Scope:
 *  - Checks repository-relative Markdown links (paths and heading fragments).
 *  - Ignores external URLs (http:, https:, mailto:, tel:, etc.), protocol-relative
 *    URLs, and pure fragment links that resolve within the same file.
 *  - Excludes fenced code blocks and inline code so code examples are not
 *    treated as file paths.
 *  - Resolves relative paths, directory links (README.md / index.md), and
 *    percent-encoded paths.
 *  - Validates heading fragments using normalized, case-insensitive matching
 *    (GitHub-style slugification) so heading capitalization is not brittle.
 *  - Supports documented exceptions via an allowlist file.
 *
 * Usage:
 *   tsx scripts/src/validate-docs.ts [--root <dir>] [--exceptions <file>]
 *
 * Exit code is non-zero when unresolved references are found.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

export interface LinkReference {
  /** Absolute path of the Markdown file containing the link. */
  sourceFile: string;
  /** 1-based line number of the link. */
  line: number;
  /** Raw link target as written in the Markdown. */
  target: string;
  /** Link text (or the target itself for bare/autolinks). */
  text: string;
}

export interface ValidationResult {
  checkedFiles: number;
  checkedLinks: number;
  broken: LinkReference[];
  ignored: LinkReference[];
}

export interface ValidatorOptions {
  /** Repository root used to resolve repository-relative links. */
  root: string;
  /** Optional list of documented exceptions. */
  exceptions?: ExceptionEntry[];
  /** Optional predicate to skip files. */
  shouldSkipFile?: (file: string) => boolean;
}

export interface ExceptionEntry {
  /** Glob-like or exact source file path (relative to root). */
  file?: string;
  /** Exact or prefix target to ignore. */
  target?: string;
  /** Optional human-readable reason. */
  reason?: string;
}

const EXTERNAL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const PROTOCOL_RELATIVE_RE = /^\/\//;

const DEFAULT_SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  '.turbo',
  'vendor',
]);

const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown', '.mdx']);

/**
 * Remove fenced code blocks and inline code spans from Markdown content while
 * preserving line numbers (replaced characters become spaces).
 */
export function stripCode(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const out: string[] = [];
  let fence: { char: string; length: number } | null = null;

  for (const line of lines) {
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fence) {
        fence = { char: marker[0], length: marker.length };
        out.push(' '.repeat(line.length));
        continue;
      }
      if (marker[0] === fence.char && marker.length >= fence.length) {
        fence = null;
        out.push(' '.repeat(line.length));
        continue;
      }
    }
    if (fence) {
      out.push(' '.repeat(line.length));
      continue;
    }
    out.push(stripInlineCode(line));
  }

  return out.join('\n');
}

/**
 * Replace inline code spans with spaces of equal length so offsets and line
 * numbers remain stable.
 */
function stripInlineCode(line: string): string {
  let result = '';
  let i = 0;
  while (i < line.length) {
    if (line[i] === '`') {
      let run = 1;
      while (line[i + run] === '`') run++;
      const fence = '`'.repeat(run);
      const close = line.indexOf(fence, i + run);
      if (close !== -1) {
        const span = line.slice(i, close + run);
        result += ' '.repeat(span.length);
        i = close + run;
        continue;
      }
    }
    result += line[i];
    i++;
  }
  return result;
}

/**
 * Extract Markdown links from content. Supports inline links `[text](target)`,
 * reference-style definitions `[id]: target`, and autolinks `<target>`.
 */
export function extractLinks(markdown: string): Array<{ line: number; target: string; text: string }> {
  const cleaned = stripCode(markdown);
  const lines = cleaned.split('\n');
  const links: Array<{ line: number; target: string; text: string }> = [];

  const inlineRe = /(!?)\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g;
  const refDefRe = /^\s*\[([^\]]+)\]:\s*(\S+)/;
  const autolinkRe = /<((?:https?|mailto|ftp):[^>\s]+)>/g;

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;

    let match: RegExpExecArray | null;
    while ((match = inlineRe.exec(line)) !== null) {
      const isImage = match[1] === '!';
      const text = match[2];
      const target = match[3];
      // Images are not documentation links; skip them.
      if (isImage) continue;
      links.push({ line: lineNo, target, text });
    }

    const refMatch = refDefRe.exec(line);
    if (refMatch) {
      links.push({ line: lineNo, target: refMatch[2], text: refMatch[1] });
    }

    while ((match = autolinkRe.exec(line)) !== null) {
      links.push({ line: lineNo, target: match[1], text: match[1] });
    }
  });

  return links;
}

/**
 * Normalize a heading into a GitHub-style slug for fragment comparison.
 */
export function slugifyHeading(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    // Remove inline formatting markers.
    .replace(/[`*_~]/g, '')
    // Remove punctuation except spaces and hyphens.
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    // Collapse whitespace to hyphens.
    .replace(/\s+/g, '-')
    // Collapse multiple hyphens.
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Extract heading slugs from Markdown content, accounting for duplicate
 * headings (GitHub appends -1, -2, ...).
 */
export function extractHeadingSlugs(markdown: string): Set<string> {
  const cleaned = stripCode(markdown);
  const lines = cleaned.split('\n');
  const slugs = new Set<string>();
  const counts = new Map<string, number>();

  for (const line of lines) {
    let heading: string | null = null;
    const atx = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (atx) {
      heading = atx[2];
    } else {
      const setext = /^\s{0,3}(=+|-+)\s*$/.exec(line);
      if (setext) {
        // Setext heading underline; the heading text is the previous line.
        const idx = lines.indexOf(line);
        if (idx > 0) {
          const prev = lines[idx - 1].trim();
          if (prev && !/^\s{0,3}(#{1,6})\s/.test(prev)) {
            heading = prev;
          }
        }
      }
    }
    if (heading === null) continue;
    const base = slugifyHeading(heading);
    if (!base) continue;
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    slugs.add(count === 0 ? base : `${base}-${count}`);
  }

  return slugs;
}

function isExternal(target: string): boolean {
  if (PROTOCOL_RELATIVE_RE.test(target)) return true;
  if (EXTERNAL_SCHEME_RE.test(target)) return true;
  return false;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isMarkdownFile(file: string): boolean {
  return MARKDOWN_EXTENSIONS.has(path.extname(file).toLowerCase());
}

function listMarkdownFiles(root: string, shouldSkipFile?: (file: string) => boolean): string[] {
  const results: string[] = [];

  const walk = (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (DEFAULT_SKIP_DIRS.has(entry.name)) continue;
        walk(full);
      } else if (entry.isFile() && isMarkdownFile(full)) {
        if (shouldSkipFile && shouldSkipFile(full)) continue;
        results.push(full);
      }
    }
  };

  walk(root);
  return results;
}

function matchesException(
  exceptions: ExceptionEntry[] | undefined,
  sourceFile: string,
  root: string,
  target: string,
): boolean {
  if (!exceptions || exceptions.length === 0) return false;
  const relSource = path.relative(root, sourceFile).split(path.sep).join('/');
  for (const ex of exceptions) {
    if (ex.file && ex.file !== relSource) continue;
    if (ex.target) {
      if (target === ex.target) return true;
      if (ex.target.endsWith('*') && target.startsWith(ex.target.slice(0, -1))) return true;
      continue;
    }
    // Exception with only a file matches all links in that file.
    if (ex.file) return true;
  }
  return false;
}

function resolveTargetFile(
  sourceFile: string,
  targetPath: string,
  root: string,
): { file: string | null; isDirectory: boolean } {
  const decoded = safeDecode(targetPath);
  const baseDir = path.dirname(sourceFile);
  const resolved = decoded.startsWith('/')
    ? path.join(root, decoded.replace(/^\/+/, ''))
    : path.resolve(baseDir, decoded);

  // Ensure the resolved path stays within the repository root.
  const rel = path.relative(root, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return { file: null, isDirectory: false };
  }

  if (fs.existsSync(resolved)) {
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) {
      for (const candidate of ['README.md', 'index.md', 'readme.md']) {
        const candidatePath = path.join(resolved, candidate);
        if (fs.existsSync(candidatePath)) {
          return { file: candidatePath, isDirectory: true };
        }
      }
      return { file: resolved, isDirectory: true };
    }
    return { file: resolved, isDirectory: false };
  }

  // Try common Markdown extensions if the target has no extension.
  if (!path.extname(resolved)) {
    for (const ext of ['.md', '.markdown', '.mdx']) {
      const candidate = resolved + ext;
      if (fs.existsSync(candidate)) {
        return { file: candidate, isDirectory: false };
      }
    }
  }

  return { file: null, isDirectory: false };
}

export function validateDocs(options: ValidatorOptions): ValidationResult {
  const { root, exceptions, shouldSkipFile } = options;
  const files = listMarkdownFiles(root, shouldSkipFile);
  const headingCache = new Map<string, Set<string>>();

  const getHeadings = (file: string): Set<string> => {
    let cached = headingCache.get(file);
    if (!cached) {
      const content = fs.readFileSync(file, 'utf8');
      cached = extractHeadingSlugs(content);
      headingCache.set(file, cached);
    }
    return cached;
  };

  const broken: LinkReference[] = [];
  const ignored: LinkReference[] = [];
  let checkedLinks = 0;

  for (const sourceFile of files) {
    const content = fs.readFileSync(sourceFile, 'utf8');
    const links = extractLinks(content);

    for (const link of links) {
      const target = link.target.trim();
      if (!target) continue;

      if (isExternal(target)) {
        ignored.push({ sourceFile, line: link.line, target, text: link.text });
        continue;
      }

      if (matchesException(exceptions, sourceFile, root, target)) {
        ignored.push({ sourceFile, line: link.line, target, text: link.text });
        continue;
      }

      checkedLinks++;

      const [rawPath, rawFragment] = splitFragment(target);
      const fragment = rawFragment ? safeDecode(rawFragment) : undefined;

      // Pure fragment link: validate against the current file's headings.
      if (!rawPath) {
        if (fragment) {
          const slugs = getHeadings(sourceFile);
          if (!slugs.has(fragment.toLowerCase())) {
            broken.push({ sourceFile, line: link.line, target, text: link.text });
          }
        }
        continue;
      }

      const { file: resolvedFile } = resolveTargetFile(sourceFile, rawPath, root);
      if (!resolvedFile) {
        broken.push({ sourceFile, line: link.line, target, text: link.text });
        continue;
      }

      if (fragment) {
        if (isMarkdownFile(resolvedFile)) {
          const slugs = getHeadings(resolvedFile);
          if (!slugs.has(fragment.toLowerCase())) {
            broken.push({ sourceFile, line: link.line, target, text: link.text });
          }
        }
        // Fragments on non-Markdown files are not validated.
      }
    }
  }

  return {
    checkedFiles: files.length,
    checkedLinks,
    broken,
    ignored,
  };
}

function splitFragment(target: string): [string, string | undefined] {
  const hashIndex = target.indexOf('#');
  if (hashIndex === -1) return [target, undefined];
  return [target.slice(0, hashIndex), target.slice(hashIndex + 1)];
}

function loadExceptions(file: string): ExceptionEntry[] {
  if (!fs.existsSync(file)) return [];
  const raw = fs.readFileSync(file, 'utf8');
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as ExceptionEntry[];
    if (parsed && Array.isArray(parsed.exceptions)) return parsed.exceptions as ExceptionEntry[];
  } catch {
    // Fall back to simple line-based format: `file|target|reason`.
    return raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => {
        const [filePart, targetPart, reason] = l.split('|').map((s) => s.trim());
        return { file: filePart || undefined, target: targetPart || undefined, reason };
      });
  }
  return [];
}

function parseArgs(argv: string[]): { root: string; exceptions?: string } {
  let root = process.cwd();
  let exceptions: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root' && argv[i + 1]) {
      root = path.resolve(argv[++i]);
    } else if (arg === '--exceptions' && argv[i + 1]) {
      exceptions = path.resolve(argv[++i]);
    }
  }
  return { root, exceptions };
}

function main(): void {
  const { root, exceptions } = parseArgs(process.argv.slice(2));
  const exceptionEntries = exceptions ? loadExceptions(exceptions) : undefined;

  const result = validateDocs({ root, exceptions: exceptionEntries });

  if (result.broken.length > 0) {
    console.error(
      `Found ${result.broken.length} broken repository-local Markdown link(s) across ${result.checkedFiles} file(s):`,
    );
    for (const ref of result.broken) {
      const rel = path.relative(root, ref.sourceFile).split(path.sep).join('/');
      console.error(`  ${rel}:${ref.line}  [${ref.text}](${ref.target})`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    `Validated ${result.checkedLinks} repository-local link(s) across ${result.checkedFiles} file(s); no broken links found.`,
  );
}

if (require.main === module) {
  main();
}
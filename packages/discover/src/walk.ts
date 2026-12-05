import fs from "node:fs";
import path from "node:path";

/**
 * Directories never worth walking: build output, dependency trees, VCS data
 * and nested checkouts. A nested checkout inside the repository is a different
 * repository, and treating its files as part of this one produces findings
 * that belong to a different project.
 *
 * `.aee` holds the artifacts this tool writes. A repository that commits its
 * own scorecard must not be measured against that scorecard, or the tool
 * measures its own output and the score never settles.
 */
export const SKIP_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  ".worktrees",
  "worktrees",
  ".aee",
  "dist",
  "build",
  ".next",
  ".turbo",
  "target",
  "vendor",
  ".venv",
  "venv",
  "__pycache__",
  "coverage",
  ".output",
  ".cache",
  ".yarn",
  ".pnpm-store",
  ".svelte-kit",
  "out",
  ".gradle",
  ".terraform",
  "bower_components",
]);

/**
 * Documentation that belongs to a tool rather than to the repository. Links
 * inside these files point at the tool's own layout, not at this project.
 */
export const VENDORED_DOC_PREFIXES = [
  ".bmad-core/",
  ".kilocode/",
  ".claude/",
  ".cursor/",
  ".windsurf/",
  ".openhands/",
  ".opencode/cache/",
  ".specify/",
  ".specify copy/",
  "dist/",
  "build/",
  ".next/",
];

/** Markdown that describes history rather than the current system. */
export const ARCHIVE_DOC_PATTERN =
  /^(audits\/|docs\/plans\/|docs\/adrs\/|docs\/retros\/|docs\/references\/|docs\/bench-eval-|docs\/competitive-landscape\.md$)/;

export function isVendoredDoc(relativePath: string): boolean {
  return VENDORED_DOC_PREFIXES.some((prefix) =>
    relativePath.startsWith(prefix),
  );
}

export function isArchiveDoc(relativePath: string): boolean {
  return ARCHIVE_DOC_PATTERN.test(relativePath);
}

export interface WalkOptions {
  /** Extra directory names to skip, on top of SKIP_DIRECTORIES. */
  skip?: string[];
}

/**
 * List every file under a root, in a stable order.
 *
 * The order is deterministic because the score must be reproducible: the same
 * repository state has to produce the same report, byte for byte.
 */
export function walkFiles(root: string, options: WalkOptions = {}): string[] {
  const skip = new Set([...SKIP_DIRECTORIES, ...(options.skip ?? [])]);
  const out: string[] = [];
  const stack: string[] = [root];
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (skip.has(entry.name)) continue;
        // A nested checkout is a different repository.
        if (fs.existsSync(path.join(full, ".git"))) continue;
        stack.push(full);
      } else if (entry.isFile()) {
        out.push(full);
      }
    }
  }
  return out.sort();
}

import fs from "node:fs";
import path from "node:path";
import type { RepoModel } from "@aee/discover";

export type PathStatus = "resolved" | "missing" | "ambiguous";

export interface PathResolution {
  status: PathStatus;
  /** Repository-relative path when the file was found. */
  resolvedAt: string | null;
  /** How many places carry that file name. */
  candidates: number;
}

/** File extensions that can plausibly appear as a documented path. */
const PATH_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "go",
  "py",
  "rb",
  "rs",
  "java",
  "kt",
  "cs",
  "php",
  "sh",
  "bash",
  "zsh",
  "md",
  "mdx",
  "yaml",
  "yml",
  "toml",
  "json",
  "jsonc",
  "sql",
  "css",
  "scss",
  "html",
  "xml",
  "proto",
  "tf",
  "tfvars",
  "gradle",
  "lock",
  "txt",
  "cfg",
  "ini",
  "conf",
  "env",
  "gitignore",
  "dockerfile",
  "makefile",
  "justfile",
  "tsconfig",
]);

/**
 * Values that look like paths but are not.
 *
 * Each rule here was added after a measured false positive. They are the
 * difference between a useful signal and noise.
 */
export function isPathShaped(value: string): boolean {
  if (value.length < 2 || value.length > 180) return false;
  if (value.includes(" ")) return false;
  if (/[*?~<>{}]/.test(value)) return false;
  if (value.includes("$")) return false;
  if (value.startsWith("/") || value.startsWith("@") || value.includes("://"))
    return false;
  if (value.includes("[")) return false;
  if (value.includes("..")) return false;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return false;
  const extension = value.slice(dot + 1).toLowerCase();
  if (!PATH_EXTENSIONS.has(extension)) return false;
  const stem = value.slice(0, dot);
  if (!stem.includes("/") && !/^[A-Za-z0-9_-]+$/.test(stem)) return false;
  return true;
}

/**
 * Resolve a path claim against the repository.
 *
 * The cascade is ordered by how likely each root is to be what the author
 * meant: the repository root, the document's own directory, every ancestor of
 * that directory, each surface root, and finally a name search.
 *
 * A claim that resolves to nothing but whose file name exists elsewhere is
 * `ambiguous` rather than `missing`: the file exists, but the path as written
 * does not resolve, so an agent following it has to guess the root.
 */
export function resolvePathClaim(
  repo: RepoModel,
  documentRelativePath: string,
  value: string,
): PathResolution {
  const documentDir = path.dirname(path.join(repo.root, documentRelativePath));
  const candidates: string[] = [path.resolve(repo.root, value)];
  candidates.push(path.resolve(documentDir, value));

  let dir = documentDir;
  while (dir.startsWith(repo.root)) {
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
    candidates.push(path.resolve(dir, value));
  }
  for (const surface of repo.surfaces) {
    candidates.push(path.resolve(surface.absolute, value));
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return {
        status: "resolved",
        resolvedAt: path
          .relative(repo.root, candidate)
          .split(path.sep)
          .join("/"),
        candidates: 1,
      };
    }
  }

  const base = value.split("/").pop() as string;
  const hits = repo.basenameIndex.get(base) ?? [];
  if (hits.length === 0)
    return { status: "missing", resolvedAt: null, candidates: 0 };
  return {
    status: "ambiguous",
    resolvedAt: path
      .relative(repo.root, hits[0] as string)
      .split(path.sep)
      .join("/"),
    candidates: hits.length,
  };
}

/**
 * The first path segment of a claim. When that directory does not exist, the
 * claim cannot resolve no matter which root is meant, so it is missing rather
 * than ambiguous.
 */
export function topSegmentExists(repo: RepoModel, value: string): boolean {
  // A bare file name is resolved by the name search, not by a directory rule.
  // Only a claim with a directory component can name a directory that is gone.
  if (!value.includes("/")) return true;
  const top = value.split("/")[0] as string;
  return fs.existsSync(path.resolve(repo.root, top));
}

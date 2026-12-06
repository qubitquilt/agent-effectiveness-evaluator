import fs from "node:fs";
import path from "node:path";
import type { DocFile, RepoModel } from "@aee/discover";

const LINK_PATTERN = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const HEADING_PATTERN = /^#{1,6}\s+(.+)$/gm;
const FENCE_PATTERN = /^([ \t]*)(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n?\1\2/gm;

export interface LinkRef {
  href: string;
  line: number;
  /** Repository-relative path the link points at, when it points inside the repo. */
  target: string | null;
  anchor: string | null;
  exists: boolean;
}

/**
 * GitHub's heading slug: lowercase, drop punctuation, spaces become hyphens.
 * A heading renamed from `Output format` to `Output format (what the model
 * must emit)` changes its slug, which silently breaks every anchor that
 * pointed at the old one.
 */
export function slugify(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");
}

/** Every anchor target a document defines, ignoring fenced code blocks. */
export function headingSlugs(text: string): Set<string> {
  const withoutFences = text.replace(FENCE_PATTERN, "");
  const slugs = new Set<string>();
  HEADING_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = HEADING_PATTERN.exec(withoutFences)) !== null) {
    slugs.add(slugify(match[1] ?? ""));
  }
  return slugs;
}

/**
 * Strip a `:line` suffix and a trailing slash from a link target.
 *
 * `src/backup.ts:190` is a file reference with a line number, not a filename
 * that contains a colon.
 */
export function normalizeTarget(raw: string): {
  path: string;
  anchor: string | null;
} {
  const hash = raw.indexOf("#");
  const pathPart = hash >= 0 ? raw.slice(0, hash) : raw;
  const anchor = hash >= 0 ? raw.slice(hash + 1) : null;
  let cleaned = pathPart.replace(/:\d+(:\d+)?$/, "");
  if (cleaned.endsWith("/")) cleaned = cleaned.slice(0, -1);
  return { path: cleaned, anchor: anchor && anchor.length > 0 ? anchor : null };
}

/**
 * The character spans of the markdown link labels in a document.
 *
 * A label names the link. `See [`persona.md`](./persona.md)` puts a
 * path-shaped word in the text and points at the file in the href, and the
 * href is what resolves. A backticked value inside a label is therefore a
 * label and not a reference to a file.
 */
export function linkLabelSpans(text: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  LINK_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LINK_PATTERN.exec(text)) !== null) {
    const close = match[0].indexOf("]");
    if (close < 0) continue;
    spans.push([match.index, match.index + close + 1]);
  }
  return spans;
}

/**
 * Resolve a link the way an agent would try it: relative to the document
 * first, then to each ancestor directory, then to the repository root.
 */
export function resolveLinkTarget(
  repo: RepoModel,
  doc: DocFile,
  target: string,
): string | null {
  if (target.startsWith("@/")) return null;
  if (target.includes("...")) return null;

  const documentDir = path.dirname(doc.absolute);
  const candidates: string[] = [path.resolve(documentDir, target)];
  let dir = documentDir;
  while (dir.startsWith(repo.root)) {
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
    candidates.push(path.resolve(dir, target));
  }
  candidates.push(path.resolve(repo.root, target));

  for (const candidate of candidates) {
    if (!candidate.startsWith(repo.root + path.sep) && candidate !== repo.root)
      continue;
    if (fs.existsSync(candidate)) {
      return path.relative(repo.root, candidate).split(path.sep).join("/");
    }
  }
  return null;
}

/** Every link in a document, resolved where possible. */
export function extractLinks(repo: RepoModel, doc: DocFile): LinkRef[] {
  const refs: LinkRef[] = [];
  LINK_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LINK_PATTERN.exec(doc.text)) !== null) {
    const href = match[1] ?? "";
    if (/^(https?:|mailto:|tel:|data:|#)/i.test(href)) continue;
    if (href.startsWith("@/") || href.includes("...")) continue;
    const { path: rawPath, anchor } = normalizeTarget(href);
    if (!rawPath) continue;
    const resolved = resolveLinkTarget(repo, doc, rawPath);
    refs.push({
      href,
      line: doc.text.slice(0, match.index).split("\n").length,
      target: resolved,
      anchor,
      exists: resolved !== null,
    });
  }
  return refs;
}

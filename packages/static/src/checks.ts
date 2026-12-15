import fs from "node:fs";
import path from "node:path";
import type {
  Band,
  CheckId,
  CheckResult,
  Finding,
  PillarId,
  Severity,
  ThresholdSet,
} from "@aee/core";
import {
  ARCHIVE_DOC_PATTERN,
  type DocFile,
  type RepoModel,
} from "@aee/discover";
import {
  classifyCommand,
  cloneRepositoryName,
  extractCommandLinesWithSource,
  type ExtractedCommandLine,
  targetExists,
} from "./commands.js";
import { extractLinks, headingSlugs, linkLabelSpans } from "./links.js";
import { isPathShaped, resolvePathClaim, topSegmentExists } from "./paths.js";

const BACKTICK_PATTERN = /`([^`\n]{2,200})`/g;

export interface StaticAnalysis {
  checks: CheckResult[];
  findings: Finding[];
  coverage: {
    links: number;
    anchors: number;
    pathClaims: number;
    commands: number;
    /**
     * The measured rates the thresholds are derived from.
     *
     * They live here so that the calibration set is measured by the same code
     * that reports them, and a threshold is never derived by hand.
     */
    pathMissingPer1k: number;
    pathAmbiguousPer1k: number;
  };
}

/**
 * Which band a document belongs to.
 *
 * The band decides how much a defect there costs. A wrong path in AGENTS.md is
 * hit on every task; the same defect in a plan nobody re-reads is not.
 */
export function bandFor(file: string | null): Band {
  if (!file) return "repo";
  if (/^(AGENTS|CLAUDE|GEMINI)\.md$/.test(file)) return "always";
  if (file === "README.md") return "always";
  if (ARCHIVE_DOC_PATTERN.test(file)) return "archive";
  if (/README\.md$/.test(file)) return "surface";
  return "active";
}

function makeCheck(
  id: CheckId,
  pillar: PillarId,
  title: string,
  band: Band,
  applicable: boolean,
  findings: Finding[],
  detail: string,
): CheckResult {
  // An archived document is a historical record. A command in a snapshot of
  // a run from last month is not something an agent will hit, so it is
  // reported and it never fails a check.
  const failing = findings.filter(
    (f) =>
      (f.severity === "degrade" || f.severity === "blocker") &&
      f.band !== "archive",
  );
  return {
    id,
    pillar,
    title,
    band,
    applicable,
    pass: applicable ? failing.length === 0 : true,
    detail,
    findings,
  };
}

/** Backticked values that look like a file path. */
function pathClaims(doc: DocFile): { value: string; line: number }[] {
  const out: { value: string; line: number }[] = [];
  const labels = linkLabelSpans(doc.text);
  BACKTICK_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = BACKTICK_PATTERN.exec(doc.text)) !== null) {
    const index = match.index;
    // A label names the link, and the href is what the link check resolves.
    // A path-shaped word in the text of a link is not a claim about a file.
    if (labels.some(([start, end]) => index >= start && index < end)) continue;
    const value = (match[1] ?? "").trim();
    if (!isPathShaped(value)) continue;
    // A name repeated in one document is a pattern, not a file reference.
    const base = value.split("/").pop() as string;
    const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const repeats = (doc.text.match(new RegExp("`" + escaped + "`", "g")) ?? [])
      .length;
    if (repeats > 1) continue;
    out.push({
      value,
      line: doc.text.slice(0, index).split("\n").length,
    });
  }
  return out;
}

/** Files an agent entry file points at, and the surface documents it reaches. */
function reachableDocs(repo: RepoModel): Set<string> {
  const docSet = new Set(repo.docs.map((d) => d.relative));
  const seen = new Set<string>();
  const stack = repo.rootEntries.map((d) =>
    path.relative(repo.root, d).split(path.sep).join("/"),
  );
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (seen.has(current)) continue;
    seen.add(current);
    const absolute = path.resolve(repo.root, current);
    let text: string | null = null;
    try {
      text = fs.readFileSync(absolute, "utf8");
    } catch {
      continue;
    }
    const doc = repo.docs.find((d) => d.relative === current);
    if (!doc) continue;
    for (const ref of extractLinks(repo, doc)) {
      if (!ref.target) continue;
      if (!docSet.has(ref.target)) continue;
      if (!seen.has(ref.target)) stack.push(ref.target);
    }
    void text;
  }
  return seen;
}

/**
 * The name this repository clones under, derived from its content.
 *
 * Only the root package name counts. The checkout directory name is
 * deliberately excluded: the score must not depend on where the
 * repository happens to sit on disk, or the same content scanned from
 * two directory names scores differently under one input digest. The
 * owner in a clone URL is likewise never compared: clone instructions
 * are routinely written with a placeholder owner. A repository with no
 * root package name resolves no clone as its own; block scope still
 * bounds the error to the cloning block.
 */
function selfRepositoryNames(repo: RepoModel): Set<string> {
  const names = new Set<string>();
  if (repo.rootPackageName) {
    const unscoped = repo.rootPackageName
      .split("/")
      .filter(Boolean)
      .pop() as string;
    names.add(unscoped.toLowerCase());
  }
  return names;
}

/**
 * Whether a command sits in a block that clones another repository.
 *
 * The scope is the fenced block, not the document. Cloning this repository
 * is a setup instruction and suppresses nothing, wherever the clone sits.
 * A clone target that names no repository, such as `<repo-url>`, is
 * treated as another repository within its block: the block gives the
 * reader no way to tell, and a false claim there is the cheaper error to
 * suppress than to report.
 */
function blockIsExternalClone(
  entry: ExtractedCommandLine,
  selfNames: Set<string>,
): boolean {
  if (entry.source !== "fenced") return false;
  return entry.cloneTargets.some((target) => {
    const name = cloneRepositoryName(target);
    return !name || !selfNames.has(name.toLowerCase());
  });
}

export function runStaticAnalysis(
  repo: RepoModel,
  thresholds: ThresholdSet,
): StaticAnalysis {
  const findings: Finding[] = [];
  const checks: CheckResult[] = [];
  const coverage = {
    links: 0,
    anchors: 0,
    pathClaims: 0,
    commands: 0,
    pathMissingPer1k: 0,
    pathAmbiguousPer1k: 0,
  };

  const addFinding = (
    check: CheckId,
    severity: Severity,
    file: string | null,
    line: number | null,
    detail: string,
    evidence: string | null,
  ) => {
    findings.push({
      check,
      severity,
      file,
      line,
      detail,
      evidence,
      band: bandFor(file),
    });
  };

  // ---------------------------------------------------------------- links
  const brokenLinks: Finding[] = [];
  const brokenAnchors: Finding[] = [];
  const anchorSlugs = new Map<string, Set<string>>();
  for (const doc of repo.docs) {
    for (const ref of extractLinks(repo, doc)) {
      coverage.links++;
      if (!ref.exists) {
        brokenLinks.push({
          check: "link-integrity-always",
          severity: bandFor(doc.relative) === "always" ? "degrade" : "cosmetic",
          file: doc.relative,
          line: ref.line,
          detail: `broken link -> ${ref.href}`,
          evidence: ref.href,
          band: bandFor(doc.relative),
        });
        continue;
      }
      if (!ref.anchor) continue;
      coverage.anchors++;
      const target = path.resolve(repo.root, ref.target as string);
      let slugs = anchorSlugs.get(target);
      if (!slugs) {
        let text = "";
        try {
          text = fs.readFileSync(target, "utf8");
        } catch {
          text = "";
        }
        slugs = headingSlugs(text);
        anchorSlugs.set(target, slugs);
      }
      if (!slugs.has(ref.anchor.toLowerCase())) {
        brokenAnchors.push({
          check: "link-anchor-always",
          severity: bandFor(doc.relative) === "always" ? "degrade" : "cosmetic",
          file: doc.relative,
          line: ref.line,
          detail: `missing heading "#${ref.anchor}" in ${ref.target}`,
          evidence: ref.href,
          band: bandFor(doc.relative),
        });
      }
    }
  }

  const alwaysBrokenLinks = brokenLinks.filter((f) => f.band === "always");
  const alwaysBrokenAnchors = brokenAnchors.filter((f) => f.band === "always");
  for (const f of alwaysBrokenLinks)
    addFinding(f.check, f.severity, f.file, f.line, f.detail, f.evidence);
  for (const f of alwaysBrokenAnchors)
    addFinding(f.check, f.severity, f.file, f.line, f.detail, f.evidence);
  checks.push(
    makeCheck(
      "link-integrity-always",
      "accuracy",
      "Every link in an always-loaded document resolves",
      "always",
      repo.rootEntries.length > 0,
      alwaysBrokenLinks,
      alwaysBrokenLinks.length === 0
        ? "all links in always-loaded documents resolve"
        : `${alwaysBrokenLinks.length} broken link(s) in always-loaded documents`,
    ),
  );
  checks.push(
    makeCheck(
      "link-anchor-always",
      "accuracy",
      "Every anchor in an always-loaded document exists",
      "always",
      repo.rootEntries.length > 0,
      alwaysBrokenAnchors,
      alwaysBrokenAnchors.length === 0
        ? "all anchors in always-loaded documents exist"
        : `${alwaysBrokenAnchors.length} stale anchor(s) in always-loaded documents`,
    ),
  );

  // ---------------------------------------------------------------- paths
  const missingPaths: Finding[] = [];
  const ambiguousPaths: Finding[] = [];
  for (const doc of repo.docs) {
    for (const claim of pathClaims(doc)) {
      coverage.pathClaims++;
      const resolution = resolvePathClaim(repo, doc.relative, claim.value);
      if (resolution.status === "resolved") continue;
      const topMissing = !topSegmentExists(repo, claim.value);
      if (resolution.status === "missing" || topMissing) {
        missingPaths.push({
          check: "path-missing-always",
          severity: "degrade",
          file: doc.relative,
          line: claim.line,
          detail: `path not found -> ${claim.value}${topMissing && resolution.candidates > 0 ? ` (top-level directory "${claim.value.split("/")[0]}" does not exist)` : ""}`,
          evidence: claim.value,
          band: bandFor(doc.relative),
        });
      } else {
        ambiguousPaths.push({
          check: "path-ambiguous-rate",
          severity: "cosmetic",
          file: doc.relative,
          line: claim.line,
          detail: `${claim.value} exists at ${resolution.candidates} other location(s); the documented path does not resolve as written`,
          evidence: claim.value,
          band: bandFor(doc.relative),
        });
      }
    }
  }
  const alwaysMissing = missingPaths.filter((f) => f.band === "always");
  for (const f of alwaysMissing)
    addFinding(f.check, f.severity, f.file, f.line, f.detail, f.evidence);
  checks.push(
    makeCheck(
      "path-missing-always",
      "accuracy",
      "Every path in an always-loaded document exists",
      "always",
      repo.rootEntries.length > 0,
      alwaysMissing,
      alwaysMissing.length === 0
        ? "all paths in always-loaded documents exist"
        : `${alwaysMissing.length} missing path(s) in always-loaded documents`,
    ),
  );

  const onDemand = ["surface", "active"];
  const missingOnDemand = missingPaths.filter((f) =>
    onDemand.includes(f.band),
  ).length;
  const ambiguousOnDemand = ambiguousPaths.filter((f) =>
    onDemand.includes(f.band),
  ).length;
  const missingRate = Math.round(
    (1000 * missingOnDemand) / Math.max(1, coverage.pathClaims),
  );
  const ambiguousRate = Math.round(
    (1000 * ambiguousOnDemand) / Math.max(1, coverage.pathClaims),
  );
  coverage.pathMissingPer1k = missingRate;
  coverage.pathAmbiguousPer1k = ambiguousRate;
  const missingOnDemandFindings = missingPaths.filter((f) =>
    onDemand.includes(f.band),
  );
  const ambiguousOnDemandFindings = ambiguousPaths.filter((f) =>
    onDemand.includes(f.band),
  );
  checks.push(
    makeCheck(
      "path-missing-rate",
      "accuracy",
      "Missing-path rate in on-demand documents stays under the calibration threshold",
      "active",
      coverage.pathClaims > 0,
      missingOnDemandFindings,
      `${missingRate} per 1000 path claims (threshold ${thresholds.pathMissingPer1k})`,
    ),
  );
  checks[checks.length - 1]!.pass =
    coverage.pathClaims === 0 || missingRate <= thresholds.pathMissingPer1k;
  checks.push(
    makeCheck(
      "path-ambiguous-rate",
      "accuracy",
      "Ambiguous-path rate in on-demand documents stays under the calibration threshold",
      "active",
      coverage.pathClaims > 0,
      ambiguousOnDemandFindings,
      `${ambiguousRate} per 1000 path claims (threshold ${thresholds.pathAmbiguousPer1k})`,
    ),
  );
  checks[checks.length - 1]!.pass =
    coverage.pathClaims === 0 || ambiguousRate <= thresholds.pathAmbiguousPer1k;

  // ---------------------------------------------------------------- commands
  const allCommandClaims: Finding[] = [];
  const selfNames = selfRepositoryNames(repo);
  for (const doc of repo.docs) {
    for (const entry of extractCommandLinesWithSource(doc.text)) {
      const external = blockIsExternalClone(entry, selfNames);
      const claim = classifyCommand(entry.text, entry.source);
      if (!claim) continue;
      coverage.commands++;
      if (claim.kind === "manifest-path") {
        const target = claim.path as string;
        const direct = fs.existsSync(path.resolve(repo.root, target));
        const relative = fs.existsSync(
          path.resolve(path.dirname(doc.absolute), target),
        );
        if (direct || relative) continue;
        const base = target.split("/").pop() as string;
        const hits = repo.basenameIndex.get(base) ?? [];
        const severity: Severity =
          external || claim.source === "inline" || hits.length > 0
            ? "cosmetic"
            : "degrade";
        allCommandClaims.push({
          check: "command-claim-always",
          severity,
          file: doc.relative,
          line: null,
          detail: `manifest path not found -> ${target}`,
          evidence: claim.raw,
          band: bandFor(doc.relative),
        });
        continue;
      }
      if (
        claim.kind === "script" &&
        repo.dependencyBins.has(claim.target ?? "")
      )
        continue;
      if (targetExists(repo, claim)) continue;
      const severity: Severity =
        external || claim.source === "inline" ? "cosmetic" : "degrade";
      allCommandClaims.push({
        check: "command-claim-always",
        severity,
        file: doc.relative,
        line: null,
        detail: `"${claim.target}" does not resolve to a script, target, or dependency in this repository${external ? " (in the same block as a clone of another repository)" : ""}`,
        evidence: claim.raw,
        band: bandFor(doc.relative),
      });
    }
  }
  const alwaysUnresolved = allCommandClaims.filter(
    (f) =>
      f.band === "always" &&
      (f.severity === "degrade" || f.severity === "blocker"),
  );
  for (const f of alwaysUnresolved)
    addFinding(f.check, f.severity, f.file, f.line, f.detail, f.evidence);
  checks.push(
    makeCheck(
      "command-claim-always",
      "accuracy",
      "Every command in an always-loaded document resolves",
      "always",
      repo.rootEntries.length > 0,
      alwaysUnresolved,
      alwaysUnresolved.length === 0
        ? "all commands in always-loaded documents resolve"
        : `${alwaysUnresolved.length} unresolvable command(s) in always-loaded documents`,
    ),
  );

  // ---------------------------------------------------------------- entry files
  const rootRelative = repo.rootEntries.map((f) =>
    path.relative(repo.root, f).split(path.sep).join("/"),
  );
  checks.push(
    makeCheck(
      "entry-present",
      "orientation",
      "The repository root carries a document an agent loads",
      "repo",
      true,
      rootRelative.length === 0
        ? [
            {
              check: "entry-present",
              severity: "blocker",
              file: null,
              line: null,
              detail:
                "no AGENTS.md, CLAUDE.md, GEMINI.md, README.md, or CONTRIBUTING.md at the repository root",
              evidence: null,
              band: "repo",
            },
          ]
        : [],
      rootRelative.length === 0
        ? "no root document for an agent to load"
        : `root document(s): ${rootRelative.join(", ")}`,
    ),
  );

  const agentRelative = repo.agentEntries.map((f) =>
    path.relative(repo.root, f).split(path.sep).join("/"),
  );
  checks.push(
    makeCheck(
      "agent-entry-file",
      "orientation",
      "A dedicated agent guide exists at the repository root",
      "repo",
      true,
      [],
      agentRelative.length === 0
        ? "no AGENTS.md, CLAUDE.md, GEMINI.md, or .cursorrules"
        : `agent guide(s): ${agentRelative.join(", ")}`,
    ),
  );
  checks[checks.length - 1]!.pass = agentRelative.length > 0;

  const sizeFindings: Finding[] = [];
  for (const entry of repo.rootEntries) {
    const relative = path.relative(repo.root, entry).split(path.sep).join("/");
    let text = "";
    try {
      text = fs.readFileSync(entry, "utf8");
    } catch {
      continue;
    }
    const lines = text.split("\n").length;
    const isPointer = lines <= 3 && /^@\S+/m.test(text);
    if (isPointer) continue;
    if (lines < thresholds.entryMinLines || lines > thresholds.entryMaxLines) {
      sizeFindings.push({
        check: "entry-size",
        severity: lines > thresholds.entryMaxLines ? "degrade" : "cosmetic",
        file: relative,
        line: null,
        detail: `entry file is ${lines} lines (expected ${thresholds.entryMinLines}-${thresholds.entryMaxLines})`,
        evidence: null,
        band: "always",
      });
    }
  }
  for (const f of sizeFindings)
    addFinding(f.check, f.severity, f.file, f.line, f.detail, f.evidence);
  checks.push(
    makeCheck(
      "entry-size",
      "orientation",
      "Agent entry files fit a single read",
      "always",
      repo.agentEntries.length > 0,
      sizeFindings,
      sizeFindings.length === 0
        ? `all entry files within ${thresholds.entryMinLines}-${thresholds.entryMaxLines} lines`
        : sizeFindings.map((f) => f.detail).join("; "),
    ),
  );

  const dupFindings: Finding[] = [];
  const bodies = repo.agentEntries.map((entry) => {
    let text = "";
    try {
      text = fs.readFileSync(entry, "utf8");
    } catch {
      text = "";
    }
    return {
      relative: path.relative(repo.root, entry).split(path.sep).join("/"),
      lines: new Set(
        text
          .split("\n")
          .map((l) => l.trim())
          .filter((l) => l.length > 20),
      ),
    };
  });
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i] as { relative: string; lines: Set<string> };
      const b = bodies[j] as { relative: string; lines: Set<string> };
      if (a.lines.size === 0 || b.lines.size === 0) continue;
      let intersection = 0;
      for (const line of a.lines) if (b.lines.has(line)) intersection++;
      // Overlap coefficient, not Jaccard: two files that differ only in their
      // title line are still one file duplicated under two names.
      const smaller = Math.min(a.lines.size, b.lines.size);
      const ratio = smaller === 0 ? 0 : intersection / smaller;
      if (ratio > thresholds.entryDuplicateRatio) {
        dupFindings.push({
          check: "entry-duplication",
          severity: "degrade",
          file: a.relative,
          line: null,
          detail: `${a.relative} and ${b.relative} are ${Math.round(ratio * 100)}% identical; a fix to one will silently miss the other`,
          evidence: null,
          band: "always",
        });
      }
    }
  }
  for (const f of dupFindings)
    addFinding(f.check, f.severity, f.file, f.line, f.detail, f.evidence);
  checks.push(
    makeCheck(
      "entry-duplication",
      "orientation",
      "Agent entry files do not duplicate each other",
      "always",
      repo.agentEntries.length > 1,
      dupFindings,
      dupFindings.length === 0
        ? "no duplicated entry files"
        : dupFindings.map((f) => f.detail).join("; "),
    ),
  );

  // ---------------------------------------------------------------- reachability
  const reachabilityFindings: Finding[] = [];
  const reached = reachableDocs(repo);
  const loadBearing = repo.docs
    .filter((d) => !reached.has(d.relative))
    .filter(
      (d) =>
        repo.surfaces.some((s) => d.relative === `${s.relative}/README.md`) ||
        /(architecture|development|contributing)/i.test(d.relative),
    );
  for (const doc of loadBearing) {
    reachabilityFindings.push({
      check: "entry-reachability",
      severity: "degrade",
      file: doc.relative,
      line: null,
      detail: "load-bearing document is not reachable from the entry documents",
      evidence: null,
      band: bandFor(doc.relative),
    });
  }
  for (const f of reachabilityFindings)
    addFinding(f.check, f.severity, f.file, f.line, f.detail, f.evidence);
  checks.push(
    makeCheck(
      "entry-reachability",
      "orientation",
      "Load-bearing documents are reachable from the entry documents",
      "always",
      repo.rootEntries.length > 0,
      reachabilityFindings,
      reachabilityFindings.length === 0
        ? "every load-bearing document is reachable"
        : `${reachabilityFindings.length} unreachable load-bearing document(s)`,
    ),
  );

  // ---------------------------------------------------------------- configuration
  const configVars = repo.configVars.filter((v) => !v.testOnly);
  const uniqueVars = [...new Set(configVars.map((v) => v.name))];
  const undocumented = uniqueVars.filter(
    (name) =>
      !repo.envExampleVars.has(name) &&
      !new RegExp(`\\b${name}\\b`).test(repo.docText),
  );
  const undocumentedPercent =
    uniqueVars.length === 0
      ? 0
      : Math.round((100 * undocumented.length) / uniqueVars.length);
  checks.push(
    makeCheck(
      "env-documented",
      "accuracy",
      "Every configuration variable is declared or documented",
      "repo",
      uniqueVars.length > 0,
      [],
      `${undocumented.length}/${uniqueVars.length} configuration variables undocumented (${undocumentedPercent}%)`,
    ),
  );
  checks[checks.length - 1]!.pass = undocumented.length === 0;

  // ---------------------------------------------------------------- actionability
  const actionable = allCommandClaims.filter(
    (f) => f.severity === "degrade" || f.severity === "blocker",
  );
  // A command in an archived document is reported and never fails the check.
  const actionableCurrent = actionable.filter((f) => f.band !== "archive");
  const archivedCount = actionable.length - actionableCurrent.length;
  checks.push(
    makeCheck(
      "setup-commands-resolve",
      "actionability",
      "Every documented command resolves in this repository",
      "active",
      true,
      actionable,
      actionableCurrent.length === 0
        ? archivedCount > 0
          ? `every documented command resolves (${archivedCount} in archived documents, reported and not counted)`
          : "every documented command resolves"
        : `${actionableCurrent.length} unresolvable command(s) across all documentation${archivedCount > 0 ? ` (${archivedCount} more in archived documents, reported and not counted)` : ""}`,
    ),
  );

  const hasTest =
    repo.scriptNames.has("test") ||
    repo.makeTargets.has("test") ||
    repo.justTargets.has("test");
  const hasBuild =
    repo.scriptNames.has("build") ||
    repo.makeTargets.has("build") ||
    repo.justTargets.has("build");
  checks.push(
    makeCheck(
      "build-test-targets",
      "actionability",
      "The repository declares a build target and a test target",
      "repo",
      true,
      [],
      `build=${hasBuild} test=${hasTest}`,
    ),
  );
  checks[checks.length - 1]!.pass = hasBuild && hasTest;

  const hasLint =
    repo.scriptNames.has("lint") ||
    repo.scriptNames.has("format") ||
    repo.makeTargets.has("lint") ||
    repo.justTargets.has("lint");
  checks.push(
    makeCheck(
      "lint-command-declared",
      "actionability",
      "The repository declares a lint or format target",
      "repo",
      true,
      [],
      `lint=${hasLint}`,
    ),
  );
  checks[checks.length - 1]!.pass = hasLint;

  // ---------------------------------------------------------------- coverage
  const undocumentedServices = repo.services.filter((service) => {
    const base =
      service.kind === "compose"
        ? service.name
        : path.basename(path.dirname(service.name));
    const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return !new RegExp(escaped, "i").test(repo.docText);
  });
  const serviceFindings: Finding[] = undocumentedServices.map((service) => ({
    check: "service-documented",
    severity: "degrade",
    file: service.kind === "dockerfile" ? service.name : null,
    line: null,
    detail: `service "${service.name}" (${service.kind}) is not described in any document`,
    evidence: service.name,
    band: "repo",
  }));
  for (const f of serviceFindings)
    addFinding(f.check, f.severity, f.file, f.line, f.detail, f.evidence);
  checks.push(
    makeCheck(
      "service-documented",
      "coverage",
      "Every service is described in the documentation",
      "repo",
      repo.services.length > 0,
      serviceFindings,
      undocumentedServices.length === 0
        ? `all ${repo.services.length} service(s) described`
        : `${undocumentedServices.length} of ${repo.services.length} service(s) undocumented`,
    ),
  );

  const uncoveredSurfaces = repo.surfaces.filter((surface) => {
    if (surface.hasReadme) return false;
    return (
      !repo.docText.includes(surface.relative) &&
      !repo.docText.includes(`${path.basename(surface.relative)}/`)
    );
  });
  const surfaceFindings: Finding[] = uncoveredSurfaces.map((surface) => ({
    check: "surface-documented",
    severity: "degrade",
    file: surface.relative,
    line: null,
    detail: `package "${surface.relative}" has no README and no mention in any document`,
    evidence: surface.relative,
    band: "repo",
  }));
  for (const f of surfaceFindings)
    addFinding(f.check, f.severity, f.file, f.line, f.detail, f.evidence);
  checks.push(
    makeCheck(
      "surface-documented",
      "coverage",
      "Every package is described somewhere",
      "repo",
      repo.surfaces.length > 0,
      surfaceFindings,
      uncoveredSurfaces.length === 0
        ? `all ${repo.surfaces.length} package(s) described`
        : `${uncoveredSurfaces.length} of ${repo.surfaces.length} package(s) undescribed`,
    ),
  );

  const assumptionPattern =
    /(^|\n)#{1,6} .*(assumption|known gap|known unknown|open question|not documented|deferred)/i;
  // The register belongs to the repository, not to a fixture inside it.
  const assumptionDoc = repo.docs.find(
    (d) =>
      (d.relative.split("/").length <= 2 || d.relative.startsWith("docs/")) &&
      assumptionPattern.test(d.text),
  );
  checks.push(
    makeCheck(
      "assumption-register",
      "coverage",
      "The repository declares its assumptions and known gaps",
      "repo",
      true,
      [],
      assumptionDoc
        ? `declared in ${assumptionDoc.relative}`
        : "no assumptions or known-gaps section found",
    ),
  );
  checks[checks.length - 1]!.pass = assumptionDoc !== undefined;

  // Every finding the scan produced, including the ones a passing check still carries.
  const allFindings = checks.flatMap((check) => check.findings);
  return { checks, findings: allFindings, coverage };
}

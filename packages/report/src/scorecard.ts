import { createHash } from "node:crypto";
import {
  buildCalibration,
  computeBlockers,
  computeLevel,
  computeScore,
  weightSensitivity,
  type Band,
  type CoverageStats,
  type Scorecard,
  type ThresholdSet,
} from "@aee/core";
import type { RepoModel } from "@aee/discover";
import type { StaticAnalysis } from "@aee/static";
import type { ClaimEvidence } from "./claims.js";
import type { DecisionEvidence } from "./decisions.js";
import type { ProbeEvidence } from "./probe.js";

export interface BuildScorecardOptions {
  repo: RepoModel;
  analysis: StaticAnalysis;
  thresholds: ThresholdSet;
  calibrationSet: string;
  calibrationSize: number;
  /** Extra pillars measured by a later tier, merged into the composite. */
  extraChecks?: Scorecard["checks"];
}

/**
 * Hash of everything the score depends on.
 *
 * The same repository content must produce the same score, so this covers the
 * documentation text, the inventories, the thresholds, and the tool version.
 * It deliberately excludes timestamps and file modification times.
 */
export function computeInputDigest(
  repo: RepoModel,
  thresholds: ThresholdSet,
  version: string,
): string {
  const hash = createHash("sha256");
  hash.update(`aee/${version}\n`);
  for (const doc of [...repo.docs].sort((a, b) =>
    a.relative.localeCompare(b.relative),
  )) {
    hash.update(doc.relative);
    hash.update("\0");
    hash.update(createHash("sha256").update(doc.text).digest("hex"));
    hash.update("\n");
  }
  hash.update(`surfaces:${repo.surfaces.length}\n`);
  hash.update(`services:${repo.services.length}\n`);
  // The root package name decides whether a clone is this repository's
  // own, so the score depends on it and the digest must cover it.
  hash.update(`rootPackage:${repo.rootPackageName ?? ""}\n`);
  hash.update(`scripts:${[...repo.scriptNames].sort().join(",")}\n`);
  hash.update(`make:${[...repo.makeTargets].sort().join(",")}\n`);
  hash.update(
    `env:${[...new Set(repo.configVars.map((v) => v.name))].sort().join(",")}\n`,
  );
  hash.update(`thresholds:${JSON.stringify(thresholds)}\n`);
  return `sha256:${hash.digest("hex").slice(0, 32)}`;
}

/**
 * Record what the merged tiers measured, in the calibration block.
 *
 * One writer for both callers, the CLI scan and the fixture harness. Two
 * copies of this assignment would drift, and the drift would be invisible:
 * nothing downstream reads these fields while the score is computed.
 */
export function recordEvidenceCalibration(
  scorecard: Scorecard,
  evidence: {
    probeEvidence?: ProbeEvidence | null;
    decisionEvidence?: DecisionEvidence | null;
    claimEvidence?: ClaimEvidence | null;
  } = {},
): Scorecard {
  const { probeEvidence, decisionEvidence, claimEvidence } = evidence;
  if (probeEvidence) {
    scorecard.calibration.probeEvidence = {
      models: probeEvidence.models,
      repeats: probeEvidence.repeats,
      successRate: probeEvidence.successRate,
      surfaceCoverage: probeEvidence.surfaceCoverage,
      documentationContribution: probeEvidence.contribution,
    };
  }
  if (decisionEvidence) {
    scorecard.calibration.decisionEvidence = {
      model: decisionEvidence.model,
      answeredBy: decisionEvidence.answeredBy,
      routedBy: decisionEvidence.routedBy,
      required: decisionEvidence.required,
      documented: decisionEvidence.documented,
      cost: decisionEvidence.cost,
    };
  }
  if (claimEvidence) {
    scorecard.calibration.claimEvidence = {
      model: claimEvidence.model,
      answeredBy: claimEvidence.answeredBy,
      routedBy: claimEvidence.routedBy,
      claims: claimEvidence.claims,
      contradicted: claimEvidence.contradicted,
      unsettled: claimEvidence.unsettled,
      // The optional counts are written only when the claim tier checked
      // some, so a first-generation artifact keeps its exact block.
      ...(claimEvidence.optionalClaims > 0
        ? {
            optionalClaims: claimEvidence.optionalClaims,
            optionalContradicted: claimEvidence.optionalContradicted,
            optionalUnsettled: claimEvidence.optionalUnsettled,
          }
        : {}),
      cost: claimEvidence.cost,
    };
  }
  return scorecard;
}

/** Assemble the complete report from a repository model and a static analysis. */
export function buildScorecard(options: BuildScorecardOptions): Scorecard {
  const { repo, analysis, thresholds } = options;
  const checks = [...analysis.checks, ...(options.extraChecks ?? [])];

  const { pillars, score } = computeScore(checks);
  const blockers = computeBlockers(checks, thresholds.envBlockerPercent);
  const level = computeLevel(checks, blockers);
  const calibration = buildCalibration(
    options.calibrationSet,
    options.calibrationSize,
  );
  calibration.weightSensitivityPoints = weightSensitivity(checks);

  const findingsByBand: Record<Band, number> = {
    always: 0,
    repo: 0,
    surface: 0,
    active: 0,
    archive: 0,
  };
  // The findings of a check measured by a later tier count like any other.
  // The probe checks carry none, the decision check carries one per
  // configuration variable the documentation has to cover, and the claim
  // check carries one per documented default the code contradicts.
  const findings = [
    ...analysis.findings,
    ...(options.extraChecks ?? []).flatMap((check) => check.findings),
  ];
  for (const finding of findings) findingsByBand[finding.band]++;

  const coverage: CoverageStats = {
    files: repo.counts.files,
    docs: repo.counts.docs,
    links: analysis.coverage.links,
    anchors: analysis.coverage.anchors,
    pathClaims: analysis.coverage.pathClaims,
    commands: analysis.coverage.commands,
    configVars: repo.counts.configVars,
    services: repo.counts.services,
    packages: repo.counts.packages,
    checksApplicable: checks.filter((c) => c.applicable).length,
    checksTotal: checks.length,
    findingsByBand,
  };

  const notMeasured: Scorecard["notMeasured"] = [];
  for (const pillar of pillars) {
    if (pillar.score !== null) continue;
    notMeasured.push({
      pillar: pillar.id,
      reason: pillar.note ?? "not measured in this tier",
    });
  }

  return {
    schema: "aee-report/v1",
    repo: {
      root: repo.root,
      name: repo.name,
      files: repo.counts.files,
      docs: repo.counts.docs,
      surfaces: repo.surfaces.length,
      services: repo.counts.services,
      commands: repo.counts.commands,
      configVars: repo.counts.configVars,
    },
    inputDigest: computeInputDigest(repo, thresholds, "0.1.0"),
    score,
    level: level.level,
    levelName: level.name,
    blockingNextLevel: level.blockingNextLevel,
    blockers: level.blockers,
    pillars,
    checks,
    findings,
    notMeasured,
    coverage,
    thresholds,
    calibration,
  };
}

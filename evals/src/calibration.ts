import fs from "node:fs";
import path from "node:path";
import { buildModel } from "@aee/discover";
import { runStaticAnalysis } from "@aee/static";

/**
 * The calibration set.
 *
 * Eighteen repositories from the `qubitquilt` organisation. Every scan carries
 * the tag `qubitquilt-18` and the size 18 in its calibration block, so a
 * report always names the set its thresholds came from.
 */
export const CALIBRATION_SET = [
  "ai-investment-calculator",
  "boop",
  "booppr-web",
  "career-canvas",
  "chore-tracker",
  "dayone-monorepo",
  "GitLucky",
  "mindful-mosaic",
  "nvr-backup",
  "openchamber-booppr",
  "openchamber-kaneo",
  "pixel-quest",
  "pr-viewer",
  "qubit-quillt-web",
  "runpacks",
  "simple-scavenger-hunt",
  "SupaControl",
  "wave-1-finding-identity",
];

export interface CalibrationRow {
  repo: string;
  pathClaims: number;
  pathMissingPer1k: number;
  pathAmbiguousPer1k: number;
}

export interface CalibrationMeasurement {
  rows: CalibrationRow[];
  /** The 75th percentile of the measured distribution of missing paths. */
  pathMissingPer1k: number;
  /** The 75th percentile of the measured distribution of ambiguous paths. */
  pathAmbiguousPer1k: number;
}

/**
 * The 75th percentile of a measured distribution.
 *
 * The rank is `floor(p/100 * n)`, one-based, so the value is always one that
 * was measured. With eighteen observations the rank is the thirteenth, and
 * the threshold is the thirteenth smallest value in the set. The rule is the
 * one the shipped thresholds were derived with, so re-deriving them after a
 * change to the tool compares like with like.
 */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) throw new Error("a percentile needs observations");
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.floor((p / 100) * sorted.length));
  return sorted[rank - 1] as number;
}

/**
 * Measure the calibration set.
 *
 * The measurement is the same scan the report runs, so a threshold is
 * derived from the distribution the tool actually produces and never from a
 * number written down by hand.
 */
export function measureCalibrationSet(
  root: string,
  thresholds: Parameters<typeof runStaticAnalysis>[1],
): CalibrationMeasurement {
  const rows: CalibrationRow[] = [];
  for (const repo of CALIBRATION_SET) {
    const repoPath = path.join(root, repo);
    if (!fs.existsSync(repoPath)) {
      throw new Error(
        `the calibration repository ${repo} is not at ${repoPath}`,
      );
    }
    const model = buildModel(repoPath);
    const analysis = runStaticAnalysis(model, thresholds);
    rows.push({
      repo,
      pathClaims: analysis.coverage.pathClaims,
      pathMissingPer1k: analysis.coverage.pathMissingPer1k,
      pathAmbiguousPer1k: analysis.coverage.pathAmbiguousPer1k,
    });
  }
  return {
    rows,
    pathMissingPer1k: percentile(
      rows.map((row) => row.pathMissingPer1k),
      75,
    ),
    pathAmbiguousPer1k: percentile(
      rows.map((row) => row.pathAmbiguousPer1k),
      75,
    ),
  };
}

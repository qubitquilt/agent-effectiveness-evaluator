import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultThresholds, type ThresholdSet } from "@aee/core";
import { buildModel } from "@aee/discover";
import { buildScorecard } from "@aee/report";
import { runStaticAnalysis } from "@aee/static";
import { CALIBRATION_SET, measureCalibrationSet } from "./calibration.js";

/**
 * Re-derive the thresholds from the calibration set.
 *
 * The thresholds are calibration outputs. A change to the tool changes the
 * measured distribution, so the thresholds are re-derived from the same set
 * with the same rule, and the provenance string names the date the set was
 * measured on. Nothing here is derived by hand.
 */

const toolRoot = path.resolve(
  fileURLToPath(new URL("../../", import.meta.url)),
);
const thresholdsFile = path.join(toolRoot, "evals", "thresholds.json");

function readThresholds(): ThresholdSet {
  const parsed = JSON.parse(fs.readFileSync(thresholdsFile, "utf8")) as
    Partial<ThresholdSet> | undefined;
  if (!parsed) return defaultThresholds({});
  return {
    ...defaultThresholds(parsed.provenance ?? {}),
    ...parsed,
    provenance: parsed.provenance ?? {},
  };
}

/** Score one repository with a given set of thresholds. */
function score(root: string, repo: string, thresholds: ThresholdSet) {
  const model = buildModel(path.join(root, repo));
  const analysis = runStaticAnalysis(model, thresholds);
  const scorecard = buildScorecard({
    repo: model,
    analysis,
    thresholds,
    calibrationSet: "qubitquilt-18",
    calibrationSize: CALIBRATION_SET.length,
  });
  return { score: scorecard.score, level: scorecard.level };
}

function main(argv: string[]): number {
  const write = argv.includes("--write");
  const root =
    process.env.AEE_CALIBRATION_ROOT ??
    path.join(process.env.HOME ?? "", "code", "qubitquilt");
  const current = readThresholds();

  const measurement = measureCalibrationSet(root, current);
  const date = process.env.AEE_CALIBRATION_DATE ?? "2026-12-05";

  process.stdout.write(
    "| Repository | Path claims | Missing per 1000 | Ambiguous per 1000 |\n",
  );
  process.stdout.write("| --- | --- | --- | --- |\n");
  for (const row of measurement.rows) {
    process.stdout.write(
      `| ${row.repo} | ${row.pathClaims} | ${row.pathMissingPer1k} | ${row.pathAmbiguousPer1k} |\n`,
    );
  }
  process.stdout.write(
    `\np75 pathMissingPer1k: ${measurement.pathMissingPer1k}\n`,
  );
  process.stdout.write(
    `p75 pathAmbiguousPer1k: ${measurement.pathAmbiguousPer1k}\n`,
  );

  const provenance = {
    ...current.provenance,
    pathMissingPer1k: `p75 of the measured distribution across ${CALIBRATION_SET.length} qubitquilt repositories (${date})`,
    pathAmbiguousPer1k: `p75 of the measured distribution across ${CALIBRATION_SET.length} qubitquilt repositories (${date})`,
  };
  const next: ThresholdSet = {
    ...current,
    pathMissingPer1k: measurement.pathMissingPer1k,
    pathAmbiguousPer1k: measurement.pathAmbiguousPer1k,
    provenance,
  };

  process.stdout.write("\n| Repository | Score | Level |\n");
  process.stdout.write("| --- | --- | --- |\n");
  for (const repo of CALIBRATION_SET) {
    const { score: value, level } = score(root, repo, next);
    process.stdout.write(`| ${repo} | ${value} | L${level} |\n`);
  }

  if (write) {
    const ordered = {
      pathMissingPer1k: next.pathMissingPer1k,
      pathAmbiguousPer1k: next.pathAmbiguousPer1k,
      entryMinLines: next.entryMinLines,
      entryMaxLines: next.entryMaxLines,
      entryDuplicateRatio: next.entryDuplicateRatio,
      envBlockerPercent: next.envBlockerPercent,
      provenance: next.provenance,
      probeCoverageMin: next.probeCoverageMin,
      probeSuccessMin: next.probeSuccessMin,
      probeTripMax: next.probeTripMax,
    };
    fs.writeFileSync(thresholdsFile, `${JSON.stringify(ordered, null, 2)}\n`);
    process.stdout.write(`\nwrote ${thresholdsFile}\n`);
  }
  return 0;
}

process.exitCode = main(process.argv.slice(2));

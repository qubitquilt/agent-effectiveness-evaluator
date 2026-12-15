import fs from "node:fs";
import path from "node:path";
import { defaultThresholds, type ThresholdSet } from "@aee/core";

/**
 * Thresholds ship with the tool and carry their provenance.
 *
 * They are calibration outputs, not constants: the numbers came from the
 * measured distribution across the calibration repositories and are re-derived
 * as that set grows.
 *
 * The shipped calibration file is the source. The built-in defaults in
 * `packages/core` are generated from the same calibration output, and a test
 * asserts the two agree, provenance strings included. When the file is
 * missing the scan falls back to those defaults, and the scorecard says so:
 * `thresholdSource` names the fallback in every report it touches.
 *
 * A file that is present but malformed is refused, not merged: spreading
 * mistyped values over the defaults would stamp an old or hand-edited file
 * with the new set's name and feed strings into the checks as numbers.
 */
export function loadThresholds(repoRoot: string): ThresholdSet {
  const file = path.join(repoRoot, "evals", "thresholds.json");
  if (!fs.existsSync(file)) {
    return {
      ...defaultThresholds(),
      thresholdSource: "built-in-defaults",
    };
  }
  const parsed: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(
      `${file} does not hold a thresholds object; refusing to guess at it`,
    );
  }
  const record = parsed as Record<string, unknown>;
  const numericKeys = [
    "pathMissingPer1k",
    "pathAmbiguousPer1k",
    "entryMinLines",
    "entryMaxLines",
    "entryDuplicateRatio",
    "envBlockerPercent",
    "probeCoverageMin",
    "probeSuccessMin",
    "probeTripMax",
  ];
  for (const key of numericKeys) {
    const value = record[key];
    if (
      value !== undefined &&
      (typeof value !== "number" || !Number.isFinite(value))
    ) {
      throw new Error(
        `${file}: threshold ${key} must be a finite number, got ${JSON.stringify(value)}`,
      );
    }
  }
  if (
    typeof record.calibrationSet !== "string" ||
    record.calibrationSet.length === 0 ||
    typeof record.calibrationSize !== "number" ||
    !Number.isInteger(record.calibrationSize) ||
    (record.calibrationSize as number) < 1
  ) {
    throw new Error(
      `${file} does not name its calibration set and size; refusing to stamp these thresholds with another set's name`,
    );
  }
  const typed = record as Partial<ThresholdSet> & {
    provenance?: Record<string, string>;
  };
  const base = defaultThresholds(typed.provenance);
  return {
    ...base,
    ...typed,
    provenance: typed.provenance ?? base.provenance,
    thresholdSource: "calibration-file",
  };
}

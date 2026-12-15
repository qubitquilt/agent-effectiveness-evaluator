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
 */
export function loadThresholds(repoRoot: string): ThresholdSet {
  const file = path.join(repoRoot, "evals", "thresholds.json");
  if (!fs.existsSync(file)) {
    return {
      ...defaultThresholds(),
      thresholdSource: "built-in-defaults",
    };
  }
  const parsed = JSON.parse(
    fs.readFileSync(file, "utf8"),
  ) as Partial<ThresholdSet> & {
    provenance?: Record<string, string>;
  };
  const base = defaultThresholds(parsed.provenance);
  return {
    ...base,
    ...parsed,
    provenance: parsed.provenance ?? base.provenance,
    thresholdSource: "calibration-file",
  };
}

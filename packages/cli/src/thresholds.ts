import fs from "node:fs";
import path from "node:path";
import { defaultThresholds, type ThresholdSet } from "@aee/core";

/**
 * Thresholds ship with the tool and carry their provenance.
 *
 * They are calibration outputs, not constants: the numbers came from the
 * measured distribution across the calibration repositories and are re-derived
 * as that set grows.
 */
export function loadThresholds(repoRoot: string): ThresholdSet {
  const file = path.join(repoRoot, "evals", "thresholds.json");
  if (!fs.existsSync(file)) {
    return defaultThresholds({
      pathMissingPer1k: "built-in default",
      pathAmbiguousPer1k: "built-in default",
    });
  }
  const parsed = JSON.parse(
    fs.readFileSync(file, "utf8"),
  ) as Partial<ThresholdSet> & {
    provenance?: Record<string, string>;
  };
  const base = defaultThresholds(parsed.provenance ?? {});
  return {
    ...base,
    ...parsed,
    provenance: parsed.provenance ?? base.provenance,
  };
}

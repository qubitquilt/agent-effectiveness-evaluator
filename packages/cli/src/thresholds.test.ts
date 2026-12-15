import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_THRESHOLD_VALUES, defaultThresholds } from "@aee/core";
import { afterEach, describe, expect, it } from "vitest";
import { loadThresholds } from "./thresholds.js";

const toolRoot = path.resolve(
  fileURLToPath(new URL("../../../", import.meta.url)),
);
const thresholdsFile = path.join(toolRoot, "evals", "thresholds.json");

interface ShippedThresholds {
  pathMissingPer1k: number;
  pathAmbiguousPer1k: number;
  entryMinLines: number;
  entryMaxLines: number;
  entryDuplicateRatio: number;
  envBlockerPercent: number;
  probeCoverageMin: number;
  probeSuccessMin: number;
  probeTripMax: number;
  calibrationSet: string;
  calibrationSize: number;
  provenance: Record<string, string>;
}

function shipped(): ShippedThresholds {
  return JSON.parse(
    fs.readFileSync(thresholdsFile, "utf8"),
  ) as ShippedThresholds;
}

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
] as const;

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("single-source thresholds", () => {
  it("the built-in defaults equal the shipped calibration output", () => {
    const file = shipped();
    const defaults = defaultThresholds();
    for (const key of numericKeys) {
      expect(defaults[key]).toBe(file[key]);
    }
    expect(defaults.calibrationSet).toBe(file.calibrationSet);
    expect(defaults.calibrationSize).toBe(file.calibrationSize);
    expect(defaults.provenance).toEqual(file.provenance);
  });

  it("the generated defaults equal the shipped calibration output", () => {
    const file = shipped();
    expect(DEFAULT_THRESHOLD_VALUES.calibrationSet).toBe(file.calibrationSet);
    expect(DEFAULT_THRESHOLD_VALUES.calibrationSize).toBe(file.calibrationSize);
    for (const key of numericKeys) {
      expect(DEFAULT_THRESHOLD_VALUES[key]).toBe(file[key]);
    }
  });

  it("names the set and its size in the shipped file", () => {
    const file = shipped();
    expect(file.calibrationSize).toBeGreaterThanOrEqual(2);
    expect(file.calibrationSet).toContain(String(file.calibrationSize));
  });
});

describe("loadThresholds", () => {
  it("reads the shipped file and says so", () => {
    const file = shipped();
    const loaded = loadThresholds(toolRoot);
    expect(loaded.thresholdSource).toBe("calibration-file");
    for (const key of numericKeys) {
      expect(loaded[key]).toBe(file[key]);
    }
    expect(loaded.calibrationSet).toBe(file.calibrationSet);
    expect(loaded.calibrationSize).toBe(file.calibrationSize);
    expect(loaded.provenance).toEqual(file.provenance);
  });

  it("falls back to the built-in defaults and says so", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "aee-thresholds-"));
    tempDirs.push(empty);
    const file = shipped();
    const loaded = loadThresholds(empty);
    expect(loaded.thresholdSource).toBe("built-in-defaults");
    for (const key of numericKeys) {
      expect(loaded[key]).toBe(file[key]);
    }
    expect(loaded.provenance).toEqual(file.provenance);
  });
});

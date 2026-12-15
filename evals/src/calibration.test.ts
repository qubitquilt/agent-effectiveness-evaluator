import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CALIBRATION_SET,
  CALIBRATION_SET_NAME,
  bootstrapRange,
  leaveOneOutRange,
  measureProbeThresholds,
  percentile,
  percentileStability,
} from "./calibration.js";

describe("percentile", () => {
  it("takes the value at the rank", () => {
    expect(percentile([1, 2, 3, 4], 75)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5], 75)).toBe(3);
  });

  it("takes the value at the rank when the percentile is not a whole rank", () => {
    // Eighteen observations: floor(0.75 * 18) is the thirteenth.
    const values = Array.from({ length: 18 }, (_, index) => index + 1);
    expect(percentile(values, 75)).toBe(13);
  });

  it("returns the only value when there is one observation", () => {
    expect(percentile([7], 75)).toBe(7);
  });

  it("refuses an empty distribution", () => {
    expect(() => percentile([], 75)).toThrow();
  });
});

describe("percentile stability", () => {
  it("brackets the pooled percentile under leave-one-out", () => {
    // Twenty-four observations, p75 rank 18. Removing any one observation
    // leaves 23, whose p75 rank is 17: the derived threshold is 17 or 18.
    const values = Array.from({ length: 24 }, (_, index) => index + 1);
    expect(percentile(values, 75)).toBe(18);
    expect(leaveOneOutRange(values, 75)).toEqual({ min: 17, max: 18 });
  });

  it("pins the seeded bootstrap interval exactly", () => {
    // The seed and iteration count are part of the measurement: a change to
    // either re-derives different bounds and must show up here.
    expect(bootstrapRange([3, 9, 27, 41, 55, 80, 120, 320], 75)).toEqual({
      low: 27,
      high: 320,
    });
    expect(leaveOneOutRange([3, 9, 27, 41, 55, 80, 120, 320], 75)).toEqual({
      min: 55,
      max: 80,
    });
  });

  it("is a single point when every observation agrees", () => {
    expect(leaveOneOutRange([5, 5, 5, 5], 75)).toEqual({ min: 5, max: 5 });
    expect(bootstrapRange([5, 5, 5, 5], 75)).toEqual({ low: 5, high: 5 });
  });

  it("re-derives the bootstrap range identically", () => {
    const values = [3, 9, 27, 41, 55, 80, 120, 320];
    expect(bootstrapRange(values, 75)).toEqual(bootstrapRange(values, 75));
  });

  it("refuses a leave-one-out range over one observation", () => {
    expect(() => leaveOneOutRange([7], 75)).toThrow();
    expect(() => percentileStability([7], 75)).toThrow();
  });
});

describe("CALIBRATION_SET", () => {
  it("spans more than one organisation", () => {
    const organisations = new Set(
      CALIBRATION_SET.map((entry) => entry.organisation),
    );
    expect(organisations.size).toBeGreaterThanOrEqual(2);
    expect(organisations.has("qubitquilt")).toBe(true);
  });

  it("holds every repository once", () => {
    const paths = CALIBRATION_SET.map((entry) => entry.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("names the set with its size", () => {
    expect(CALIBRATION_SET_NAME).toBe(`multi-org-${CALIBRATION_SET.length}`);
    expect(CALIBRATION_SET.length).toBeGreaterThanOrEqual(24);
  });
});

describe("measureProbeThresholds", () => {
  it("derives the probe thresholds from runs on more than one repository", () => {
    const evalsRoot = path.resolve(
      fileURLToPath(new URL("../", import.meta.url)),
    );
    const measurement = measureProbeThresholds([
      path.join(evalsRoot, "pilots"),
      path.join(evalsRoot, "probe-runs"),
    ]);
    expect(measurement.repositories).toEqual([
      "boop",
      "openchamber",
      "palletsmith",
    ]);
    expect(measurement.observations).toHaveLength(5);
    // The suite file written beside its report is excluded by schema, by
    // name, so a dropped or renamed report cannot vanish from the pool.
    expect(measurement.excluded).toHaveLength(1);
    expect(measurement.excluded[0]?.file).toContain("palletsmith-suite.json");
    expect(measurement.excluded[0]?.reason).toContain("aee-probes/v1");
    for (const observation of measurement.observations) {
      expect(observation.successRate).toBeGreaterThanOrEqual(0);
      expect(observation.successRate).toBeLessThanOrEqual(1);
      expect(observation.coverage).toBeGreaterThanOrEqual(0);
      expect(observation.coverage).toBeLessThanOrEqual(1);
    }
    expect(measurement.probeCoverageMin).toBeGreaterThanOrEqual(0);
    expect(measurement.probeTripMax).toBeGreaterThanOrEqual(0);
  });
});

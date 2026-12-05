import { describe, expect, it } from "vitest";
import { CALIBRATION_SET, percentile } from "./calibration.js";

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

describe("CALIBRATION_SET", () => {
  it("holds eighteen repositories", () => {
    expect(CALIBRATION_SET).toHaveLength(18);
  });

  it("holds every repository once", () => {
    expect(new Set(CALIBRATION_SET).size).toBe(CALIBRATION_SET.length);
  });
});

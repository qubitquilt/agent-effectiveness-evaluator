import { describe, expect, it } from "vitest";
import {
  BAND_WEIGHTS,
  PILLAR_WEIGHTS,
  READINESS_LEVELS,
  buildCalibration,
  computeBlockers,
  computeLevel,
  computeScore,
  weightSensitivity,
  type CheckResult,
  type PillarId,
} from "./index.js";

function check(
  id: string,
  pillar: PillarId,
  pass: boolean,
  band: CheckResult["band"] = "always",
): CheckResult {
  return {
    id: id as CheckResult["id"],
    pillar,
    title: id,
    applicable: true,
    pass,
    detail: "",
    band,
    findings: [],
  };
}

describe("computeScore", () => {
  it("returns 100 when every applicable check passes", () => {
    const checks = [
      check("entry-present", "orientation", true),
      check("link-integrity-always", "accuracy", true),
      check("build-test-targets", "actionability", true),
      check("service-documented", "coverage", true),
    ];
    expect(computeScore(checks).score).toBe(100);
  });

  it("excludes an unmeasured pillar instead of counting it as zero", () => {
    const checks = [
      check("entry-present", "orientation", true),
      check("link-integrity-always", "accuracy", true),
      check("build-test-targets", "actionability", true),
      check("service-documented", "coverage", true),
    ];
    const result = computeScore(checks);
    expect(result.excluded).toContain("comprehension");
    const comprehension = result.pillars.find((p) => p.id === "comprehension");
    expect(comprehension?.score).toBeNull();
    expect(result.score).toBe(100);
  });

  it("weights a failure in the always band above one in the active band", () => {
    const always = computeScore([
      check("a", "accuracy", false),
      check("b", "accuracy", true),
    ]).score;
    const active = computeScore([
      check("a", "accuracy", false, "active"),
      check("b", "accuracy", true),
    ]).score;
    expect(always).toBeLessThan(active);
  });

  it("uses the documented band weights", () => {
    expect(BAND_WEIGHTS.always).toBe(1);
    expect(BAND_WEIGHTS.repo).toBe(1);
    expect(BAND_WEIGHTS.surface).toBeLessThan(BAND_WEIGHTS.always);
    expect(BAND_WEIGHTS.archive).toBeLessThan(BAND_WEIGHTS.active);
  });

  it("uses the documented pillar weights", () => {
    expect(PILLAR_WEIGHTS.accuracy).toBeGreaterThan(PILLAR_WEIGHTS.coverage);
    expect(PILLAR_WEIGHTS.comprehension).toBe(0.1);
  });
});

describe("buildCalibration", () => {
  it("states every band weight as policy with a reason", () => {
    const calibration = buildCalibration("multi-org-24", 24);
    expect(calibration.bandWeights.map((weight) => weight.band)).toEqual(
      Object.keys(BAND_WEIGHTS),
    );
    for (const weight of calibration.bandWeights) {
      expect(weight.value).toBe(BAND_WEIGHTS[weight.band]);
      expect(weight.basis).toBe("policy");
      expect(weight.reason).toContain(String(weight.value));
    }
  });

  it("names the load-probability estimator, not the pilot arms", () => {
    const calibration = buildCalibration("multi-org-24", 24);
    expect(calibration.bandWeightEstimator).toContain(
      "P(document loaded | band",
    );
    expect(calibration.bandWeightEstimator).toContain("recorded trajectories");
  });
});

describe("computeLevel", () => {
  it("grants level 1 when only the first gate passes", () => {
    const checks = [check("entry-present", "orientation", true)];
    const level = computeLevel(checks, []);
    expect(level.level).toBe(1);
    expect(level.blockingNextLevel).toContain("path-missing-always");
  });

  it("does not grant a level whose gate fails", () => {
    const checks = [
      check("entry-present", "orientation", true),
      check("link-integrity-always", "accuracy", true),
      check("path-missing-always", "accuracy", false),
    ];
    expect(computeLevel(checks, []).level).toBe(1);
  });

  it("requires every gate of every level below", () => {
    for (const def of READINESS_LEVELS) {
      const checks = def.requires.map((id) => check(id, "accuracy", true));
      expect(computeLevel(checks, []).level).toBeGreaterThanOrEqual(def.level);
    }
  });
});

describe("computeBlockers", () => {
  it("treats a missing entry document as a blocker", () => {
    const blockers = computeBlockers(
      [check("entry-present", "orientation", false)],
      50,
    );
    expect(blockers).toContain("entry-present");
  });

  it("treats a mostly undocumented configuration as a blocker", () => {
    const failing = check("env-documented", "accuracy", false);
    failing.detail = "9/10 configuration variables undocumented (90%)";
    expect(computeBlockers([failing], 50)).toContain("env-documented");
  });

  it("does not treat a partly documented configuration as a blocker", () => {
    const failing = check("env-documented", "accuracy", false);
    failing.detail = "1/10 configuration variables undocumented (10%)";
    expect(computeBlockers([failing], 50)).not.toContain("env-documented");
  });
});

describe("weightSensitivity", () => {
  it("keeps the score stable when a pillar weight moves by 20 percent", () => {
    const checks = [
      check("entry-present", "orientation", true),
      check("link-integrity-always", "accuracy", false),
      check("build-test-targets", "actionability", true),
      check("service-documented", "coverage", true),
    ];
    // The calibration set of 18 repositories measures at most 4 points.
    expect(weightSensitivity(checks)).toBeLessThanOrEqual(8);
  });
});

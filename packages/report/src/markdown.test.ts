import type { Scorecard } from "@aee/core";
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown.js";

function scorecard(thresholds: Partial<Scorecard["thresholds"]>): Scorecard {
  return {
    schema: "aee-report/v1",
    repo: {
      root: "/tmp/example",
      name: "example",
      files: 0,
      docs: 0,
      surfaces: 0,
      services: 0,
      commands: 0,
      configVars: 0,
    },
    inputDigest: "sha256:example",
    score: 50,
    level: 1,
    levelName: "Oriented",
    blockingNextLevel: [],
    blockers: [],
    pillars: [],
    checks: [],
    findings: [],
    notMeasured: [],
    coverage: {
      files: 0,
      docs: 0,
      links: 0,
      anchors: 0,
      pathClaims: 0,
      commands: 0,
      configVars: 0,
      services: 0,
      packages: 0,
      checksApplicable: 0,
      checksTotal: 0,
      findingsByBand: {
        always: 0,
        repo: 0,
        surface: 0,
        active: 0,
        archive: 0,
      },
    },
    thresholds: {
      pathMissingPer1k: 320,
      pathAmbiguousPer1k: 114,
      entryMinLines: 15,
      entryMaxLines: 300,
      entryDuplicateRatio: 0.9,
      envBlockerPercent: 50,
      probeCoverageMin: 1,
      probeSuccessMin: 1,
      probeTripMax: 0,
      calibrationSet: "multi-org-24",
      calibrationSize: 24,
      provenance: {},
      ...thresholds,
    },
    calibration: {
      calibrationSet: "multi-org-24",
      calibrationSize: 24,
      bandWeights: [],
      weightSensitivityPoints: 0,
    },
  };
}

describe("renderMarkdown calibration block", () => {
  it("names a fallback to the built-in defaults", () => {
    const markdown = renderMarkdown(
      scorecard({ thresholdSource: "built-in-defaults" }),
    );
    expect(markdown).toContain("fell back to the built-in defaults");
    expect(markdown).toContain("multi-org-24");
  });

  it("does not name a fallback for a calibration-file scan", () => {
    const markdown = renderMarkdown(
      scorecard({ thresholdSource: "calibration-file" }),
    );
    expect(markdown).not.toContain("fell back to the built-in defaults");
  });

  it("renders no stability text for a partial stability record", () => {
    const markdown = renderMarkdown(
      scorecard({
        stability: {
          pathMissingPer1k: { leaveOneOutMin: 100 },
        } as unknown as Scorecard["thresholds"]["stability"],
      }),
    );
    expect(markdown).not.toContain("undefined");
    expect(markdown).not.toContain("Stability:");
  });

  it("publishes the stability ranges beside the thresholds", () => {
    const markdown = renderMarkdown(
      scorecard({
        stability: {
          pathMissingPer1k: {
            leaveOneOutMin: 100,
            leaveOneOutMax: 320,
            bootstrapLow: 90,
            bootstrapHigh: 400,
          },
        },
      }),
    );
    expect(markdown).toContain("leave-one-out 100-320");
    expect(markdown).toContain("bootstrap 95% 90-400");
  });

  it("states a band weight as policy instead of promising a replacement experiment", () => {
    const base = scorecard({});
    base.calibration.bandWeights = [
      {
        band: "surface",
        value: 0.4,
        basis: "policy",
        reason: "a surface README is loaded only for tasks touching it",
      },
    ];
    base.calibration.bandWeightEstimator =
      "P(document loaded | band, task kind, surface touched)";
    const markdown = renderMarkdown(base);
    expect(markdown).toContain("`BAND_WEIGHTS.surface` = 0.4 (policy)");
    expect(markdown).toContain("Reason: a surface README");
    expect(markdown).toContain("P(document loaded | band");
    expect(markdown).not.toContain("Replaced by");
  });

  it("renders a measured band weight with provenance and no estimator", () => {
    const base = scorecard({});
    base.calibration.bandWeights = [
      {
        band: "surface",
        value: 0.4,
        basis: "measured",
        reason: "load count 0.4, bootstrap 95% interval 0.32-0.48",
      },
    ];
    base.calibration.bandWeightEstimator = "must not render when measured";
    const markdown = renderMarkdown(base);
    expect(markdown).toContain("`BAND_WEIGHTS.surface` = 0.4 (measured)");
    expect(markdown).toContain("Provenance: load count 0.4");
    expect(markdown).not.toContain("must not render when measured");
  });

  it("renders a v1 scorecard written before band weights", () => {
    const legacy = scorecard({});
    const calibration = legacy.calibration as unknown as Record<
      string,
      unknown
    >;
    delete calibration.bandWeights;
    calibration.priors = [
      { name: "BAND_WEIGHTS.surface", value: 0.4, replacedBy: "agent pilot" },
    ];
    expect(() => renderMarkdown(legacy)).not.toThrow();
  });
});

import { describe, expect, it } from "vitest";
import {
  baselineOf,
  buildDiff,
  comparePillars,
  diffFailed,
  evidenceDifferences,
  evidenceOf,
  normalizeEvidence,
  type BaselineEvidence,
  type BaselineFile,
  type ScorecardForBaseline,
} from "./baseline.js";

/**
 * The scorecard diffed against is built by hand, so each test states exactly
 * the evidence and pillars it compares. `scorecard()` carries no evidence
 * unless a test gives it some.
 */
function scorecard(
  overrides: Partial<ScorecardForBaseline> = {},
): ScorecardForBaseline {
  return {
    repo: { name: "example" },
    inputDigest: "sha256:example",
    score: 80,
    level: 3,
    blockers: [],
    pillars: [
      { id: "orientation", score: 100 },
      { id: "accuracy", score: 80 },
      { id: "actionability", score: 75 },
      { id: "coverage", score: 70 },
      { id: "comprehension", score: null },
    ],
    calibration: {
      calibrationSet: "multi-org-24",
      calibrationSize: 24,
      bandWeights: [],
      weightSensitivityPoints: 0,
    },
    ...overrides,
  };
}

function withProbe(
  scorecardValue: ScorecardForBaseline,
  models: string[],
  repeats: number,
): ScorecardForBaseline {
  return {
    ...scorecardValue,
    calibration: {
      ...scorecardValue.calibration,
      probeEvidence: {
        models,
        repeats,
        successRate: 1,
        surfaceCoverage: 1,
        documentationContribution: null,
      },
    },
  };
}

function withDecisions(
  scorecardValue: ScorecardForBaseline,
  decisions: NonNullable<BaselineEvidence["decisions"]>,
): ScorecardForBaseline {
  return {
    ...scorecardValue,
    calibration: {
      ...scorecardValue.calibration,
      decisionEvidence: {
        ...decisions,
        required: 1,
        documented: 1,
        cost: 0,
      },
    },
  };
}

function withClaims(
  scorecardValue: ScorecardForBaseline,
  claims: NonNullable<BaselineEvidence["claims"]>,
): ScorecardForBaseline {
  return {
    ...scorecardValue,
    calibration: {
      ...scorecardValue.calibration,
      claimEvidence: {
        ...claims,
        claims: 1,
        contradicted: 0,
        unsettled: 0,
        cost: 0,
      },
    },
  };
}

const probeEvidence: BaselineEvidence["probe"] = {
  models: ["openrouter/example-model"],
  repeats: 3,
};

const decisionEvidence: BaselineEvidence["decisions"] = {
  model: "typesafe/jev-1.14",
  answeredBy: "model",
  routedBy: "labelled set",
};

const claimEvidence: BaselineEvidence["claims"] = {
  model: "",
  answeredBy: "baseline",
  routedBy: "default",
};

describe("baselineOf", () => {
  it("records the evidence the baseline was built from", () => {
    const built = withDecisions(
      withProbe(scorecard(), ["openrouter/example-model"], 3),
      decisionEvidence!,
    );
    const baseline = baselineOf(built);
    expect(baseline.evidence).toEqual({
      probe: probeEvidence,
      decisions: decisionEvidence,
      claims: null,
    });
    expect(baseline.pillars).toEqual(built.pillars);
    expect(baseline.score).toBe(80);
  });

  it("records no evidence for a scan built without either tier", () => {
    expect(baselineOf(scorecard()).evidence).toEqual({
      probe: null,
      decisions: null,
      claims: null,
    });
  });

  it("records the claim evidence the baseline was built from", () => {
    const baseline = baselineOf(withClaims(scorecard(), claimEvidence!));
    expect(baseline.evidence.claims).toEqual(claimEvidence);
  });

  it("sorts the probe models, so order is not part of the identity", () => {
    const built = withProbe(scorecard(), ["b-model", "a-model"], 1);
    expect(evidenceOf(built.calibration).probe?.models).toEqual([
      "a-model",
      "b-model",
    ]);
  });
});

describe("evidenceDifferences", () => {
  const none: BaselineEvidence = {
    probe: null,
    decisions: null,
    claims: null,
  };

  it("is empty when both sides used the same evidence", () => {
    const both: BaselineEvidence = {
      probe: probeEvidence,
      decisions: decisionEvidence,
    };
    expect(evidenceDifferences(both, both)).toEqual([]);
    expect(evidenceDifferences(none, none)).toEqual([]);
  });

  it("names the probe report when the baseline used one and the scan did not", () => {
    const differences = evidenceDifferences(
      { probe: probeEvidence, decisions: null },
      none,
    );
    expect(differences).toHaveLength(1);
    expect(differences[0]).toContain("probe");
    expect(differences[0]).toContain("openrouter/example-model");
    expect(differences[0]).toContain("--probe");
  });

  it("names the probe report when the scan used one and the baseline did not", () => {
    const differences = evidenceDifferences(none, {
      probe: probeEvidence,
      decisions: null,
    });
    expect(differences[0]).toContain("probe");
    expect(differences[0]).toContain("--probe");
  });

  it("names a changed probe model and a changed repeat count", () => {
    const differences = evidenceDifferences(
      { probe: probeEvidence, decisions: null },
      {
        probe: { models: ["openrouter/other-model"], repeats: 1 },
        decisions: null,
      },
    );
    expect(differences).toHaveLength(2);
    expect(differences[0]).toContain("openrouter/example-model");
    expect(differences[0]).toContain("openrouter/other-model");
    expect(differences[1]).toContain("3 repeat(s)");
    expect(differences[1]).toContain("1");
  });

  it("names the decision report when only one side used one", () => {
    const differences = evidenceDifferences(
      { probe: null, decisions: decisionEvidence },
      none,
    );
    expect(differences).toHaveLength(1);
    expect(differences[0]).toContain("decision");
    expect(differences[0]).toContain("typesafe/jev-1.14");
    expect(differences[0]).toContain("--decisions");
  });

  it("names a changed decision model, answerer and routing", () => {
    const differences = evidenceDifferences(
      { probe: null, decisions: decisionEvidence },
      {
        probe: null,
        decisions: {
          model: "typesafe/other",
          answeredBy: "baseline",
          routedBy: "default",
        },
      },
    );
    expect(differences).toHaveLength(3);
    expect(differences.join("\n")).toContain("typesafe/other");
    expect(differences.join("\n")).toContain("baseline");
    expect(differences.join("\n")).toContain("default");
  });

  it("names the claim report when only one side used one", () => {
    const differences = evidenceDifferences(
      { probe: null, decisions: null, claims: claimEvidence },
      none,
    );
    expect(differences).toHaveLength(1);
    expect(differences[0]).toContain("claim");
    expect(differences[0]).toContain("baseline");
    expect(differences[0]).toContain("--claims");
  });

  it("names a changed claim answerer and routing", () => {
    const differences = evidenceDifferences(
      { probe: null, decisions: null, claims: claimEvidence },
      {
        probe: null,
        decisions: null,
        claims: {
          model: "typesafe/jev-1.14",
          answeredBy: "model",
          routedBy: "labelled set",
        },
      },
    );
    expect(differences).toContainEqual(
      expect.stringContaining("typesafe/jev-1.14"),
    );
    expect(differences.join("\n")).toContain("answered by the model");
    expect(differences.join("\n")).toContain("labelled set");
  });

  it("reads a baseline with no evidence field as built with none", () => {
    const legacy: BaselineFile = {
      schema: "aee-baseline/v1",
      repo: "example",
      inputDigest: "sha256:example",
      score: 80,
      level: 3,
      blockers: [],
      pillars: [{ id: "orientation", score: 100 }],
    };
    expect(normalizeEvidence(legacy.evidence)).toEqual(none);
    expect(
      evidenceDifferences(normalizeEvidence(legacy.evidence), none),
    ).toEqual([]);
  });
});

describe("comparePillars", () => {
  it("compares by pillar id, not by position in the array", () => {
    const { pillarDeltas, notComparablePillars } = comparePillars(
      [
        { id: "orientation", score: 90 },
        { id: "accuracy", score: 50 },
      ],
      [
        { id: "accuracy", score: 70 },
        { id: "orientation", score: 90 },
      ],
    );
    expect(pillarDeltas).toEqual([
      { id: "accuracy", previousScore: 50, currentScore: 70, delta: 20 },
    ]);
    expect(notComparablePillars).toEqual([]);
  });

  it("reports a pillar measured on one side only as not comparable, with no numeric delta", () => {
    const onlyCurrent = comparePillars(
      [{ id: "comprehension", score: null }],
      [{ id: "comprehension", score: 60 }],
    );
    expect(onlyCurrent.pillarDeltas).toEqual([]);
    expect(onlyCurrent.notComparablePillars).toEqual([
      {
        id: "comprehension",
        previousScore: null,
        currentScore: 60,
        reason: "measured in the current scan only",
      },
    ]);

    const onlyPrevious = comparePillars(
      [{ id: "comprehension", score: 60 }],
      [{ id: "comprehension", score: null }],
    );
    expect(onlyPrevious.pillarDeltas).toEqual([]);
    expect(onlyPrevious.notComparablePillars).toEqual([
      {
        id: "comprehension",
        previousScore: 60,
        currentScore: null,
        reason: "measured in the baseline only",
      },
    ]);
  });

  it("reports a pillar present on one side only as not comparable", () => {
    const { pillarDeltas, notComparablePillars } = comparePillars(
      [{ id: "orientation", score: 100 }],
      [
        { id: "orientation", score: 100 },
        { id: "coverage", score: 40 },
      ],
    );
    expect(pillarDeltas).toEqual([]);
    expect(notComparablePillars).toEqual([
      {
        id: "coverage",
        previousScore: null,
        currentScore: 40,
        reason: "measured in the current scan only",
      },
    ]);
  });

  it("is silent about a pillar measured on neither side", () => {
    const { pillarDeltas, notComparablePillars } = comparePillars(
      [{ id: "comprehension", score: null }],
      [{ id: "comprehension", score: null }],
    );
    expect(pillarDeltas).toEqual([]);
    expect(notComparablePillars).toEqual([]);
  });
});

describe("buildDiff", () => {
  it("refuses a baseline built with probe evidence when the scan has none", () => {
    const previous = baselineOf(
      withProbe(scorecard(), ["openrouter/example-model"], 3),
    );
    const report = buildDiff(previous, scorecard({ score: 40 }));
    expect(report.comparable).toBe(false);
    expect(report.delta).toBeNull();
    expect(report.evidenceDifferences[0]).toContain("probe");
    expect(diffFailed(report)).toBe(true);
  });

  it("diffs cleanly when baseline and scan used the same artifacts", () => {
    const built = withProbe(scorecard(), ["openrouter/example-model"], 3);
    const previous = baselineOf(built);
    const report = buildDiff(previous, built);
    expect(report.comparable).toBe(true);
    expect(report.delta).toBe(0);
    expect(diffFailed(report)).toBe(false);
  });

  it("fails on a new blocker even when the score does not drop", () => {
    const previous = baselineOf(scorecard());
    const report = buildDiff(
      previous,
      scorecard({ blockers: ["entry-present"] }),
    );
    expect(report.delta).toBe(0);
    expect(report.newBlockers).toEqual(["entry-present"]);
    expect(diffFailed(report)).toBe(true);
  });

  it("fails on a score fall with no new blocker", () => {
    const previous = baselineOf(scorecard({ score: 90 }));
    const report = buildDiff(previous, scorecard({ score: 80 }));
    expect(report.delta).toBe(-10);
    expect(diffFailed(report)).toBe(true);
  });

  it("never manufactures a pillar delta for a pillar measured on one side only", () => {
    const previous = baselineOf(scorecard());
    const current = scorecard({
      pillars: [
        { id: "orientation", score: 100 },
        { id: "accuracy", score: 80 },
        { id: "actionability", score: 75 },
        { id: "coverage", score: 70 },
        { id: "comprehension", score: 60 },
      ],
    });
    const report = buildDiff(previous, current);
    expect(report.pillarDeltas.map((p) => p.id)).not.toContain("comprehension");
    expect(report.notComparablePillars.map((p) => p.id)).toEqual([
      "comprehension",
    ]);
    // The composites renormalize over different measured pillar sets, so
    // the composite delta is not reported either.
    expect(report.delta).toBeNull();
    expect(diffFailed(report)).toBe(false);
  });

  it("fails when a comparable pillar falls while another is measured on one side only", () => {
    const previous = baselineOf(scorecard());
    const current = scorecard({
      score: 50,
      pillars: [
        { id: "orientation", score: 100 },
        { id: "accuracy", score: 10 },
        { id: "actionability", score: 75 },
        { id: "coverage", score: 70 },
        { id: "comprehension", score: 60 },
      ],
    });
    const report = buildDiff(previous, current);
    expect(report.delta).toBeNull();
    expect(report.pillarDeltas).toEqual([
      { id: "accuracy", previousScore: 80, currentScore: 10, delta: -70 },
    ]);
    expect(report.notComparablePillars.map((p) => p.id)).toEqual([
      "comprehension",
    ]);
    expect(diffFailed(report)).toBe(true);
  });
});

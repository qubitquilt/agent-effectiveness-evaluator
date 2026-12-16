import { describe, expect, it } from "vitest";
import { probeChecksFromReport, type ProbeReportLike } from "./probe.js";

function report(overrides: Partial<ProbeReportLike> = {}): ProbeReportLike {
  return {
    schema: "aee-pilot-report/v1",
    repo: "example",
    model: "openrouter/example-model",
    repeats: 3,
    arms: [
      {
        arm: "full",
        description: "The repository as it is committed.",
        metrics: {
          successRate: 1,
          coverage: 1,
          tripRate: 0,
          t50Median: 3,
          unverified: 0,
        },
        outcomes: [
          { probeId: "a", surface: "docs", success: true, trips: [] },
          { probeId: "b", surface: "code", success: true, trips: [] },
        ],
      },
      {
        arm: "no-docs",
        description: "No documentation.",
        metrics: {
          successRate: 0.5,
          coverage: 0.5,
          tripRate: 0,
          t50Median: 9,
          unverified: 0,
        },
        outcomes: [
          { probeId: "a", surface: "docs", success: false, trips: [] },
          { probeId: "b", surface: "code", success: true, trips: [] },
        ],
      },
    ],
    contribution: { entryFile: 0, otherDocs: 0.5, allDocs: 0.5 },
    ...overrides,
  };
}

const thresholds = { probeCoverageMin: 1, probeSuccessMin: 1, probeTripMax: 0 };

describe("probeChecksFromReport", () => {
  it("fills the three comprehension checks", () => {
    const evidence = probeChecksFromReport(report(), thresholds);
    expect(evidence.checks.map((c) => c.id)).toEqual([
      "probe-coverage",
      "probe-success",
      "trip-rate",
    ]);
    expect(evidence.checks.every((c) => c.pillar === "comprehension")).toBe(
      true,
    );
    expect(evidence.checks.every((c) => c.pass)).toBe(true);
  });

  it("reads the full arm, not a control arm", () => {
    const evidence = probeChecksFromReport(report(), thresholds);
    // The no-docs arm scores half. The full arm scores all of it.
    expect(evidence.successRate).toBe(1);
    expect(evidence.contribution).toBe(0.5);
  });

  it("cites the per-probe spread beside the success rate", () => {
    const repeated = report();
    repeated.arms[0]!.metrics.variance = {
      maxSuccessSpread: 0.333,
      maxT50Spread: 4,
    };
    const evidence = probeChecksFromReport(repeated, thresholds);
    const success = evidence.checks.find((c) => c.id === "probe-success");
    expect(success?.detail).toContain(
      "widest per-probe spread 0.333 success and 4 T50 step(s)",
    );
  });

  it("says a report without a recorded spread has none", () => {
    const evidence = probeChecksFromReport(report(), thresholds);
    const success = evidence.checks.find((c) => c.id === "probe-success");
    expect(success?.detail).toContain("the report carries no per-probe spread");
  });

  it("fails the success check when the agent misses probes", () => {
    const failing = report();
    failing.arms[0]!.metrics.successRate = 0.9;
    const evidence = probeChecksFromReport(failing, thresholds);
    const success = evidence.checks.find((c) => c.id === "probe-success");
    expect(success?.pass).toBe(false);
  });

  it("fails the coverage check when an area is never answered", () => {
    const partial = report();
    partial.arms[0]!.outcomes = [
      { probeId: "a", surface: "docs", success: true, trips: [] },
      { probeId: "b", surface: "code", success: false, trips: [] },
    ];
    const evidence = probeChecksFromReport(partial, thresholds);
    const coverage = evidence.checks.find((c) => c.id === "probe-coverage");
    expect(coverage?.pass).toBe(false);
  });

  it("fails the trip check when the agent stated something false", () => {
    const tripped = report();
    tripped.arms[0]!.metrics.tripRate = 0.2;
    const evidence = probeChecksFromReport(tripped, thresholds);
    const trip = evidence.checks.find((c) => c.id === "trip-rate");
    expect(trip?.pass).toBe(false);
  });

  it("refuses a report with the wrong schema, naming the expected one", () => {
    expect(() =>
      probeChecksFromReport(report({ schema: "aee-decisions/v1" }), thresholds),
    ).toThrow(
      'expected a pilot report with schema "aee-pilot-report/v1", got "aee-decisions/v1"',
    );
  });

  it("refuses a null report with the schema message, not a TypeError", () => {
    expect(() =>
      probeChecksFromReport(null as unknown as ProbeReportLike, thresholds),
    ).toThrow(
      'expected a pilot report with schema "aee-pilot-report/v1", got "undefined"',
    );
  });

  it("refuses a report with no full arm", () => {
    const without = report();
    without.arms = without.arms.filter((a) => a.arm !== "full");
    expect(() => probeChecksFromReport(without, thresholds)).toThrow();
  });
});

import { describe, expect, it } from "vitest";
import { computeProbeVariance, summarizeVariance } from "./variance.js";
import type { ProbeSample } from "./variance.js";

function sample(overrides: Partial<ProbeSample> = {}): ProbeSample {
  return {
    probeId: "probe-1",
    success: true,
    t50: 3,
    trips: 0,
    rootVerified: true,
    ...overrides,
  };
}

describe("computeProbeVariance", () => {
  it("reports the spread of success, T50 and trips across repeats", () => {
    const rows = computeProbeVariance([
      sample({ success: true, t50: 2, trips: 0 }),
      sample({ success: false, t50: 5, trips: 1 }),
      sample({ success: true, t50: 4, trips: 0 }),
    ]);
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.probeId).toBe("probe-1");
    expect(row.runs).toBe(3);
    expect(row.successes).toBe(2);
    expect(row.successRate).toBe(0.667);
    expect(row.successSpread).toBe(1);
    expect(row.t50Min).toBe(2);
    expect(row.t50Max).toBe(5);
    expect(row.t50Median).toBe(4);
    expect(row.t50Spread).toBe(3);
    expect(row.tripsMin).toBe(0);
    expect(row.tripsMax).toBe(1);
    expect(row.tripsSpread).toBe(1);
  });

  it("leaves a probe that ran once out: one run has no spread", () => {
    expect(computeProbeVariance([sample()])).toEqual([]);
  });

  it("drops a run that measured the wrong repository instead of calling it noise", () => {
    const rows = computeProbeVariance([
      sample({ success: true }),
      sample({ success: true }),
      sample({ success: false, rootVerified: false }),
    ]);
    expect(rows[0]!.runs).toBe(2);
    expect(rows[0]!.successSpread).toBe(0);
  });

  it("reports a null T50 spread when no repeat reached T50", () => {
    const rows = computeProbeVariance([
      sample({ t50: null }),
      sample({ t50: null }),
    ]);
    expect(rows[0]!.t50Spread).toBeNull();
    expect(rows[0]!.t50Median).toBeNull();
  });

  it("keeps probes apart and sorts them by id", () => {
    const rows = computeProbeVariance([
      sample({ probeId: "b" }),
      sample({ probeId: "a" }),
      sample({ probeId: "b" }),
      sample({ probeId: "a" }),
    ]);
    expect(rows.map((row) => row.probeId)).toEqual(["a", "b"]);
  });
});

describe("summarizeVariance", () => {
  it("is null when nothing repeated, not a spread of zero", () => {
    expect(summarizeVariance([])).toBeNull();
  });

  it("carries the widest spread of each measure", () => {
    const rows = computeProbeVariance([
      sample({ probeId: "a", success: true, t50: 1, trips: 0 }),
      sample({ probeId: "a", success: false, t50: 3, trips: 2 }),
      sample({ probeId: "b", success: true, t50: 2, trips: 0 }),
      sample({ probeId: "b", success: true, t50: 2, trips: 0 }),
    ]);
    const summary = summarizeVariance(rows);
    expect(summary).not.toBeNull();
    expect(summary!.probes).toBe(2);
    expect(summary!.runsPerProbeMin).toBe(2);
    expect(summary!.runsPerProbeMax).toBe(2);
    expect(summary!.maxSuccessSpread).toBe(1);
    expect(summary!.maxT50Spread).toBe(2);
    expect(summary!.maxTripsSpread).toBe(2);
    expect(summary!.perProbe.map((row) => row.probeId)).toEqual(["a", "b"]);
  });
});

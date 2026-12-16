import { describe, expect, it } from "vitest";
import type { Trajectory } from "@aee/core";
import { computeSuiteMetrics, scoreTrajectory } from "./metrics.js";
import type { Probe } from "./types.js";

const probe: Probe = {
  id: "probe-1",
  kind: "navigation",
  surface: ".",
  prompt: "Where is the entry point?",
  gold: [{ all: ["src/index.ts"] }],
  forbiddenEntities: [],
  requiredReads: [],
  maxTurns: 4,
  origin: "derived",
};

function trajectoryWith(overrides: Partial<Trajectory> = {}): Trajectory {
  return {
    taskId: "probe-1",
    durationMs: 1_000,
    finalAnswer: "src/index.ts",
    rootVerified: true,
    firstWorkdir: "/repo",
    turns: [
      {
        index: 0,
        text: "The entry point is src/index.ts.",
        toolCalls: [
          {
            tool: "read",
            input: { path: "/repo/src/index.ts" },
            output: "export const main = 1",
            status: "completed",
            workdir: "/repo",
          },
        ],
        filesRead: ["src/index.ts"],
        tokens: {
          input: 100,
          output: 10,
          reasoning: 5,
          cacheRead: 40,
          cacheWrite: 2,
        },
        cost: 0.01,
        startedAt: 1_000,
        firstTokenAt: 1_250,
        endedAt: 2_000,
        timeToFirstTokenMs: 250,
      },
    ],
    ...overrides,
  };
}

describe("scoreTrajectory observability", () => {
  it("breaks tokens down by kind, cache apart", () => {
    const outcome = scoreTrajectory(probe, trajectoryWith());
    expect(outcome.tokenBreakdown).toEqual({
      input: 100,
      output: 10,
      reasoning: 5,
      cacheRead: 40,
      cacheWrite: 2,
      total: 115,
    });
    expect(outcome.requestCount).toBe(1);
    expect(outcome.toolCallCount).toBe(1);
    expect(outcome.toolErrors).toBe(0);
    expect(outcome.medianTimeToFirstTokenMs).toBe(250);
  });

  it("prefers the driver's observation when it made one", () => {
    const outcome = scoreTrajectory(
      probe,
      trajectoryWith({
        observation: {
          requests: [],
          compactions: [],
          retries: [{ attempt: 1 }],
          tokens: {
            input: 100,
            output: 10,
            reasoning: 5,
            cacheRead: 40,
            cacheWrite: 2,
            total: 115,
          },
          cost: 0.01,
          toolCalls: 1,
          toolErrors: 0,
          textBytes: 0,
          reasoningBytes: 0,
          totalPayloadBytes: 4_096,
          eventCount: 7,
          eventsByType: {},
          unknownEventTypes: [],
          usageSnapshots: 0,
          errors: [],
        },
      }),
    );
    expect(outcome.retries).toBe(1);
    expect(outcome.payloadBytes).toBe(4_096);
    expect(outcome.requestCount).toBe(0);
  });
});

describe("computeSuiteMetrics variance", () => {
  it("reports no spread for a single run", () => {
    const metrics = computeSuiteMetrics([
      scoreTrajectory(probe, trajectoryWith()),
    ]);
    expect(metrics.variance).toBeNull();
  });

  it("states the per-probe spread when a probe repeats", () => {
    const answered = scoreTrajectory(probe, trajectoryWith());
    const silent = scoreTrajectory(probe, trajectoryWith({ turns: [] }));
    const metrics = computeSuiteMetrics([answered, silent]);
    expect(metrics.variance).not.toBeNull();
    const row = metrics.variance!.perProbe[0]!;
    expect(row.probeId).toBe("probe-1");
    expect(row.runs).toBe(2);
    expect(row.successSpread).toBe(1);
  });
});

describe("computeSuiteMetrics observability totals", () => {
  it("totals by kind over measured probes only", () => {
    const good = scoreTrajectory(probe, trajectoryWith());
    const unverified = scoreTrajectory(
      probe,
      trajectoryWith({ rootVerified: false, firstWorkdir: "/elsewhere" }),
    );
    const metrics = computeSuiteMetrics([good, unverified]);
    expect(metrics.totalInputTokens).toBe(100);
    expect(metrics.totalCacheReadTokens).toBe(40);
    expect(metrics.totalCacheWriteTokens).toBe(2);
    expect(metrics.totalRequests).toBe(1);
    expect(metrics.totalToolCalls).toBe(1);
    expect(metrics.medianTimeToFirstTokenMs).toBe(250);
    expect(metrics.unverified).toBe(1);
  });
});

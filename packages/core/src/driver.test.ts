import { describe, expect, it } from "vitest";
import {
  baselineTokens,
  timeToUnderstanding,
  totalTokens,
  trips,
  understandingCurve,
  wastedReads,
} from "./index.js";
import type { Trajectory } from "./index.js";

const trajectory: Trajectory = {
  taskId: "probe-1",
  durationMs: 100,
  finalAnswer: "The entry point is src/index.ts.",
  rootVerified: true,
  firstWorkdir: "/repo",
  turns: [
    {
      index: 0,
      text: "I will look at the entry point.",
      toolCalls: [],
      filesRead: [],
      tokens: {
        input: 15000,
        output: 20,
        reasoning: 1,
        cacheRead: 0,
        cacheWrite: 0,
      },
      cost: 0.003,
    },
    {
      index: 1,
      text: "",
      toolCalls: [
        {
          tool: "read",
          input: { path: "src/index.ts" },
          output: "src/index.ts exports main",
          status: "completed",
          workdir: "/repo",
        },
      ],
      filesRead: ["src/index.ts"],
      tokens: {
        input: 300,
        output: 10,
        reasoning: 0,
        cacheRead: 15000,
        cacheWrite: 0,
      },
      cost: 0.0003,
    },
    {
      index: 2,
      text: "The entry point is src/index.ts.",
      toolCalls: [],
      filesRead: [],
      tokens: {
        input: 100,
        output: 20,
        reasoning: 0,
        cacheRead: 15000,
        cacheWrite: 0,
      },
      cost: 0.0002,
    },
    {
      index: 3,
      text: "",
      toolCalls: [
        {
          tool: "read",
          input: { path: "src/other.ts" },
          output: "nothing useful",
          status: "completed",
          workdir: "/repo",
        },
      ],
      filesRead: ["src/other.ts"],
      tokens: {
        input: 200,
        output: 10,
        reasoning: 0,
        cacheRead: 15000,
        cacheWrite: 0,
      },
      cost: 0.0002,
    },
    {
      index: 4,
      text: "The build script is build.sh.",
      toolCalls: [],
      filesRead: [],
      tokens: {
        input: 100,
        output: 20,
        reasoning: 0,
        cacheRead: 15000,
        cacheWrite: 0,
      },
      cost: 0.0002,
    },
  ],
};

describe("understandingCurve", () => {
  it("rises as gold entities are stated", () => {
    const curve = understandingCurve(trajectory, [
      { all: ["src/index.ts"] },
      { all: ["build.sh"] },
    ]);
    expect(curve[curve.length - 1]).toBe(1);
    expect(curve[0]).toBe(0);
  });

  it("separates what was read from what was stated", () => {
    const gold = [{ all: ["src/index.ts"] }, { all: ["build.sh"] }];
    const stated = understandingCurve(trajectory, gold, "stated");
    const read = understandingCurve(trajectory, gold, "read");
    // src/index.ts was read at step 1. build.sh was never read, only stated.
    expect(read[read.length - 1]).toBe(0.5);
    expect(stated[stated.length - 1]).toBe(1);
    expect(read[1]).toBe(0.5);
    expect(stated[1]).toBe(0);
  });

  it("returns an empty curve when there is no gold", () => {
    expect(understandingCurve(trajectory, [])).toEqual([]);
  });

  it("accepts any of a set of alternative answers", () => {
    const alternatives = [{ any: ["pnpm test", "pnpm run test", "make test"] }];
    expect(understandingCurve(trajectory, alternatives)[0]).toBe(0);
    const first = trajectory.turns[0];
    const answered: Trajectory = {
      ...trajectory,
      turns: first ? [{ ...first, text: "Run pnpm run test." }] : [],
    };
    expect(understandingCurve(answered, alternatives)[0]).toBe(1);
  });
});

describe("timeToUnderstanding", () => {
  it("reports the first step that reaches the threshold", () => {
    const curve = understandingCurve(
      trajectory,
      [{ all: ["src/index.ts"] }, { all: ["build.sh"] }],
      "stated",
    );
    expect(timeToUnderstanding(curve, 0.5)).toBe(2);
    expect(timeToUnderstanding(curve, 1)).toBe(4);
    expect(timeToUnderstanding(curve, 2)).toBeNull();
  });
});

describe("trips", () => {
  it("finds a forbidden entity the agent stated", () => {
    const found = trips(trajectory, ["make dev"]);
    expect(found).toHaveLength(0);
    const wrong = trips(trajectory, ["src/index.ts"]);
    expect(wrong).toHaveLength(1);
    expect(wrong[0]?.entity).toBe("src/index.ts");
    expect(wrong[0]?.turn).toBe(2);
  });
});

describe("wastedReads", () => {
  it("marks files that produced no new gold entity", () => {
    const wasted = wastedReads(trajectory, [{ all: ["src/index.ts"] }]);
    expect(wasted).toContain("src/other.ts");
    expect(wasted).not.toContain("src/index.ts");
  });
});

describe("token accounting", () => {
  it("separates the baseline context from the guidance cost", () => {
    expect(baselineTokens(trajectory)).toBe(15021);
    expect(totalTokens(trajectory)).toBe(15021 + 310 + 120 + 210 + 120);
  });
});

import { describe, expect, it } from "vitest";
import {
  timeToUnderstanding,
  trips,
  understandingCurve,
  wastedReads,
} from "./index.js";
import type { Trajectory } from "./index.js";

const trajectory: Trajectory = {
  taskId: "probe-1",
  durationMs: 100,
  finalAnswer: "The entry point is src/index.ts.",
  turns: [
    {
      index: 0,
      role: "assistant",
      text: "I will look at the entry point.",
      filesRead: [],
    },
    {
      index: 1,
      role: "tool",
      text: "file src/index.ts",
      filesRead: ["src/index.ts"],
    },
    {
      index: 2,
      role: "assistant",
      text: "The entry point is src/index.ts.",
      filesRead: [],
    },
    {
      index: 3,
      role: "tool",
      text: "file src/other.ts",
      filesRead: ["src/other.ts"],
    },
    {
      index: 4,
      role: "assistant",
      text: "The build script is build.sh.",
      filesRead: [],
    },
  ],
};

describe("understandingCurve", () => {
  it("rises as gold entities are stated", () => {
    const curve = understandingCurve(trajectory, ["src/index.ts", "build.sh"]);
    expect(curve[curve.length - 1]).toBe(1);
    expect(curve[0]).toBe(0);
  });

  it("separates what was read from what was stated", () => {
    const gold = ["src/index.ts", "build.sh"];
    const stated = understandingCurve(trajectory, gold, "stated");
    const read = understandingCurve(trajectory, gold, "read");
    // build.sh is only stated, never read, so the two curves diverge.
    expect(read[read.length - 1]).toBe(0.5);
    expect(stated[stated.length - 1]).toBe(1);
    expect(read[1]).toBe(0.5);
    expect(stated[1]).toBe(0);
  });

  it("returns an empty curve when there is no gold", () => {
    expect(understandingCurve(trajectory, [])).toEqual([]);
  });
});

describe("timeToUnderstanding", () => {
  it("reports the first turn that reaches the threshold", () => {
    const curve = understandingCurve(
      trajectory,
      ["src/index.ts", "build.sh"],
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
  });
});

describe("wastedReads", () => {
  it("marks files that produced no new gold entity", () => {
    const wasted = wastedReads(trajectory, ["src/index.ts"]);
    expect(wasted).toContain("src/other.ts");
    expect(wasted).not.toContain("src/index.ts");
  });
});

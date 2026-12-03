import { describe, expect, it } from "vitest";
import { parseTrajectory } from "./parse.js";

const root = "/repo";

const stream = [
  JSON.stringify({ type: "step_start", part: { type: "step-start" } }),
  JSON.stringify({
    type: "text",
    part: { type: "text", text: "I will read the guide." },
  }),
  JSON.stringify({
    type: "tool_use",
    part: {
      type: "tool",
      tool: "read",
      state: {
        status: "completed",
        input: { path: "/repo/AGENTS.md" },
        output: "the guide",
      },
    },
  }),
  JSON.stringify({
    type: "step_finish",
    part: {
      type: "step-finish",
      reason: "tool-calls",
      cost: 0.003,
      tokens: {
        input: 15000,
        output: 20,
        reasoning: 1,
        cache: { read: 256, write: 0 },
      },
    },
  }),
  JSON.stringify({ type: "step_start", part: { type: "step-start" } }),
  JSON.stringify({
    type: "tool_use",
    part: {
      type: "tool",
      tool: "shell",
      state: {
        status: "completed",
        input: { command: "sed -n 1,40p docs/x.md" },
        output: "text",
      },
    },
  }),
  JSON.stringify({
    type: "step_finish",
    part: {
      type: "step-finish",
      reason: "stop",
      cost: 0.0005,
      tokens: {
        input: 300,
        output: 10,
        reasoning: 0,
        cache: { read: 15000, write: 0 },
      },
    },
  }),
  JSON.stringify({ type: "text", part: { type: "text", text: "The answer." } }),
];

describe("parseTrajectory", () => {
  it("builds one turn per step", () => {
    const trajectory = parseTrajectory(stream, { taskId: "probe-1", root });
    expect(trajectory.turns).toHaveLength(2);
    expect(trajectory.turns[0]?.text).toBe("I will read the guide.");
    expect(trajectory.turns[1]?.text).toBe("");
  });

  it("keeps the tool calls with their output", () => {
    const trajectory = parseTrajectory(stream, { taskId: "probe-1", root });
    expect(trajectory.turns[0]?.toolCalls[0]?.tool).toBe("read");
    expect(trajectory.turns[0]?.toolCalls[0]?.output).toBe("the guide");
  });

  it("records the files a read touched, relative to the root", () => {
    const trajectory = parseTrajectory(stream, { taskId: "probe-1", root });
    expect(trajectory.turns[0]?.filesRead).toEqual(["AGENTS.md"]);
  });

  it("records the files a shell command named", () => {
    const trajectory = parseTrajectory(stream, { taskId: "probe-1", root });
    expect(trajectory.turns[1]?.filesRead).toEqual(["docs/x.md"]);
  });

  it("carries the tokens and the cost of each step", () => {
    const trajectory = parseTrajectory(stream, { taskId: "probe-1", root });
    expect(trajectory.turns[0]?.tokens?.input).toBe(15000);
    expect(trajectory.turns[0]?.cost).toBe(0.003);
    expect(trajectory.cost).toBeCloseTo(0.0035, 6);
  });

  it("takes the last text as the final answer", () => {
    const trajectory = parseTrajectory(stream, { taskId: "probe-1", root });
    expect(trajectory.finalAnswer).toBe("The answer.");
  });

  it("records an error the stream reported", () => {
    const trajectory = parseTrajectory(
      [
        JSON.stringify({
          type: "error",
          error: { message: "the model is unavailable" },
        }),
      ],
      { taskId: "probe-1", root },
    );
    expect(trajectory.error).toBe("the model is unavailable");
  });

  it("ignores a line that is not JSON", () => {
    const trajectory = parseTrajectory(["not json", ...stream], {
      taskId: "probe-1",
      root,
    });
    expect(trajectory.turns).toHaveLength(2);
  });
});

describe("a failed read", () => {
  it("is not counted as a file the agent opened", () => {
    const failed = [
      JSON.stringify({ type: "step_start", part: { type: "step-start" } }),
      JSON.stringify({
        type: "tool_use",
        part: {
          type: "tool",
          tool: "read",
          state: {
            status: "error",
            input: { path: "/repo/missing.md" },
            output: "no such file",
          },
        },
      }),
      JSON.stringify({
        type: "step_finish",
        part: {
          type: "step-finish",
          reason: "stop",
          cost: 0.001,
          tokens: { input: 10 },
        },
      }),
    ];
    const trajectory = parseTrajectory(failed, { taskId: "probe-1", root });
    expect(trajectory.turns[0]?.filesRead).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { parseTrajectory, shellOutput } from "./parse.js";
import type { StreamEvent } from "./session.js";

const root = "/repo";
const sessionID = "ses_probe";

/**
 * A recorded run.
 *
 * The stream is what the OpenCode server publishes: a step that started, the
 * text and the tool calls of that step, and the step that ended with the
 * cost and the tokens.
 */
const stream: StreamEvent[] = [
  {
    type: "session.step.started",
    data: { sessionID, assistantMessageID: "msg_1", agent: "build" },
  },
  {
    type: "session.text.started",
    data: { sessionID, assistantMessageID: "msg_1", ordinal: 0 },
  },
  {
    type: "session.text.delta",
    data: {
      sessionID,
      assistantMessageID: "msg_1",
      ordinal: 0,
      delta: "I will ",
    },
  },
  {
    type: "session.text.delta",
    data: {
      sessionID,
      assistantMessageID: "msg_1",
      ordinal: 0,
      delta: "read the guide.",
    },
  },
  {
    type: "session.text.ended",
    data: {
      sessionID,
      assistantMessageID: "msg_1",
      ordinal: 0,
      text: "I will read the guide.",
    },
  },
  {
    type: "session.tool.input.started",
    data: {
      sessionID,
      assistantMessageID: "msg_1",
      id: "call_1",
      name: "read",
    },
  },
  {
    type: "session.tool.called",
    data: {
      sessionID,
      assistantMessageID: "msg_1",
      id: "call_1",
      input: { path: "/repo/AGENTS.md" },
    },
  },
  {
    type: "session.tool.success",
    data: {
      sessionID,
      assistantMessageID: "msg_1",
      id: "call_1",
      content: [{ type: "text", text: "the guide" }],
      metadata: { status: "completed" },
    },
  },
  {
    type: "session.step.ended",
    data: {
      sessionID,
      assistantMessageID: "msg_1",
      finish: "tool-calls",
      cost: 0.003,
      tokens: {
        input: 15000,
        output: 20,
        reasoning: 1,
        cache: { read: 256, write: 0 },
      },
    },
  },
  {
    type: "session.step.started",
    data: { sessionID, assistantMessageID: "msg_2", agent: "build" },
  },
  {
    type: "session.tool.input.started",
    data: {
      sessionID,
      assistantMessageID: "msg_2",
      id: "call_2",
      name: "shell",
    },
  },
  {
    type: "session.tool.called",
    data: {
      sessionID,
      assistantMessageID: "msg_2",
      id: "call_2",
      input: { command: "sed -n 1,40p docs/x.md" },
    },
  },
  {
    type: "session.tool.success",
    data: {
      sessionID,
      assistantMessageID: "msg_2",
      id: "call_2",
      content: [{ type: "text", text: "text" }],
      metadata: { status: "completed", exit: 0 },
    },
  },
  {
    type: "session.text.started",
    data: { sessionID, assistantMessageID: "msg_2", ordinal: 0 },
  },
  {
    type: "session.text.ended",
    data: {
      sessionID,
      assistantMessageID: "msg_2",
      ordinal: 0,
      text: "The answer.",
    },
  },
  {
    type: "session.step.ended",
    data: {
      sessionID,
      assistantMessageID: "msg_2",
      finish: "stop",
      cost: 0.0005,
      tokens: {
        input: 300,
        output: 10,
        reasoning: 0,
        cache: { read: 15000, write: 0 },
      },
    },
  },
  { type: "session.execution.succeeded", data: { sessionID } },
];

describe("parseTrajectory", () => {
  it("builds one turn per step", () => {
    const trajectory = parseTrajectory(stream, { taskId: "probe-1", root });
    expect(trajectory.turns).toHaveLength(2);
    expect(trajectory.turns[0]?.text).toBe("I will read the guide.");
    expect(trajectory.turns[1]?.text).toBe("The answer.");
  });

  it("keeps the tool calls with their output", () => {
    const trajectory = parseTrajectory(stream, { taskId: "probe-1", root });
    expect(trajectory.turns[0]?.toolCalls[0]?.tool).toBe("read");
    expect(trajectory.turns[0]?.toolCalls[0]?.output).toBe("the guide");
    expect(trajectory.turns[0]?.toolCalls[0]?.status).toBe("completed");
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
    expect(trajectory.turns[0]?.tokens?.cacheRead).toBe(256);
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
        {
          type: "session.execution.failed",
          data: { sessionID, error: { message: "the model is unavailable" } },
        },
      ],
      { taskId: "probe-1", root },
    );
    expect(trajectory.error).toBe("the model is unavailable");
  });

  it("records an error the run was given", () => {
    const trajectory = parseTrajectory(stream, {
      taskId: "probe-1",
      root,
      error: "the run was stopped after 300000 ms",
    });
    expect(trajectory.error).toBe("the run was stopped after 300000 ms");
  });

  it("ignores an event it does not read", () => {
    const trajectory = parseTrajectory(
      [{ type: "server.connected", data: { stream: "abc" } }, ...stream],
      { taskId: "probe-1", root },
    );
    expect(trajectory.turns).toHaveLength(2);
  });

  it("proves the repository the run measured", () => {
    const trajectory = parseTrajectory(stream, { taskId: "probe-1", root });
    expect(trajectory.firstWorkdir).toBe(root);
    expect(trajectory.rootVerified).toBe(true);
  });
});

describe("a run that wandered", () => {
  it("is not a measurement of the target", () => {
    const wandered = stream.map((event) =>
      event.type === "session.tool.called" && event.data?.id === "call_2"
        ? {
            ...event,
            data: {
              ...event.data,
              input: { command: "pwd", workdir: "/elsewhere" },
            },
          }
        : event,
    );
    const trajectory = parseTrajectory(wandered, { taskId: "probe-1", root });
    expect(trajectory.firstWorkdir).toBe("/elsewhere");
    expect(trajectory.rootVerified).toBe(false);
  });
});

describe("a failed read", () => {
  it("is not counted as a file the agent opened", () => {
    const failed: StreamEvent[] = [
      {
        type: "session.step.started",
        data: { sessionID, assistantMessageID: "msg_1" },
      },
      {
        type: "session.tool.input.started",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          id: "call_1",
          name: "read",
        },
      },
      {
        type: "session.tool.called",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          id: "call_1",
          input: { path: "/repo/missing.md" },
        },
      },
      {
        type: "session.tool.failed",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          id: "call_1",
          error: { message: "no such file" },
        },
      },
      {
        type: "session.step.ended",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          finish: "error",
          cost: 0.001,
          tokens: { input: 10 },
        },
      },
    ];
    const trajectory = parseTrajectory(failed, { taskId: "probe-1", root });
    expect(trajectory.turns[0]?.filesRead).toEqual([]);
    expect(trajectory.turns[0]?.toolCalls[0]?.status).toBe("error");
  });
});

describe("shellOutput", () => {
  it("returns what the shell tool printed", () => {
    expect(shellOutput(stream)).toBe("text");
  });

  it("returns nothing when no shell ran", () => {
    expect(shellOutput([{ type: "session.execution.succeeded" }])).toBeNull();
  });
});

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

describe("the full stream", () => {
  const rich: StreamEvent[] = [
    {
      type: "session.created",
      created: 1_000,
      data: {
        sessionID,
        agent: "build",
        model: { providerID: "openrouter", id: "test/model" },
      },
    },
    {
      type: "session.step.started",
      created: 1_100,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        agent: "build",
        model: { providerID: "openrouter", id: "test/model" },
        started: 1_100,
      },
    },
    {
      type: "session.step.first-token",
      created: 1_400,
      data: { sessionID, assistantMessageID: "msg_1" },
    },
    {
      type: "session.reasoning.started",
      created: 1_450,
      data: { sessionID, assistantMessageID: "msg_1", ordinal: 0 },
    },
    {
      type: "session.reasoning.ended",
      created: 1_500,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        ordinal: 0,
        text: "thinking it through",
      },
    },
    {
      type: "session.tool.input.started",
      created: 1_510,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        id: "call_1",
        name: "read",
      },
    },
    {
      type: "session.tool.input.delta",
      created: 1_520,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        id: "call_1",
        delta: '{"path":',
      },
    },
    {
      type: "session.tool.called",
      created: 1_530,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        id: "call_1",
        input: { path: "/repo/AGENTS.md" },
        executed: true,
      },
    },
    {
      type: "session.tool.progress",
      created: 1_600,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        id: "call_1",
        metadata: { progress: 50 },
      },
    },
    {
      type: "session.tool.success",
      created: 2_000,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        id: "call_1",
        content: [{ type: "text", text: "the guide" }],
        metadata: { status: "completed", lines: 12 },
        executed: true,
      },
    },
    {
      type: "session.step.ended",
      created: 2_100,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        finish: "tool-calls",
        cost: 0.002,
        tokens: {
          input: 1000,
          output: 30,
          reasoning: 12,
          cache: { read: 900, write: 4 },
        },
        files: ["/repo/README.md"],
      },
    },
    {
      type: "session.retry.scheduled",
      created: 2_200,
      data: {
        sessionID,
        assistantMessageID: "msg_2",
        attempt: 1,
        at: 3_000,
        error: {
          type: "rate_limit",
          message: "slow down",
          status: 429,
          retryAfterMs: 800,
        },
      },
    },
    {
      type: "session.compaction.started",
      created: 2_300,
      data: { sessionID, reason: "auto" },
    },
    {
      type: "session.compaction.ended",
      created: 2_900,
      data: {
        sessionID,
        reason: "auto",
        text: "a summary",
        cost: 0.0005,
        tokens: {
          input: 500,
          output: 40,
          reasoning: 0,
          cache: { read: 0, write: 0 },
        },
      },
    },
    {
      type: "session.usage.updated",
      created: 3_000,
      data: {
        sessionID,
        cost: 0.0025,
        tokens: {
          input: 1000,
          output: 30,
          reasoning: 12,
          cache: { read: 900, write: 4 },
        },
      },
    },
    {
      type: "session.step.started",
      created: 3_100,
      data: {
        sessionID,
        assistantMessageID: "msg_2",
        agent: "build",
        started: 3_100,
      },
    },
    {
      type: "session.step.failed",
      created: 3_400,
      data: {
        sessionID,
        assistantMessageID: "msg_2",
        error: {
          type: "provider",
          message: "the model is unavailable",
          status: 503,
        },
        tokens: { input: 10 },
        cost: 0.0001,
      },
    },
    {
      type: "future.event.type",
      created: 3_500,
      data: { sessionID, note: "new" },
    },
    {
      type: "session.execution.succeeded",
      created: 3_600,
      data: { sessionID },
    },
  ];

  const trajectory = parseTrajectory(rich, { taskId: "probe-rich", root });

  it("keeps the reasoning the old parser dropped", () => {
    expect(trajectory.turns[0]?.reasoningText).toBe("thinking it through");
    expect(trajectory.observation?.reasoningBytes).toBe(
      new TextEncoder().encode("thinking it through").length,
    );
  });

  it("times the request: start, first token, end", () => {
    const turn = trajectory.turns[0];
    expect(turn?.startedAt).toBe(1_100);
    expect(turn?.firstTokenAt).toBe(1_400);
    expect(turn?.timeToFirstTokenMs).toBe(300);
    expect(turn?.endedAt).toBe(2_100);
    expect(turn?.durationMs).toBe(1_000);
    expect(turn?.finish).toBe("tool-calls");
    expect(turn?.model).toEqual({ providerID: "openrouter", id: "test/model" });
    expect(turn?.messageId).toBe("msg_1");
  });

  it("does not credit the files the step merely listed", () => {
    // The step summary carries no per-file outcome, so it proves no read.
    // The completed read call is credited; the listed README is not.
    expect(trajectory.turns[0]?.filesRead).not.toContain("README.md");
    expect(trajectory.turns[0]?.filesRead).toContain("AGENTS.md");
  });

  it("keeps tool timing, bytes, metadata and the executed flag", () => {
    const call = trajectory.turns[0]?.toolCalls[0];
    expect(call?.id).toBe("call_1");
    expect(call?.startedAt).toBe(1_510);
    expect(call?.endedAt).toBe(2_000);
    expect(call?.durationMs).toBe(490);
    expect(call?.outputBytes).toBe(9);
    expect(call?.inputBytes).toBeGreaterThan(0);
    expect(call?.metadata).toEqual(
      expect.objectContaining({ progress: 50, lines: 12 }),
    );
    expect(call?.executed).toBe(true);
  });

  it("records the retry, the compaction and the usage snapshot", () => {
    const observation = trajectory.observation;
    expect(observation?.retries).toHaveLength(1);
    expect(observation?.retries[0]?.attempt).toBe(1);
    expect(observation?.retries[0]?.error?.status).toBe(429);
    expect(observation?.compactions).toHaveLength(1);
    expect(observation?.compactions[0]?.durationMs).toBe(600);
    expect(observation?.usageSnapshots).toBe(1);
    expect(observation?.lastUsageSnapshot?.cost).toBe(0.0025);
    // A compaction is a billed model call, so it is a request too.
    expect(
      observation?.requests.filter((r) => r.kind === "compaction"),
    ).toHaveLength(1);
  });

  it("folds a failed step in as a turn with its error, tokens and cost", () => {
    const turn = trajectory.turns[1];
    expect(turn?.error?.message).toBe("the model is unavailable");
    expect(turn?.error?.status).toBe(503);
    expect(turn?.finish).toBe("error");
    expect(turn?.tokens?.input).toBe(10);
    // The stream ends in execution.succeeded, so the failure is history in
    // the turn and the observation, not the run's verdict.
    expect(trajectory.error).toBeUndefined();
    expect(trajectory.observation?.errors).toContainEqual(
      expect.objectContaining({ message: "the model is unavailable" }),
    );
  });

  it("totals tokens by kind, cache apart, and costs every call", () => {
    expect(trajectory.observation?.tokens).toEqual({
      input: 1010,
      output: 30,
      reasoning: 12,
      cacheRead: 900,
      cacheWrite: 4,
      // Steps only: the compaction's tokens are on its own request record.
      total: 1052,
    });
    expect(trajectory.tokens).toBe(1052);
    expect(trajectory.cost).toBeCloseTo(0.0026, 6);
  });

  it("counts the events it does not interpret instead of dropping them", () => {
    expect(trajectory.observation?.unknownEventTypes).toEqual([
      "future.event.type",
    ]);
    expect(trajectory.observation?.eventsByType["future.event.type"]).toBe(1);
    expect(trajectory.observation?.eventCount).toBe(rich.length);
    expect(trajectory.observation?.totalPayloadBytes).toBeGreaterThan(0);
  });

  it("names the session, agent and model of the run", () => {
    expect(trajectory.sessionId).toBe(sessionID);
    expect(trajectory.agent).toBe("build");
    expect(trajectory.model).toEqual({
      providerID: "openrouter",
      id: "test/model",
    });
    expect(trajectory.observation?.startedAt).toBe(1_000);
    expect(trajectory.observation?.endedAt).toBe(3_600);
  });
});

describe("a failed step mid-stream", () => {
  const cut: StreamEvent[] = [
    {
      type: "session.step.started",
      created: 1_000,
      data: { sessionID, assistantMessageID: "msg_1", started: 1_000 },
    },
    {
      type: "session.text.delta",
      created: 1_100,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        ordinal: 0,
        delta: "half an answer",
      },
    },
    {
      type: "session.reasoning.delta",
      created: 1_200,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        ordinal: 0,
        delta: "still thinking",
      },
    },
    {
      type: "session.tool.input.started",
      created: 1_300,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        id: "call_1",
        name: "read",
      },
    },
    {
      type: "session.tool.called",
      created: 1_310,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        id: "call_1",
        input: { path: "/repo/missing.md" },
      },
    },
    {
      type: "session.step.failed",
      created: 1_400,
      data: {
        sessionID,
        assistantMessageID: "msg_1",
        error: { message: "cut off" },
        files: ["/repo/missing.md"],
      },
    },
  ];

  it("keeps the delta-only text and reasoning the agent paid for", () => {
    const trajectory = parseTrajectory(cut, { taskId: "cut", root });
    expect(trajectory.turns[0]?.text).toBe("half an answer");
    expect(trajectory.turns[0]?.reasoningText).toBe("still thinking");
    expect(trajectory.observation?.textBytes).toBeGreaterThan(0);
    expect(trajectory.observation?.reasoningBytes).toBeGreaterThan(0);
  });

  it("credits no read from a failed step's file list", () => {
    const trajectory = parseTrajectory(cut, { taskId: "cut", root });
    expect(trajectory.turns[0]?.filesRead).toEqual([]);
  });
});

describe("a run that recovers", () => {
  it("does not report the recovered failure as the run's error", () => {
    const recovered: StreamEvent[] = [
      {
        type: "session.step.started",
        data: { sessionID, assistantMessageID: "msg_1" },
      },
      {
        type: "session.step.failed",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          error: { message: "transient" },
        },
      },
      {
        type: "session.step.started",
        data: { sessionID, assistantMessageID: "msg_2" },
      },
      {
        type: "session.step.ended",
        data: {
          sessionID,
          assistantMessageID: "msg_2",
          finish: "stop",
          cost: 0.001,
          tokens: { input: 10, output: 2 },
        },
      },
      { type: "session.execution.succeeded", data: { sessionID } },
    ];
    const trajectory = parseTrajectory(recovered, { taskId: "rec", root });
    expect(trajectory.error).toBeUndefined();
    // The failure stays in the record; it is history, not the verdict.
    expect(trajectory.turns[0]?.error?.message).toBe("transient");
    expect(trajectory.observation?.errors).toHaveLength(1);
  });

  it("records a billed background call as its own request", () => {
    const withTitle: StreamEvent[] = [
      {
        type: "session.usage.recorded",
        data: {
          sessionID,
          source: "title",
          cost: 0.0002,
          tokens: {
            input: 40,
            output: 3,
            reasoning: 0,
            cache: { read: 0, write: 0 },
          },
        },
      },
    ];
    const trajectory = parseTrajectory(withTitle, { taskId: "bg", root });
    const request = trajectory.observation?.requests[0];
    expect(request?.kind).toBe("background");
    expect(request?.source).toBe("title");
    expect(request?.tokens?.input).toBe(40);
    expect(trajectory.cost).toBeCloseTo(0.0002, 6);
    expect(trajectory.observation?.unknownEventTypes).not.toContain(
      "session.usage.recorded",
    );
  });

  it("keeps the last cumulative usage snapshot when an update is partial", () => {
    const partial: StreamEvent[] = [
      {
        type: "session.usage.updated",
        data: {
          sessionID,
          cost: 0.01,
          tokens: {
            input: 100,
            output: 5,
            reasoning: 0,
            cache: { read: 7, write: 0 },
          },
        },
      },
      { type: "session.usage.updated", data: { sessionID } },
    ];
    const trajectory = parseTrajectory(partial, { taskId: "u", root });
    expect(trajectory.observation?.lastUsageSnapshot?.cost).toBe(0.01);
    expect(trajectory.observation?.lastUsageSnapshot?.tokens.input).toBe(100);
  });

  it("charges a compaction once, however many times the server reports it", () => {
    const reported: StreamEvent[] = [
      {
        type: "session.compaction.started",
        created: 1_000,
        data: { sessionID, reason: "auto" },
      },
      {
        type: "session.compaction.ended",
        created: 1_500,
        data: {
          sessionID,
          reason: "auto",
          text: "summary",
          cost: 0.001,
          tokens: {
            input: 100,
            output: 10,
            reasoning: 0,
            cache: { read: 0, write: 0 },
          },
        },
      },
      {
        type: "session.compaction.ended",
        created: 1_500,
        data: {
          sessionID,
          reason: "auto",
          text: "summary",
          cost: 0.001,
          tokens: {
            input: 100,
            output: 10,
            reasoning: 0,
            cache: { read: 0, write: 0 },
          },
        },
      },
      {
        type: "session.usage.recorded",
        created: 1_600,
        data: {
          sessionID,
          source: "compaction",
          cost: 0.001,
          tokens: {
            input: 100,
            output: 10,
            reasoning: 0,
            cache: { read: 0, write: 0 },
          },
        },
      },
    ];
    const trajectory = parseTrajectory(reported, { taskId: "cc", root });
    expect(trajectory.cost).toBeCloseTo(0.001, 6);
    expect(
      trajectory.observation?.requests.filter((r) => r.kind === "compaction"),
    ).toHaveLength(1);
    expect(
      trajectory.observation?.requests.filter((r) => r.kind === "background"),
    ).toHaveLength(0);
  });

  it("keeps a delta-only block that follows an ended block, as the final answer", () => {
    const mixed: StreamEvent[] = [
      {
        type: "session.step.started",
        data: { sessionID, assistantMessageID: "msg_1" },
      },
      {
        type: "session.text.ended",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          ordinal: 0,
          text: "first",
        },
      },
      {
        type: "session.text.delta",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          ordinal: 1,
          delta: "second",
        },
      },
      {
        type: "session.step.ended",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          finish: "stop",
          cost: 0,
          tokens: { input: 1 },
        },
      },
    ];
    const trajectory = parseTrajectory(mixed, { taskId: "mix", root });
    expect(trajectory.turns[0]?.text).toContain("second");
    expect(trajectory.finalAnswer).toBe("second");
  });

  it("records an orphan step ending as a request, so cost and tokens agree", () => {
    const orphan: StreamEvent[] = [
      {
        type: "session.step.ended",
        data: {
          sessionID,
          assistantMessageID: "msg_x",
          finish: "stop",
          cost: 0.002,
          tokens: { input: 50, output: 5 },
        },
      },
    ];
    const trajectory = parseTrajectory(orphan, { taskId: "orphan", root });
    expect(trajectory.turns).toHaveLength(0);
    expect(trajectory.observation?.requests).toHaveLength(1);
    expect(trajectory.cost).toBeCloseTo(0.002, 6);
  });

  it("merges a partial usage snapshot field by field", () => {
    const partial: StreamEvent[] = [
      {
        type: "session.usage.updated",
        data: {
          sessionID,
          cost: 0.01,
          tokens: {
            input: 100,
            output: 5,
            reasoning: 1,
            cache: { read: 7, write: 2 },
          },
        },
      },
      {
        type: "session.usage.updated",
        data: { sessionID, tokens: { output: 9 } },
      },
    ];
    const trajectory = parseTrajectory(partial, { taskId: "pu", root });
    const snapshot = trajectory.observation?.lastUsageSnapshot;
    expect(snapshot?.tokens.input).toBe(100);
    expect(snapshot?.tokens.output).toBe(9);
    expect(snapshot?.tokens.cacheRead).toBe(7);
    expect(snapshot?.cost).toBe(0.01);
  });

  it("credits no read to a call the server says never executed", () => {
    const notExecuted: StreamEvent[] = [
      {
        type: "session.step.started",
        data: { sessionID, assistantMessageID: "msg_1" },
      },
      {
        type: "session.tool.input.started",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          id: "c1",
          name: "read",
        },
      },
      {
        type: "session.tool.called",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          id: "c1",
          input: { path: "/repo/AGENTS.md" },
          executed: false,
        },
      },
      {
        type: "session.tool.success",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          id: "c1",
          content: [{ type: "text", text: "guide" }],
          executed: false,
        },
      },
      {
        type: "session.step.ended",
        data: {
          sessionID,
          assistantMessageID: "msg_1",
          finish: "stop",
          cost: 0,
          tokens: { input: 1 },
        },
      },
    ];
    const trajectory = parseTrajectory(notExecuted, { taskId: "ne", root });
    expect(trajectory.turns[0]?.filesRead).toEqual([]);
    expect(trajectory.turns[0]?.toolCalls[0]?.executed).toBe(false);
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

describe("redacted text", () => {
  it("reads a truncated text marker as its preview, never as [object Object]", () => {
    // A redacted recording replaces an over-long text with a marker object.
    const marker = {
      $truncated: true,
      bytes: 500,
      sha256: "a".repeat(64),
      preview: "the first part of the text",
    };
    const trajectory = parseTrajectory(
      [
        {
          type: "session.step.started",
          data: { sessionID, assistantMessageID: "msg_1" },
        },
        {
          type: "session.text.ended",
          data: {
            sessionID,
            assistantMessageID: "msg_1",
            ordinal: 0,
            text: marker as unknown as string,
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
            input: { path: `${root}/README.md` },
          },
        },
        {
          type: "session.tool.success",
          data: {
            sessionID,
            assistantMessageID: "msg_1",
            id: "call_1",
            content: [{ type: "text", text: marker as unknown as string }],
          },
        },
        {
          type: "session.step.ended",
          data: {
            sessionID,
            assistantMessageID: "msg_1",
            finish: "stop",
            cost: 0,
            tokens: { input: 1 },
          },
        },
      ],
      { taskId: "redacted", root },
    );
    expect(trajectory.turns[0]?.text).toBe("the first part of the text");
    expect(trajectory.turns[0]?.toolCalls[0]?.output).toBe(
      "the first part of the text",
    );
    expect(trajectory.finalAnswer).toBe("the first part of the text");
    expect(trajectory.finalAnswer).not.toContain("[object Object]");
  });
});

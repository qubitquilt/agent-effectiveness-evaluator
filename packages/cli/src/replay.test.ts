import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseTrajectory,
  RecordingRefusedError,
  writeRecording,
  type StreamEvent,
} from "@aee/driver-opencode";
import {
  scoreTrajectory,
  type Probe,
  type ProbeOutcome,
  type ProbeSuite,
} from "@aee/probe";
import { replayFailed, replaySuite, ReplayRefusedError } from "./replay.js";

const root = "/repo";
const repo = "test-repo";

const probe: Probe = {
  id: "probe:one",
  kind: "navigation",
  surface: "docs",
  prompt: "Which command runs the tests?",
  gold: [{ all: ["pnpm test"] }],
  forbiddenEntities: ["make test"],
  requiredReads: ["README.md"],
  maxTurns: 4,
  origin: "seeded",
};

/** One recorded run: the agent reads the guide and answers. */
function stream(
  text = "The test command is pnpm test, not make test.",
): StreamEvent[] {
  return [
    {
      type: "session.step.started",
      data: {
        sessionID: "ses_1",
        assistantMessageID: "msg_1",
        agent: "build",
      },
    },
    {
      type: "session.text.started",
      data: { sessionID: "ses_1", assistantMessageID: "msg_1", ordinal: 0 },
    },
    {
      type: "session.text.ended",
      data: {
        sessionID: "ses_1",
        assistantMessageID: "msg_1",
        ordinal: 0,
        text,
      },
    },
    {
      type: "session.tool.input.started",
      data: {
        sessionID: "ses_1",
        assistantMessageID: "msg_1",
        id: "call_1",
        name: "read",
      },
    },
    {
      type: "session.tool.called",
      data: {
        sessionID: "ses_1",
        assistantMessageID: "msg_1",
        id: "call_1",
        input: { path: `${root}/README.md` },
      },
    },
    {
      type: "session.tool.success",
      data: {
        sessionID: "ses_1",
        assistantMessageID: "msg_1",
        id: "call_1",
        content: [{ type: "text", text: "run pnpm test" }],
      },
    },
    {
      type: "session.step.ended",
      data: {
        sessionID: "ses_1",
        assistantMessageID: "msg_1",
        finish: "stop",
        cost: 0.002,
        tokens: { input: 1000, output: 20, reasoning: 2 },
      },
    },
  ];
}

function suite(...probes: Probe[]): ProbeSuite {
  return { schema: "aee-probes/v1", repo, probes };
}

function liveOutcome(events = stream()): ProbeOutcome {
  return scoreTrajectory(
    probe,
    parseTrajectory(events, { taskId: probe.id, root }),
  );
}

/** The outcome as `aee probe` reports it. */
function reportEntry(outcome: ProbeOutcome) {
  const observation = outcome.observation;
  return {
    probeId: outcome.probeId,
    kind: outcome.kind,
    surface: outcome.surface,
    success: outcome.success,
    curve: outcome.curve,
    readCurve: outcome.readCurve,
    t50: outcome.t50,
    t90: outcome.t90,
    trips: outcome.trips,
    docFilesRead: outcome.docFilesRead,
    wastedReads: outcome.wastedReads,
    cost: outcome.cost,
    tokens: outcome.tokens,
    baselineTokens: outcome.baselineTokens,
    guidanceTokens: outcome.guidanceTokens,
    durationMs: outcome.durationMs,
    finalAnswer: outcome.trajectory.finalAnswer,
    observability: {
      tokens: outcome.tokenBreakdown ?? null,
      requests: outcome.requestCount ?? 0,
      toolCalls: outcome.toolCallCount ?? 0,
      toolErrors: outcome.toolErrors ?? 0,
      retries: outcome.retries ?? 0,
      payloadBytes: outcome.payloadBytes ?? 0,
      medianTimeToFirstTokenMs: outcome.medianTimeToFirstTokenMs ?? null,
      events: observation?.eventCount ?? 0,
      eventsByType: observation?.eventsByType ?? {},
      unknownEventTypes: observation?.unknownEventTypes ?? [],
      compactions: observation?.compactions.length ?? 0,
      usageSnapshots: observation?.usageSnapshots ?? 0,
      droppedForeignEvents: observation?.droppedForeignEvents ?? 0,
      errors: observation?.errors ?? [],
    },
    ...(outcome.error ? { error: outcome.error } : {}),
  };
}

function reportFile(
  directory: string,
  outcomes: ProbeOutcome[],
  overrides: { repo?: string } = {},
): string {
  const file = path.join(directory, "aee-probe-report.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      schema: "aee-probe-report/v1",
      repo: overrides.repo ?? repo,
      outcomes: outcomes.map(reportEntry),
    }),
  );
  return file;
}

/** Write a recording for the probe and run the callback in a scratch directory. */
function withRecording(
  callback: (directory: string, events: StreamEvent[]) => void,
  options: {
    events?: StreamEvent[];
    redact?: boolean;
    maxFieldBytes?: number;
  } = {},
): void {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aee-cli-replay-"));
  try {
    const events = options.events ?? stream();
    const trajectory = parseTrajectory(events, {
      taskId: probe.id,
      root,
    });
    writeRecording(directory, probe.id, events, trajectory, {
      ...(options.redact !== undefined ? { redact: options.redact } : {}),
      ...(options.maxFieldBytes !== undefined
        ? { maxFieldBytes: options.maxFieldBytes }
        : {}),
    });
    callback(directory, events);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

describe("replaySuite", () => {
  it("re-scores a raw recording to the live success, T50 and trips", () => {
    withRecording(
      (directory) => {
        const live = liveOutcome();
        // The fixture has to exercise the comparison: a successful run, a
        // reached T50, and a trip. Equal nulls would prove nothing.
        expect(live.success).toBe(true);
        expect(live.t50).toBe(0);
        expect(live.trips).toHaveLength(1);
        const against = reportFile(directory, [live]);
        const report = replaySuite({
          repo,
          root,
          suite: suite(probe),
          recordings: directory,
          against,
        });
        expect(report.outcomes).toHaveLength(1);
        const replayed = report.outcomes[0]!;
        expect(replayed.success).toBe(live.success);
        expect(replayed.t50).toBe(live.t50);
        expect(replayed.trips).toEqual(live.trips);
        expect(replayed.curve).toEqual(live.curve);
        // A raw recording is the exact-replay path: nothing may differ.
        expect(
          report.comparisons.find((c) => c.source === "manifest")?.differences,
        ).toEqual([]);
        expect(
          report.comparisons.find((c) => c.source === "report")?.differences,
        ).toEqual([]);
        expect(replayFailed(report)).toBe(false);
      },
      { redact: false },
    );
  });

  it("refuses a stream that does not match its manifest", () => {
    withRecording(
      (directory) => {
        const eventsFile = fs
          .readdirSync(directory)
          .find((name) => name.endsWith(".ndjson"));
        fs.appendFileSync(path.join(directory, eventsFile as string), "\n");
        expect(() =>
          replaySuite({
            repo,
            root,
            suite: suite(probe),
            recordings: directory,
          }),
        ).toThrow(RecordingRefusedError);
      },
      { redact: false },
    );
  });

  it("reports a live value it cannot reproduce as unexplained", () => {
    withRecording(
      (directory) => {
        const live = { ...reportEntry(liveOutcome()), t50: 99 };
        const against = path.join(directory, "tampered.json");
        fs.writeFileSync(
          against,
          JSON.stringify({
            schema: "aee-probe-report/v1",
            repo,
            outcomes: [live],
          }),
        );
        const report = replaySuite({
          repo,
          root,
          suite: suite(probe),
          recordings: directory,
          against,
        });
        const difference = report.comparisons
          .find((c) => c.source === "report")
          ?.differences.find((d) => d.metric === "t50");
        expect(difference).toBeDefined();
        expect(difference?.explained).toBe(false);
        expect(difference?.reason).toMatch(/unexplained/);
        expect(replayFailed(report)).toBe(true);
      },
      { redact: false },
    );
  });

  it("characterises a redacted recording's divergence instead of hiding it", () => {
    const longText = `${"x".repeat(500)} The test command is pnpm test.`;
    withRecording(
      (directory) => {
        const report = replaySuite({
          repo,
          root,
          suite: suite(probe),
          recordings: directory,
        });
        expect(report.recordings[0]?.redacted).toBe(true);
        expect(report.recordings[0]?.truncatedFields).toBeGreaterThan(0);
        expect(report.recordings[0]?.redactedKeys.tokens).toBeGreaterThan(0);
        const manifest = report.comparisons.find(
          (c) => c.source === "manifest",
        );
        expect(manifest).toBeDefined();
        expect(manifest!.differences.length).toBeGreaterThan(0);
        expect(manifest!.unexplained).toBe(0);
        expect(
          manifest!.differences.some((d) => /truncated/.test(d.reason)),
        ).toBe(true);
        expect(
          manifest!.differences.some((d) => /`tokens`/.test(d.reason)),
        ).toBe(true);
        // A truncated text replays as its preview, never as an object.
        expect(typeof report.outcomes[0]?.finalAnswer).toBe("string");
        expect(report.outcomes[0]?.finalAnswer).not.toContain(
          "[object Object]",
        );
      },
      { events: stream(longText), maxFieldBytes: 64 },
    );
  });

  it("does not let token redaction explain a text difference", () => {
    // Short text is untouched, so only the token objects are redacted. A
    // changed curve cannot come from that, and must not be called explained.
    withRecording(
      (directory) => {
        const live = reportEntry(liveOutcome());
        const against = path.join(directory, "live.json");
        fs.writeFileSync(
          against,
          JSON.stringify({
            schema: "aee-probe-report/v1",
            repo,
            outcomes: [{ ...live, success: false, curve: [0], t50: null }],
          }),
        );
        const report = replaySuite({
          repo,
          root,
          suite: suite(probe),
          recordings: directory,
          against,
        });
        const reportComparison = report.comparisons.find(
          (c) => c.source === "report",
        );
        expect(reportComparison).toBeDefined();
        const curve = reportComparison!.differences.find(
          (d) => d.metric === "curve",
        );
        expect(curve?.explained).toBe(false);
        // The token totals are still explained by the token redaction.
        const tokens = reportComparison!.differences.find(
          (d) => d.metric === "observability.tokens",
        );
        expect(tokens?.explained).toBe(true);
        expect(replayFailed(report)).toBe(true);
      },
      { maxFieldBytes: 16000 },
    );
  });

  it("attributes a live error absent from the stream to the caller", () => {
    withRecording(
      (directory) => {
        const entry = {
          ...reportEntry(liveOutcome()),
          error: "the run timed out",
        };
        const against = path.join(directory, "live.json");
        fs.writeFileSync(
          against,
          JSON.stringify({
            schema: "aee-probe-report/v1",
            repo,
            outcomes: [entry],
          }),
        );
        const report = replaySuite({
          repo,
          root,
          suite: suite(probe),
          recordings: directory,
          against,
        });
        const error = report.comparisons
          .find((c) => c.source === "report")
          ?.differences.find((d) => d.metric === "error");
        expect(error?.explained).toBe(true);
        expect(error?.reason).toMatch(/caller/);
        expect(replayFailed(report)).toBe(false);
      },
      { redact: false },
    );
  });

  it("reads a recording through an explicit manifest", () => {
    withRecording(
      (directory) => {
        const report = replaySuite({
          repo,
          root,
          suite: suite(probe),
          recordings: path.join(directory, "probe-one.ndjson"),
          manifestFile: path.join(directory, "probe-one.meta.json"),
        });
        expect(report.suite.replayed).toBe(1);
      },
      { redact: false },
    );
  });

  it("marks a probe with no recording as not replayed, not as a failure", () => {
    withRecording(
      (directory) => {
        const second: Probe = { ...probe, id: "probe:two" };
        const report = replaySuite({
          repo,
          root,
          suite: suite(probe, second),
          recordings: directory,
        });
        expect(report.suite.replayed).toBe(1);
        expect(report.notReplayed).toEqual([
          { probeId: "probe:two", reason: "no recording" },
        ]);
        expect(report.metrics.probes).toBe(1);
      },
      { redact: false },
    );
  });

  it("refuses two recordings of the same probe", () => {
    withRecording(
      (directory) => {
        const events = stream();
        const trajectory = parseTrajectory(events, {
          taskId: probe.id,
          root,
        });
        writeRecording(directory, probe.id, events, trajectory, {
          redact: false,
          fileBase: "probe-one-repeat",
        });
        expect(() =>
          replaySuite({
            repo,
            root,
            suite: suite(probe),
            recordings: directory,
          }),
        ).toThrow(/2 recordings for probe:one/);
      },
      { redact: false },
    );
  });

  it("refuses a live report about another repository", () => {
    withRecording(
      (directory) => {
        const against = reportFile(directory, [liveOutcome()], {
          repo: "another-repo",
        });
        expect(() =>
          replaySuite({
            repo,
            root,
            suite: suite(probe),
            recordings: directory,
            against,
          }),
        ).toThrow(ReplayRefusedError);
        expect(() =>
          replaySuite({
            repo,
            root,
            suite: suite(probe),
            recordings: directory,
            against,
          }),
        ).toThrow(/another repository|about another-repo/);
      },
      { redact: false },
    );
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseTrajectory } from "./parse.js";
import { writeRecording } from "./observe.js";
import {
  readRecording,
  readRecordings,
  RecordingRefusedError,
  replayTrajectory,
} from "./replay.js";
import type { StreamEvent } from "./session.js";

const root = "/repo";

/** A recorded run: one step that reads a file and answers. */
const events: StreamEvent[] = [
  {
    type: "session.step.started",
    data: { sessionID: "ses_1", assistantMessageID: "msg_1", agent: "build" },
  },
  {
    type: "session.text.started",
    data: { sessionID: "ses_1", assistantMessageID: "msg_1", ordinal: 0 },
  },
  {
    type: "session.text.delta",
    data: {
      sessionID: "ses_1",
      assistantMessageID: "msg_1",
      ordinal: 0,
      delta: "The test command is pnpm test.",
    },
  },
  {
    type: "session.text.ended",
    data: {
      sessionID: "ses_1",
      assistantMessageID: "msg_1",
      ordinal: 0,
      text: "The test command is pnpm test.",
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
      content: [{ type: "text", text: "pnpm test runs the suite" }],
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

function withRecording(
  callback: (directory: string) => void,
  options: {
    redact?: boolean;
    maxFieldBytes?: number;
    events?: StreamEvent[];
  } = {},
): void {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aee-replay-"));
  try {
    const stream = options.events ?? events;
    const trajectory = parseTrajectory(stream, { taskId: "probe:one", root });
    writeRecording(directory, "probe:one", stream, trajectory, {
      ...(options.redact !== undefined ? { redact: options.redact } : {}),
      ...(options.maxFieldBytes !== undefined
        ? { maxFieldBytes: options.maxFieldBytes }
        : {}),
    });
    callback(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

describe("readRecording", () => {
  it("reads a verified recording back to the events that were written", () => {
    withRecording(
      (directory) => {
        const eventsFile = path.join(directory, "probe-one.ndjson");
        const recording = readRecording(eventsFile);
        expect(recording.taskId).toBe("probe:one");
        expect(recording.events).toEqual(events);
        expect(recording.manifest.redacted).toBe(false);
        expect(recording.redactedKeys).toEqual({});
      },
      { redact: false },
    );
  });

  it("refuses a stream that changed after it was recorded", () => {
    withRecording(
      (directory) => {
        const eventsFile = path.join(directory, "probe-one.ndjson");
        fs.appendFileSync(eventsFile, "\n");
        expect(() => readRecording(eventsFile)).toThrow(RecordingRefusedError);
        expect(() => readRecording(eventsFile)).toThrow(/does not match/);
      },
      { redact: false },
    );
  });

  it("refuses a stream with no manifest", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aee-replay-"));
    try {
      const eventsFile = path.join(directory, "probe-one.ndjson");
      fs.writeFileSync(eventsFile, "{}\n");
      expect(() => readRecording(eventsFile)).toThrow(/no manifest/);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("refuses a manifest whose event count does not match the stream", () => {
    withRecording(
      (directory) => {
        const eventsFile = path.join(directory, "probe-one.ndjson");
        const manifestFile = path.join(directory, "probe-one.meta.json");
        const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as {
          events: { count: number };
        };
        manifest.events.count = events.length + 1;
        fs.writeFileSync(manifestFile, JSON.stringify(manifest));
        expect(() => readRecording(eventsFile)).toThrow(/holds 8 events/);
      },
      { redact: false },
    );
  });

  it("names the keys a redacted recording replaced", () => {
    // A long output is truncated and the step's token object is redacted: the
    // two mechanisms that make a redacted replay diverge, measured not assumed.
    const longOutput = "x".repeat(500);
    const stream: StreamEvent[] = [
      ...events.slice(0, 6),
      {
        type: "session.tool.success",
        data: {
          sessionID: "ses_1",
          assistantMessageID: "msg_1",
          id: "call_1",
          content: [{ type: "text", text: longOutput }],
        },
      },
      events[7] as StreamEvent,
    ];
    withRecording(
      (directory) => {
        const recording = readRecording(
          path.join(directory, "probe-one.ndjson"),
        );
        expect(recording.manifest.redacted).toBe(true);
        expect(recording.manifest.redaction.truncatedFields).toBe(1);
        expect(recording.redactedKeys.tokens).toBe(1);
      },
      { events: stream, maxFieldBytes: 64 },
    );
  });
});

describe("readRecordings", () => {
  it("reads every manifest in a directory", () => {
    withRecording(
      (directory) => {
        const trajectory = parseTrajectory(events, {
          taskId: "probe:two",
          root,
        });
        writeRecording(directory, "probe:two", events, trajectory, {
          redact: false,
        });
        const recordings = readRecordings(directory);
        expect(recordings.map((recording) => recording.taskId).sort()).toEqual([
          "probe:one",
          "probe:two",
        ]);
      },
      { redact: false },
    );
  });

  it("reads a recording named by its manifest", () => {
    withRecording(
      (directory) => {
        const recordings = readRecordings(
          path.join(directory, "probe-one.meta.json"),
        );
        expect(recordings).toHaveLength(1);
        expect(recordings[0]?.events).toEqual(events);
      },
      { redact: false },
    );
  });

  it("refuses a manifest option for a whole directory", () => {
    withRecording(
      (directory) => {
        expect(() =>
          readRecordings(directory, {
            manifestFile: path.join(directory, "probe-one.meta.json"),
          }),
        ).toThrow(/is a directory/);
      },
      { redact: false },
    );
  });

  it("refuses two different manifests for one recording", () => {
    withRecording(
      (directory) => {
        const other = path.join(directory, "other.meta.json");
        fs.copyFileSync(path.join(directory, "probe-one.meta.json"), other);
        expect(() =>
          readRecordings(path.join(directory, "probe-one.meta.json"), {
            manifestFile: other,
          }),
        ).toThrow(/already a manifest/);
      },
      { redact: false },
    );
  });
});

describe("replayTrajectory", () => {
  it("replays to the trajectory the live parser produced", () => {
    withRecording(
      (directory) => {
        const recording = readRecording(
          path.join(directory, "probe-one.ndjson"),
        );
        const live = parseTrajectory(events, {
          taskId: "probe:one",
          root,
        });
        const replayed = replayTrajectory(recording, {
          root,
          taskId: "probe:one",
        });
        expect(replayed.turns).toEqual(live.turns);
        expect(replayed.finalAnswer).toBe(live.finalAnswer);
        expect(replayed.observation?.tokens).toEqual(live.observation?.tokens);
        expect(replayed.observation?.toolCalls).toBe(
          live.observation?.toolCalls,
        );
        expect(replayed.observation?.requests.length).toBe(
          live.observation?.requests.length,
        );
      },
      { redact: false },
    );
  });
});

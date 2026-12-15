import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  redactPayload,
  writeRecording,
  type RecordingManifest,
} from "./observe.js";
import { parseTrajectory } from "./parse.js";
import type { StreamEvent } from "./session.js";

const events: StreamEvent[] = [
  {
    type: "session.step.started",
    data: { sessionID: "ses_1", assistantMessageID: "msg_1" },
  },
  {
    type: "session.tool.called",
    data: {
      sessionID: "ses_1",
      assistantMessageID: "msg_1",
      id: "call_1",
      input: {
        command: "curl -H",
        apiKey: "sk-live-1234567890",
        nested: { access_token: "tok-1234567890", file: "README.md" },
      },
    },
  },
  {
    type: "session.tool.success",
    data: {
      sessionID: "ses_1",
      assistantMessageID: "msg_1",
      id: "call_1",
      content: [{ type: "text", text: "x".repeat(500) }],
    },
  },
];

describe("redactPayload", () => {
  it("replaces secret values at any depth and counts them", () => {
    const { value, report } = redactPayload(events[1], {});
    const input = (
      value as {
        data: { input: { apiKey: string; nested: { access_token: string } } };
      }
    ).data.input;
    expect(input.apiKey).toBe("[redacted]");
    expect(input.nested.access_token).toBe("[redacted]");
    expect(report.redactedFields).toBe(2);
    // The caller's events are untouched: the parser still reads the originals.
    expect((events[1]?.data?.input as { apiKey: string }).apiKey).toBe(
      "sk-live-1234567890",
    );
  });

  it("truncates a long string to its size, hash and a preview", () => {
    const { value, report } = redactPayload(events[2], { maxFieldBytes: 64 });
    const content = (value as { data: { content: Array<{ text: unknown }> } })
      .data.content;
    const text = content[0]?.text as {
      $truncated: true;
      bytes: number;
      sha256: string;
      preview: string;
    };
    expect(text.$truncated).toBe(true);
    expect(text.bytes).toBe(500);
    expect(text.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(text.preview.length).toBeLessThanOrEqual(200);
    expect(report.truncatedFields).toBe(1);
  });

  it("never lets the preview exceed the caller's own cap", () => {
    const { value } = redactPayload(
      { text: "y".repeat(500) },
      { maxFieldBytes: 32 },
    );
    const truncated = value.text as unknown as { preview: string };
    expect(truncated.preview.length).toBeLessThanOrEqual(32);
  });

  it("measures the preview in bytes, so multibyte text cannot exceed the cap", () => {
    const { value } = redactPayload(
      { text: "é".repeat(200) },
      { maxFieldBytes: 32 },
    );
    const truncated = value.text as unknown as { preview: string };
    expect(
      new TextEncoder().encode(truncated.preview).length,
    ).toBeLessThanOrEqual(32);
  });

  it("survives a cyclic payload instead of losing the recording", () => {
    const cyclic: Record<string, unknown> = { name: "loop" };
    cyclic.self = cyclic;
    const { value } = redactPayload({ data: cyclic }, {});
    expect((value.data as { self: unknown }).self).toBe("[circular]");
  });

  it("redacts the common credential key forms recorded runs carry", () => {
    const { value, report } = redactPayload(
      {
        input: {
          token: "a",
          GITHUB_TOKEN: "b",
          authToken: "c",
          dbPassword: "d",
        },
      },
      {},
    );
    expect(value.input).toEqual({
      token: "[redacted]",
      GITHUB_TOKEN: "[redacted]",
      authToken: "[redacted]",
      dbPassword: "[redacted]",
    });
    expect(report.redactedFields).toBe(4);
  });

  it("keeps values verbatim when redaction is off", () => {
    const { value, report } = redactPayload(events[1], { redact: false });
    expect(value).toBe(events[1]);
    expect(report).toEqual({ redactedFields: 0, truncatedFields: 0 });
  });
});

describe("writeRecording", () => {
  it("writes a redacted NDJSON stream and a manifest that verifies it", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aee-record-"));
    try {
      const trajectory = parseTrajectory(events, {
        taskId: "probe:recording",
        root: "/repo",
      });
      const result = writeRecording(
        directory,
        "probe:recording",
        events,
        trajectory,
        {
          maxFieldBytes: 64,
        },
      );

      const body = fs.readFileSync(result.eventsFile, "utf8");
      expect(body).not.toContain("sk-live-1234567890");
      expect(body.split("\n").filter(Boolean)).toHaveLength(events.length);

      const manifest = JSON.parse(
        fs.readFileSync(result.manifestFile, "utf8"),
      ) as RecordingManifest;
      expect(manifest.schema).toBe("aee-recording/v1");
      expect(manifest.redacted).toBe(true);
      expect(manifest.events.count).toBe(events.length);
      expect(manifest.events.sha256).toBe(result.eventsSha256);
      expect(manifest.events.bytes).toBe(new TextEncoder().encode(body).length);
      expect(manifest.redaction.redactedFields).toBe(2);
      expect(result.report.truncatedFields).toBeGreaterThanOrEqual(1);
      expect(manifest.observation?.sessionId).toBe("ses_1");
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it } from "vitest";
import {
  isSecretKey,
  medianTimeToFirstTokenMs,
  observationFromTrajectory,
  payloadBytes,
  tokenBreakdownFromTurns,
  utf8Bytes,
  type RequestObservation,
  type Trajectory,
} from "./index.js";

const trajectory: Trajectory = {
  taskId: "probe-1",
  durationMs: 100,
  finalAnswer: "done",
  rootVerified: true,
  firstWorkdir: "/repo",
  turns: [
    {
      index: 0,
      text: "hello",
      toolCalls: [
        {
          tool: "read",
          input: { path: "a.md" },
          output: "content",
          status: "completed",
          workdir: "/repo",
        },
        {
          tool: "shell",
          input: { command: "false" },
          output: "boom",
          status: "error",
          workdir: "/repo",
        },
      ],
      filesRead: ["a.md"],
      tokens: {
        input: 100,
        output: 10,
        reasoning: 5,
        cacheRead: 40,
        cacheWrite: 2,
      },
      cost: 0.01,
    },
    {
      index: 1,
      text: "",
      toolCalls: [],
      filesRead: [],
      tokens: null,
      cost: null,
    },
  ],
};

describe("tokenBreakdownFromTurns", () => {
  it("sums each kind and keeps cache out of the total", () => {
    expect(tokenBreakdownFromTurns(trajectory.turns)).toEqual({
      input: 100,
      output: 10,
      reasoning: 5,
      cacheRead: 40,
      cacheWrite: 2,
      total: 115,
    });
  });

  it("is zero for a run with no reported tokens", () => {
    expect(tokenBreakdownFromTurns([]).total).toBe(0);
  });
});

describe("observationFromTrajectory", () => {
  it("derives requests and tool counts from the turns alone", () => {
    const observation = observationFromTrajectory(trajectory);
    expect(observation.requests).toHaveLength(2);
    expect(observation.requests[0]?.toolCallCount).toBe(2);
    expect(observation.toolCalls).toBe(2);
    expect(observation.toolErrors).toBe(1);
    expect(observation.cost).toBe(0.01);
    expect(observation.tokens.total).toBe(115);
    // Payload bytes are the driver's to report. Derived means unmeasured.
    expect(observation.totalPayloadBytes).toBe(0);
  });
});

describe("medianTimeToFirstTokenMs", () => {
  const request = (timeToFirstTokenMs?: number): RequestObservation => ({
    index: 0,
    kind: "step",
    tokens: null,
    cost: null,
    textBytes: 0,
    reasoningBytes: 0,
    toolCallCount: 0,
    filesRead: [],
    ...(timeToFirstTokenMs !== undefined ? { timeToFirstTokenMs } : {}),
  });

  it("takes the median of the reported values and ignores the rest", () => {
    expect(
      medianTimeToFirstTokenMs([
        request(100),
        request(),
        request(300),
        request(200),
      ]),
    ).toBe(200);
  });

  it("is null when no request reported a first token", () => {
    expect(medianTimeToFirstTokenMs([request()])).toBeNull();
  });
});

describe("byte accounting", () => {
  it("counts UTF-8 bytes, not characters", () => {
    expect(utf8Bytes("abc")).toBe(3);
    expect(utf8Bytes("café")).toBe(5);
  });

  it("measures a payload as its JSON serialisation", () => {
    expect(payloadBytes({ a: 1 })).toBe(utf8Bytes('{"a":1}'));
    expect(payloadBytes(undefined)).toBe(0);
  });

  it("survives a value JSON cannot serialise", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(payloadBytes(cyclic)).toBe(0);
  });
});

describe("isSecretKey", () => {
  it("matches the keys credentials travel under", () => {
    for (const key of [
      "apiKey",
      "api_key",
      "access_token",
      "authorization",
      "password",
      "client_secret",
      "credentials",
      // Bare, env-style, and camelCase-compound forms.
      "token",
      "GITHUB_TOKEN",
      "authToken",
      "apiToken",
      "secretKey",
      "dbPassword",
      "sessionCookie",
      "bearer",
      // Prefix, suffix and plural forms of the compound families.
      "x-api-key",
      "x-api-key-v2",
      "xApiKey",
      "apiKeyV2",
      "apiKeys",
      "tokens",
      "accessTokens",
      "passWord",
    ]) {
      expect(isSecretKey(key), key).toBe(true);
    }
  });

  it("leaves ordinary keys alone, including words containing those letters", () => {
    for (const key of [
      "author",
      "tokenCount",
      "inputTokens",
      "outputTokens",
      "secretary",
      "path",
      "model",
    ]) {
      expect(isSecretKey(key), key).toBe(false);
    }
  });
});

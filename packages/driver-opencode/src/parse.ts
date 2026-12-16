import path from "node:path";
import {
  emptyTokenBreakdown,
  payloadBytes,
  tokenBreakdownFromTurns,
  utf8Bytes,
  type CompactionObservation,
  type ModelObservation,
  type RequestObservation,
  type RetryObservation,
  type StepTokens,
  type StructuredErrorObservation,
  type TokenBreakdown,
  type Trajectory,
  type TrajectoryObservation,
  type TrajectoryTurn,
  type ToolCall,
} from "@aee/core";
import type { StreamEvent } from "./session.js";

export interface ParseOptions {
  taskId: string;
  /** The repository root. Paths in the stream are absolute. */
  root: string;
  /** Wall clock in milliseconds, used when the stream carries no timing. */
  durationMs?: number;
  /** Set when the run did not finish cleanly. */
  error?: string;
  /** The session the run happened in, when the caller knows it and the stream does not say. */
  sessionId?: string;
  /** Events the subscription delivered for other sessions and the run dropped. */
  droppedForeignEvents?: number;
}

/** A tool call, while the run is still going. */
interface PendingCall {
  id: string;
  name: string;
  message?: string;
  input?: unknown;
  inputText: string;
  output?: string;
  outputBytes: number;
  status: string;
  startedAt?: number;
  endedAt?: number;
  metadata?: Record<string, unknown>;
  error?: StructuredErrorObservation;
  executed?: boolean;
}

/** A compaction, while its model call is still going. */
interface PendingCompaction {
  reason: "auto" | "manual";
  startedAt?: number;
  text: string;
}

/**
 * Every event type the parser interprets. Anything else is counted in the
 * observation under its own name and listed as unknown, so a server that
 * starts publishing a new event does not lose it silently.
 */
const KNOWN_EVENT_TYPES = new Set([
  "session.created",
  "session.agent.selected",
  "session.model.selected",
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.step.started",
  "session.step.first-token",
  "session.step.streamed",
  "session.step.ended",
  "session.step.failed",
  "session.text.started",
  "session.text.delta",
  "session.text.ended",
  "session.reasoning.started",
  "session.reasoning.delta",
  "session.reasoning.ended",
  "session.tool.input.started",
  "session.tool.input.delta",
  "session.tool.input.ended",
  "session.tool.called",
  "session.tool.progress",
  "session.tool.success",
  "session.tool.failed",
  "session.retry.scheduled",
  "session.compaction.started",
  "session.compaction.delta",
  "session.compaction.ended",
  "session.compaction.failed",
  "session.usage.updated",
  "session.usage.recorded",
  "session.status",
  "session.idle",
  "session.synthetic",
  "session.shell.started",
  "session.shell.ended",
  "permission.asked",
  "permission.replied",
]);

/** The text a tool returned, whatever shape the server wrote it in. */
function outputText(
  content: Array<{ type?: string; text?: string }> | undefined,
): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((item) => (typeof item?.text === "string" ? item.text : ""))
    .join("");
}

/**
 * Text from an event field.
 *
 * A redacted recording replaces an over-long string with a marker object
 * carrying its size, hash and preview. Reading that marker as text would put
 * "[object Object]" into the turn, so the preview is taken instead. A value
 * with no preview reads as empty, like a field the stream did not send.
 */
function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (
    value !== null &&
    typeof value === "object" &&
    typeof (value as { preview?: unknown }).preview === "string"
  ) {
    return (value as { preview: string }).preview;
  }
  return "";
}

/** Repository-relative path, or null when the path is outside the repository. */
function relativeToRoot(root: string, candidate: string): string | null {
  if (!candidate) return null;
  const absolute = path.isAbsolute(candidate)
    ? candidate
    : path.resolve(root, candidate);
  const relative = path.relative(root, absolute);
  if (relative === "") return null;
  if (relative.startsWith("..")) return null;
  return relative.split(path.sep).join("/");
}

/** File extensions a path-like token may carry. */
const PATH_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "go",
  "py",
  "rb",
  "rs",
  "java",
  "kt",
  "md",
  "mdx",
  "yaml",
  "yml",
  "toml",
  "json",
  "sql",
  "sh",
  "css",
  "html",
  "xml",
  "proto",
  "tf",
  "txt",
  "lock",
  "mod",
  "sum",
  "env",
]);

/**
 * Whether a token looks like a file path.
 *
 * A token counts when it carries a known extension, or when it names a
 * directory. This keeps command names and flags out of the result.
 */
function looksLikePath(token: string): boolean {
  if (token.length < 2 || token.length > 200) return false;
  if (/^[a-z]+$/i.test(token)) return false;
  const dot = token.lastIndexOf(".");
  if (dot > 0) {
    const extension = token.slice(dot + 1).toLowerCase();
    if (PATH_EXTENSIONS.has(extension)) return true;
  }
  return token.includes("/") && !token.endsWith("/");
}

/**
 * The files a tool call touched.
 *
 * A read call names its file. A glob or a grep returns paths in its output. A
 * shell call names its files in the command itself, because an agent that
 * runs `sed -n 1,80p README.md` has read README.md whether or not the tool
 * was named read.
 *
 * A call that failed is not a read. Counting it would turn a wrong path into
 * a cost the agent never paid.
 */
function filesFromCall(
  tool: string,
  input: unknown,
  output: string,
  status: string,
  root: string,
  executed?: boolean,
): string[] {
  if (status !== "completed") return [];
  // A call the server reports as not executed read nothing, whatever it returned.
  if (executed === false) return [];
  const found: string[] = [];
  const add = (candidate: string): void => {
    const relative = relativeToRoot(root, candidate);
    if (relative && !found.includes(relative)) found.push(relative);
  };

  if (tool === "read") {
    const record = input as { path?: string } | undefined;
    if (record?.path) add(record.path);
    return found;
  }

  if (tool === "shell") {
    const record = input as { command?: string } | undefined;
    const command = record?.command ?? "";
    for (const token of command.split(/\s+/)) {
      const cleaned = token.replace(/^['"`]|['"`]$/g, "");
      if (!looksLikePath(cleaned)) continue;
      if (cleaned.startsWith("-")) continue;
      add(cleaned);
    }
    return found;
  }

  if (tool === "glob" || tool === "grep" || tool === "list") {
    for (const token of output.split(/\s+/)) {
      const cleaned = token.replace(/^['"`]|['"`]$/g, "");
      const withoutLine = cleaned.replace(/:\d+(?::\d+)?$/, "");
      if (!looksLikePath(withoutLine)) continue;
      add(withoutLine);
    }
  }
  return found;
}

/** The epoch milliseconds an event happened at, by the best clock it carries. */
function eventTime(event: StreamEvent): number | undefined {
  return event.created ?? event.receivedAt;
}

type RawTokens = {
  input?: number;
  output?: number;
  reasoning?: number;
  cache?: { read?: number; write?: number };
};

/** A step's tokens, in the shape the trajectory carries them. */
function stepTokens(tokens: RawTokens | undefined): StepTokens | null {
  if (!tokens) return null;
  return {
    input: tokens.input ?? 0,
    output: tokens.output ?? 0,
    reasoning: tokens.reasoning ?? 0,
    cacheRead: tokens.cache?.read ?? 0,
    cacheWrite: tokens.cache?.write ?? 0,
  };
}

type RawError = {
  type?: string;
  message?: string;
  status?: number;
  retryAfterMs?: number;
};

/** An error in the server's shape, reduced to the fields monitoring reads. */
function structuredError(
  record: RawError | undefined,
): StructuredErrorObservation | undefined {
  if (!record) return undefined;
  return {
    ...(record.type ? { type: record.type } : {}),
    message: record.message ?? "the run failed",
    ...(record.status !== undefined ? { status: record.status } : {}),
    ...(record.retryAfterMs !== undefined
      ? { retryAfterMs: record.retryAfterMs }
      : {}),
  };
}

type RawModel = { providerID?: string; id?: string; variant?: string };

function modelOf(model: RawModel | undefined): ModelObservation | undefined {
  if (!model?.id) return undefined;
  return {
    providerID: model.providerID ?? "",
    id: model.id,
    ...(model.variant ? { variant: model.variant } : {}),
  };
}

/**
 * Turn the event stream into a trajectory with its observation.
 *
 * The parser is pure so it can be tested against a recorded stream without
 * running an agent.
 *
 * A step is one assistant turn and one model request: it opens with a step
 * that started, carries the text, the reasoning and the tool calls of that
 * turn, and closes with the step that ended (or failed), which carries the
 * cost and the token counts. Everything the server publishes about the run
 * lands in the observation: retries, compactions, usage snapshots, the
 * events it does not interpret, and the byte size of the whole stream.
 */
export function parseTrajectory(
  events: StreamEvent[],
  options: ParseOptions,
): Trajectory {
  const turns: TrajectoryTurn[] = [];
  const calls = new Map<string, PendingCall>();
  const openText = new Map<string, string>();
  const openReasoning = new Map<string, string>();
  const requests: RequestObservation[] = [];
  const compactions: CompactionObservation[] = [];
  const retries: RetryObservation[] = [];
  const errors: StructuredErrorObservation[] = [];
  const eventsByType: Record<string, number> = {};
  let current: TrajectoryTurn | null = null;
  let currentMessage: string | undefined;
  let currentStartedAt: number | undefined;
  let blocks: string[] = [];
  let reasoningBlocks: string[] = [];
  let stepCalls: PendingCall[] = [];
  let lastText = "";
  // The caller's verdict (a timeout, an abort) outranks anything in the
  // stream and is never cleared by it. Stream-sourced errors are cleared
  // when the run goes on to succeed.
  const callerError: string | undefined = options.error;
  let error: string | undefined;
  let totalCost = 0;
  let totalPayload = 0;
  let textBytesTotal = 0;
  let reasoningBytesTotal = 0;
  let sessionId: string | undefined = options.sessionId;
  let runAgent: string | undefined;
  let runModel: ModelObservation | undefined;
  let runStartedAt: number | undefined;
  let runEndedAt: number | undefined;
  let usageSnapshots = 0;
  let lastUsage: { cost: number; tokens: TokenBreakdown } | undefined;
  let openCompaction: PendingCompaction | null = null;
  let lastCompactionEndKey: string | null = null;

  /**
   * Move text and reasoning that arrived only as deltas into the finished
   * blocks. A step that fails mid-stream never sends its `ended` events, so
   * without this the deltas it paid for would vanish from the record.
   */
  const drainOpen = (): void => {
    for (const text of openText.values()) {
      if (text) {
        blocks.push(text);
        lastText = text;
      }
    }
    for (const text of openReasoning.values()) {
      if (text) reasoningBlocks.push(text);
    }
    openText.clear();
    openReasoning.clear();
  };

  const flush = (tokens: StepTokens | null, cost: number | null): void => {
    if (!current) return;
    drainOpen();
    // Re-join unconditionally: a delta-only block that followed an ended
    // block is in `blocks` now, and the text set by the closing handler
    // predates the drain.
    current.text = blocks.join("\n");
    for (const call of stepCalls) {
      const endedAt = call.endedAt;
      const startedAt = call.startedAt;
      const tool: ToolCall = {
        tool: call.name,
        input: call.input,
        output: call.output ?? "",
        status: call.status,
        workdir: workdirOf(call, options.root),
        ...(call.id ? { id: call.id } : {}),
        ...(startedAt !== undefined ? { startedAt } : {}),
        ...(endedAt !== undefined ? { endedAt } : {}),
        ...(startedAt !== undefined &&
        endedAt !== undefined &&
        endedAt >= startedAt
          ? { durationMs: endedAt - startedAt }
          : {}),
        inputBytes:
          call.input !== undefined
            ? payloadBytes(call.input)
            : utf8Bytes(call.inputText),
        outputBytes: call.outputBytes,
        ...(call.metadata ? { metadata: call.metadata } : {}),
        ...(call.error ? { error: call.error } : {}),
        ...(call.executed !== undefined ? { executed: call.executed } : {}),
      };
      current.toolCalls.push(tool);
      for (const file of filesFromCall(
        call.name,
        call.input,
        call.output ?? "",
        call.status,
        options.root,
        call.executed,
      )) {
        if (!current.filesRead.includes(file)) current.filesRead.push(file);
      }
    }
    current.tokens = tokens;
    current.cost = cost;
    const reasoningText = reasoningBlocks.join("\n");
    if (reasoningText) current.reasoningText = reasoningText;
    if (current.endedAt !== undefined && currentStartedAt !== undefined) {
      // Envelope times and the step's own start can come from different
      // clocks. A negative span is a clock disagreement, not a duration.
      if (current.endedAt >= currentStartedAt) {
        current.durationMs = current.endedAt - currentStartedAt;
      }
    }
    if (
      current.firstTokenAt !== undefined &&
      currentStartedAt !== undefined &&
      current.timeToFirstTokenMs === undefined &&
      current.firstTokenAt >= currentStartedAt
    ) {
      current.timeToFirstTokenMs = current.firstTokenAt - currentStartedAt;
    }
    turns.push(current);
    const textBytes = utf8Bytes(current.text);
    const reasoningBytes = utf8Bytes(reasoningText);
    textBytesTotal += textBytes;
    reasoningBytesTotal += reasoningBytes;
    requests.push({
      index: requests.length,
      kind: "step",
      ...(current.messageId ? { messageId: current.messageId } : {}),
      ...(current.agent ? { agent: current.agent } : {}),
      ...(current.model ? { model: current.model } : {}),
      ...(current.startedAt !== undefined
        ? { startedAt: current.startedAt }
        : {}),
      ...(current.firstTokenAt !== undefined
        ? { firstTokenAt: current.firstTokenAt }
        : {}),
      ...(current.endedAt !== undefined ? { endedAt: current.endedAt } : {}),
      ...(current.durationMs !== undefined
        ? { durationMs: current.durationMs }
        : {}),
      ...(current.timeToFirstTokenMs !== undefined
        ? { timeToFirstTokenMs: current.timeToFirstTokenMs }
        : {}),
      ...(current.finish ? { finish: current.finish } : {}),
      ...(current.rawFinish ? { rawFinish: current.rawFinish } : {}),
      tokens,
      cost,
      textBytes,
      reasoningBytes,
      toolCallCount: current.toolCalls.length,
      filesRead: [...current.filesRead],
      ...(current.error ? { error: current.error } : {}),
    });
    current = null;
    currentStartedAt = undefined;
    stepCalls = [];
    blocks = [];
    reasoningBlocks = [];
    openText.clear();
    openReasoning.clear();
  };

  for (const event of events) {
    eventsByType[event.type] = (eventsByType[event.type] ?? 0) + 1;
    // Measure what the server sent, not the receive stamp this process added.
    totalPayload += payloadBytes({ ...event, receivedAt: undefined });
    const data = event.data;
    const at = eventTime(event);
    if (at !== undefined && runStartedAt === undefined) runStartedAt = at;
    if (at !== undefined) runEndedAt = at;
    if (data?.sessionID && !sessionId) sessionId = data.sessionID;
    if (!data) continue;

    if (event.type === "session.created") {
      const model = modelOf(data.model);
      if (model && !runModel) runModel = model;
      if (typeof data.agent === "string" && !runAgent) runAgent = data.agent;
      continue;
    }

    if (event.type === "session.agent.selected") {
      if (typeof data.agent === "string") runAgent = data.agent;
      continue;
    }

    if (event.type === "session.model.selected") {
      const model = modelOf(data.model);
      if (model) runModel = model;
      continue;
    }

    if (event.type === "session.usage.updated") {
      usageSnapshots++;
      // A snapshot that omits a field keeps the last reported value, field
      // by field. The snapshot is cumulative, so a partial one must not
      // zero out the parts it simply did not repeat.
      const raw = stepTokens(data.tokens);
      const prev = lastUsage?.tokens ?? emptyTokenBreakdown();
      lastUsage = {
        cost: data.cost ?? lastUsage?.cost ?? 0,
        tokens: raw
          ? {
              input: data.tokens?.input ?? prev.input,
              output: data.tokens?.output ?? prev.output,
              reasoning: data.tokens?.reasoning ?? prev.reasoning,
              cacheRead: data.tokens?.cache?.read ?? prev.cacheRead,
              cacheWrite: data.tokens?.cache?.write ?? prev.cacheWrite,
              total: 0,
            }
          : prev,
      };
      lastUsage.tokens.total =
        lastUsage.tokens.input +
        lastUsage.tokens.output +
        lastUsage.tokens.reasoning;
      continue;
    }

    if (event.type === "session.usage.recorded") {
      // A billed model call the agent loop did not make: a title, a
      // compaction or a generate call, charged to this session. For a
      // compaction the server reports the same charge again on
      // `compaction.ended`, which is the authoritative record; counting
      // both would bill one call twice.
      if (data.source === "compaction") continue;
      const tokens = stepTokens(data.tokens);
      const cost = data.cost ?? null;
      if (cost !== null) totalCost += cost;
      requests.push({
        index: requests.length,
        kind: "background",
        ...(typeof data.source === "string" ? { source: data.source } : {}),
        ...(at !== undefined ? { endedAt: at } : {}),
        tokens,
        cost,
        textBytes: 0,
        reasoningBytes: 0,
        toolCallCount: 0,
        filesRead: [],
      });
      continue;
    }

    if (event.type === "session.retry.scheduled") {
      const retryError = structuredError(data.error);
      retries.push({
        attempt: data.attempt ?? retries.length + 1,
        ...(data.at !== undefined ? { at: data.at } : {}),
        ...(retryError ? { error: retryError } : {}),
      });
      continue;
    }

    if (event.type === "session.compaction.started") {
      // A second start while one is open is a duplicate report of the same
      // call, not a new one. Keep the first start the clock saw.
      if (!openCompaction) {
        openCompaction = {
          reason: data.reason === "manual" ? "manual" : "auto",
          text: "",
          ...(at !== undefined ? { startedAt: at } : {}),
        };
      }
      continue;
    }

    if (event.type === "session.compaction.delta") {
      if (openCompaction) openCompaction.text += textOf(data.text);
      continue;
    }

    if (event.type === "session.compaction.ended") {
      // A repeated ending for the same call is one charge reported twice.
      const endKey = `${at ?? ""}|${data.cost ?? ""}|${JSON.stringify(data.tokens ?? null)}|${data.text ?? ""}`;
      if (endKey === lastCompactionEndKey && !openCompaction) continue;
      lastCompactionEndKey = endKey;
      const tokens = stepTokens(data.tokens);
      const cost = data.cost ?? null;
      if (cost !== null) totalCost += cost;
      const compaction: CompactionObservation = {
        reason:
          openCompaction?.reason ??
          (data.reason === "manual" ? "manual" : "auto"),
        ...(openCompaction?.startedAt !== undefined
          ? { startedAt: openCompaction.startedAt }
          : {}),
        ...(at !== undefined ? { endedAt: at } : {}),
        ...(openCompaction?.startedAt !== undefined &&
        at !== undefined &&
        at >= openCompaction.startedAt
          ? { durationMs: at - openCompaction.startedAt }
          : {}),
        tokens,
        cost,
        // An empty ended text does not erase the deltas that preceded it.
        textBytes: utf8Bytes(textOf(data.text) || openCompaction?.text || ""),
      };
      compactions.push(compaction);
      requests.push({
        index: requests.length,
        kind: "compaction",
        ...(modelOf(data.model) ? { model: modelOf(data.model) } : {}),
        ...(compaction.startedAt !== undefined
          ? { startedAt: compaction.startedAt }
          : {}),
        ...(compaction.endedAt !== undefined
          ? { endedAt: compaction.endedAt }
          : {}),
        ...(compaction.durationMs !== undefined
          ? { durationMs: compaction.durationMs }
          : {}),
        tokens,
        cost,
        textBytes: compaction.textBytes,
        reasoningBytes: 0,
        toolCallCount: 0,
        filesRead: [],
      });
      openCompaction = null;
      continue;
    }

    if (event.type === "session.compaction.failed") {
      const compactionError = structuredError(data.error);
      if (compactionError) errors.push(compactionError);
      const tokens = stepTokens(data.tokens);
      const cost = data.cost ?? null;
      if (cost !== null) totalCost += cost;
      const failedCompaction: CompactionObservation = {
        reason:
          openCompaction?.reason ??
          (data.reason === "manual" ? "manual" : "auto"),
        ...(openCompaction?.startedAt !== undefined
          ? { startedAt: openCompaction.startedAt }
          : {}),
        ...(at !== undefined ? { endedAt: at } : {}),
        tokens,
        cost,
        textBytes: utf8Bytes(openCompaction?.text ?? ""),
        ...(compactionError ? { error: compactionError } : {}),
      };
      compactions.push(failedCompaction);
      // A failed compaction is still a billed request, like a successful one.
      requests.push({
        index: requests.length,
        kind: "compaction",
        ...(failedCompaction.startedAt !== undefined
          ? { startedAt: failedCompaction.startedAt }
          : {}),
        ...(failedCompaction.endedAt !== undefined
          ? { endedAt: failedCompaction.endedAt }
          : {}),
        tokens,
        cost,
        textBytes: failedCompaction.textBytes,
        reasoningBytes: 0,
        toolCallCount: 0,
        filesRead: [],
        ...(compactionError ? { error: compactionError } : {}),
      });
      openCompaction = null;
      continue;
    }

    if (event.type === "session.step.started") {
      flush(null, null);
      const startedAt = data.started ?? at;
      const model = modelOf(data.model);
      if (model && !runModel) runModel = model;
      if (typeof data.agent === "string" && !runAgent) runAgent = data.agent;
      current = {
        index: turns.length,
        text: "",
        toolCalls: [],
        filesRead: [],
        tokens: null,
        cost: null,
        ...(data.assistantMessageID
          ? { messageId: data.assistantMessageID }
          : {}),
        ...(typeof data.agent === "string" ? { agent: data.agent } : {}),
        ...(model ? { model } : {}),
        ...(startedAt !== undefined ? { startedAt } : {}),
      };
      currentStartedAt = startedAt;
      currentMessage = data.assistantMessageID;
      continue;
    }

    if (
      event.type === "session.step.first-token" ||
      event.type === "session.step.streamed"
    ) {
      if (current && current.firstTokenAt === undefined && at !== undefined) {
        current.firstTokenAt = at;
      }
      continue;
    }

    if (event.type === "session.text.started") {
      openText.set(textKey(data), "");
      continue;
    }

    if (event.type === "session.text.delta") {
      const key = textKey(data);
      openText.set(key, (openText.get(key) ?? "") + textOf(data.delta));
      continue;
    }

    if (event.type === "session.text.ended") {
      const key = textKey(data);
      // An empty final text does not erase the deltas that preceded it.
      const text = textOf(data.text) || openText.get(key) || "";
      openText.delete(key);
      if (text) {
        blocks.push(text);
        lastText = text;
      }
      continue;
    }

    if (event.type === "session.reasoning.started") {
      openReasoning.set(textKey(data), "");
      continue;
    }

    if (event.type === "session.reasoning.delta") {
      const key = textKey(data);
      openReasoning.set(
        key,
        (openReasoning.get(key) ?? "") + textOf(data.delta),
      );
      continue;
    }

    if (event.type === "session.reasoning.ended") {
      const key = textKey(data);
      const text = textOf(data.text) || openReasoning.get(key) || "";
      openReasoning.delete(key);
      if (text) reasoningBlocks.push(text);
      continue;
    }

    if (event.type === "session.tool.input.started") {
      const id = data.id ?? "";
      const call: PendingCall = {
        id,
        name: data.name ?? "unknown",
        message: data.assistantMessageID,
        inputText: "",
        outputBytes: 0,
        status: "pending",
        ...(at !== undefined ? { startedAt: at } : {}),
      };
      calls.set(id, call);
      if (!currentMessage || !call.message || call.message === currentMessage) {
        stepCalls.push(call);
      }
      continue;
    }

    if (event.type === "session.tool.input.delta") {
      const call = calls.get(data.id ?? "");
      if (call) call.inputText += textOf(data.delta);
      continue;
    }

    if (event.type === "session.tool.input.ended") {
      const call = calls.get(data.id ?? "");
      if (call && typeof data.text === "string") call.inputText = data.text;
      continue;
    }

    if (event.type === "session.tool.called") {
      const call = calls.get(data.id ?? "");
      if (!call) continue;
      call.input = data.input;
      if (data.executed !== undefined) call.executed = data.executed;
      continue;
    }

    if (event.type === "session.tool.progress") {
      const call = calls.get(data.id ?? "");
      if (!call) continue;
      call.metadata = { ...(call.metadata ?? {}), ...data.metadata };
      continue;
    }

    if (event.type === "session.tool.success") {
      const call = calls.get(data.id ?? "");
      if (!call) continue;
      call.output = outputText(data.content);
      call.outputBytes = utf8Bytes(call.output);
      call.status = "completed";
      // A call id reused after a failure belongs to the successful call now.
      call.error = undefined;
      if (at !== undefined) call.endedAt = at;
      if (data.metadata) {
        call.metadata = { ...(call.metadata ?? {}), ...data.metadata };
      }
      if (data.executed !== undefined) call.executed = data.executed;
      continue;
    }

    if (event.type === "session.tool.failed") {
      const call = calls.get(data.id ?? "");
      if (!call) continue;
      call.output = data.error?.message ?? "the tool failed";
      call.outputBytes = utf8Bytes(call.output);
      call.status = "error";
      if (at !== undefined) call.endedAt = at;
      call.error = structuredError(data.error);
      if (data.metadata) {
        call.metadata = { ...(call.metadata ?? {}), ...data.metadata };
      }
      if (data.executed !== undefined) call.executed = data.executed;
      continue;
    }

    if (event.type === "session.step.ended") {
      const tokens = stepTokens(data.tokens);
      const cost = data.cost ?? null;
      if (cost !== null) totalCost += cost;
      if (current) {
        current.text = blocks.join("\n");
        if (at !== undefined) current.endedAt = at;
        if (data.finish) current.finish = data.finish;
        if (data.rawFinish) current.rawFinish = data.rawFinish;
        // The step's `files` list carries no per-file outcome, so it cannot
        // prove a read. Files read are credited from the tool calls that
        // completed, never from the step summary.
      } else {
        // An ending with no open step still spent tokens and money. Record
        // the request so cost and token totals cover the same calls.
        requests.push({
          index: requests.length,
          kind: "step",
          ...(data.assistantMessageID
            ? { messageId: data.assistantMessageID }
            : {}),
          ...(at !== undefined ? { endedAt: at } : {}),
          ...(data.finish ? { finish: data.finish } : {}),
          ...(data.rawFinish ? { rawFinish: data.rawFinish } : {}),
          tokens,
          cost,
          textBytes: 0,
          reasoningBytes: 0,
          toolCallCount: 0,
          filesRead: [],
        });
      }
      flush(tokens, cost);
      continue;
    }

    if (event.type === "session.step.failed") {
      const tokens = stepTokens(data.tokens);
      const cost = data.cost ?? null;
      if (cost !== null) totalCost += cost;
      const stepError = structuredError(data.error);
      if (stepError) errors.push(stepError);
      if (current) {
        drainOpen();
        current.text = blocks.join("\n");
        if (at !== undefined) current.endedAt = at;
        current.finish = data.finish ?? "error";
        if (data.rawFinish) current.rawFinish = data.rawFinish;
        if (stepError) current.error = stepError;
      } else {
        // A failure with no open step still spent tokens and money. Record
        // the request so the cost and token totals cover the same calls.
        requests.push({
          index: requests.length,
          kind: "step",
          ...(data.assistantMessageID
            ? { messageId: data.assistantMessageID }
            : {}),
          ...(at !== undefined ? { endedAt: at } : {}),
          finish: data.finish ?? "error",
          tokens,
          cost,
          textBytes: 0,
          reasoningBytes: 0,
          toolCallCount: 0,
          filesRead: [],
          ...(stepError ? { error: stepError } : {}),
        });
      }
      if (stepError && !error && !callerError) error = stepError.message;
      flush(tokens, cost);
      continue;
    }

    if (event.type === "session.execution.succeeded") {
      // A failure the run recovered from (a retry that then succeeded) is
      // history in the observation, not the run's verdict.
      error = undefined;
      continue;
    }

    if (event.type === "session.execution.failed") {
      // The first error is the one that explains the run. A later failure
      // after a stop says less than the stop did.
      const executionError = structuredError(data.error);
      if (executionError) errors.push(executionError);
      if (!error && !callerError)
        error = data.error?.message ?? "the run failed";
      continue;
    }

    if (event.type === "session.execution.interrupted") {
      const interrupted: StructuredErrorObservation = {
        type: "interrupted",
        message: "the run was interrupted before it finished",
      };
      errors.push(interrupted);
      if (!error && !callerError) error = interrupted.message;
      continue;
    }
  }

  // A compaction whose result never arrived is still a compaction the run
  // paid to start. Record it as started-and-unfinished rather than dropping it.
  if (openCompaction) {
    compactions.push({
      reason: openCompaction.reason,
      ...(openCompaction.startedAt !== undefined
        ? { startedAt: openCompaction.startedAt }
        : {}),
      tokens: null,
      cost: null,
      textBytes: utf8Bytes(openCompaction.text),
      error: { message: "the compaction never ended" },
    });
  }

  // A run that stops without a closing step still produced a turn.
  if (current) {
    if (current.text === "") current.text = blocks.join("\n");
    flush(null, null);
  }

  // The first tool call that names a directory proves which repository the
  // run measured. An agent that later wanders elsewhere is making a choice,
  // and the choice is part of what is being measured.
  const firstWorkdir =
    turns
      .flatMap((turn) => turn.toolCalls)
      .find((call) => call.workdir !== null)?.workdir ?? null;
  const rootVerified =
    firstWorkdir === null
      ? true
      : path.resolve(firstWorkdir) === path.resolve(options.root);

  const tokens = tokenBreakdownFromTurns(turns);
  const allCalls = turns.flatMap((turn) => turn.toolCalls);
  const observation: TrajectoryObservation = {
    ...(sessionId ? { sessionId } : {}),
    ...(runAgent ? { agent: runAgent } : {}),
    ...(runModel ? { model: runModel } : {}),
    ...(runStartedAt !== undefined ? { startedAt: runStartedAt } : {}),
    ...(runEndedAt !== undefined ? { endedAt: runEndedAt } : {}),
    requests,
    compactions,
    retries,
    tokens,
    cost: totalCost,
    toolCalls: allCalls.length,
    toolErrors: allCalls.filter((call) => call.status === "error").length,
    textBytes: textBytesTotal,
    reasoningBytes: reasoningBytesTotal,
    totalPayloadBytes: totalPayload,
    eventCount: events.length,
    eventsByType,
    unknownEventTypes: Object.keys(eventsByType)
      .filter((type) => !KNOWN_EVENT_TYPES.has(type))
      .sort(),
    usageSnapshots,
    ...(lastUsage ? { lastUsageSnapshot: lastUsage } : {}),
    errors,
    ...(options.droppedForeignEvents !== undefined
      ? { droppedForeignEvents: options.droppedForeignEvents }
      : {}),
  };

  return {
    taskId: options.taskId,
    turns,
    finalAnswer: lastText,
    durationMs: options.durationMs ?? 0,
    tokens: tokens.total,
    cost: totalCost,
    rootVerified,
    firstWorkdir,
    ...(sessionId ? { sessionId } : {}),
    ...(runAgent ? { agent: runAgent } : {}),
    ...(runModel ? { model: runModel } : {}),
    observation,
    ...((callerError ?? error)
      ? { error: (callerError ?? error) as string }
      : {}),
  };
}

/**
 * The key a text block is stored under.
 *
 * A step can carry more than one text block, and the same ordinal is used
 * again in the next step, so the message and the ordinal together name a
 * block.
 */
function textKey(data: NonNullable<StreamEvent["data"]>): string {
  return `${data.assistantMessageID ?? ""}:${data.ordinal ?? 0}`;
}

/**
 * The directory a tool ran in.
 *
 * The shell tool reports the working directory it was given. When the agent
 * did not name one, the tool ran in the directory of the session, which is
 * the directory under test. The other tools do not report a directory and
 * do not get one.
 */
function workdirOf(call: PendingCall, root: string): string | null {
  if (call.name !== "shell") return null;
  const record = call.input as { workdir?: string } | undefined;
  return record?.workdir ?? root;
}

/**
 * What the shell tool printed.
 *
 * The tool name and the tool output arrive in different events, so they are
 * matched on the call they share. The first shell call is the one that
 * answered the question.
 */
export function shellOutput(events: StreamEvent[]): string | null {
  const names = new Map<string, string>();
  const outputs = new Map<string, string>();
  for (const event of events) {
    const id = event.data?.id;
    if (!id) continue;
    if (event.type === "session.tool.input.started") {
      names.set(id, event.data?.name ?? "");
    }
    if (event.type === "session.tool.success") {
      outputs.set(id, outputText(event.data?.content));
    }
  }
  for (const [id, name] of names) {
    if (name === "shell") return outputs.get(id) ?? null;
  }
  return null;
}

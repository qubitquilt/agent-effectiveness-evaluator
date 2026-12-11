import path from "node:path";
import type {
  StepTokens,
  Trajectory,
  TrajectoryTurn,
  ToolCall,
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
}

/** A tool call, while the run is still going. */
interface PendingCall {
  id: string;
  name: string;
  message?: string;
  input?: unknown;
  output?: string;
  status: string;
}

/** The text a tool returned, whatever shape the server wrote it in. */
function outputText(
  content: Array<{ type?: string; text?: string }> | undefined,
): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((item) => (typeof item?.text === "string" ? item.text : ""))
    .join("");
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
): string[] {
  if (status !== "completed") return [];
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

/**
 * Turn the event stream into a trajectory.
 *
 * The parser is pure so it can be tested against a recorded stream without
 * running an agent.
 *
 * A step is one assistant turn: it opens with a step that started, carries
 * the text and the tool calls of that turn, and closes with the step that
 * ended, which carries the cost and the token counts.
 */
export function parseTrajectory(
  events: StreamEvent[],
  options: ParseOptions,
): Trajectory {
  const turns: TrajectoryTurn[] = [];
  const calls = new Map<string, PendingCall>();
  const openText = new Map<string, string>();
  let current: TrajectoryTurn | null = null;
  let currentMessage: string | undefined;
  let blocks: string[] = [];
  let stepCalls: PendingCall[] = [];
  let lastText = "";
  let error: string | undefined = options.error;
  let totalCost = 0;

  const flush = (tokens: StepTokens | null, cost: number | null): void => {
    if (!current) return;
    for (const call of stepCalls) {
      const tool: ToolCall = {
        tool: call.name,
        input: call.input,
        output: call.output ?? "",
        status: call.status,
        workdir: workdirOf(call, options.root),
      };
      current.toolCalls.push(tool);
      for (const file of filesFromCall(
        call.name,
        call.input,
        call.output ?? "",
        call.status,
        options.root,
      )) {
        if (!current.filesRead.includes(file)) current.filesRead.push(file);
      }
    }
    current.tokens = tokens;
    current.cost = cost;
    turns.push(current);
    current = null;
    stepCalls = [];
    blocks = [];
    openText.clear();
  };

  for (const event of events) {
    const data = event.data;
    if (!data) continue;

    if (event.type === "session.step.started") {
      flush(null, null);
      current = {
        index: turns.length,
        text: "",
        toolCalls: [],
        filesRead: [],
        tokens: null,
        cost: null,
      };
      currentMessage = data.assistantMessageID;
      continue;
    }

    if (event.type === "session.text.started") {
      openText.set(textKey(data), "");
      continue;
    }

    if (event.type === "session.text.delta") {
      const key = textKey(data);
      openText.set(key, (openText.get(key) ?? "") + (data.delta ?? ""));
      continue;
    }

    if (event.type === "session.text.ended") {
      const key = textKey(data);
      const text = data.text ?? openText.get(key) ?? "";
      openText.delete(key);
      if (text) {
        blocks.push(text);
        lastText = text;
      }
      continue;
    }

    if (event.type === "session.tool.input.started") {
      const id = data.id ?? "";
      const call: PendingCall = {
        id,
        name: data.name ?? "unknown",
        message: data.assistantMessageID,
        status: "pending",
      };
      calls.set(id, call);
      if (!currentMessage || !call.message || call.message === currentMessage) {
        stepCalls.push(call);
      }
      continue;
    }

    if (event.type === "session.tool.called") {
      const call = calls.get(data.id ?? "");
      if (!call) continue;
      call.input = data.input;
      continue;
    }

    if (event.type === "session.tool.success") {
      const call = calls.get(data.id ?? "");
      if (!call) continue;
      call.output = outputText(data.content);
      call.status = "completed";
      continue;
    }

    if (event.type === "session.tool.failed") {
      const call = calls.get(data.id ?? "");
      if (!call) continue;
      call.output = data.error?.message ?? "the tool failed";
      call.status = "error";
      continue;
    }

    if (event.type === "session.step.ended") {
      const tokens: StepTokens | null = data.tokens
        ? {
            input: data.tokens.input ?? 0,
            output: data.tokens.output ?? 0,
            reasoning: data.tokens.reasoning ?? 0,
            cacheRead: data.tokens.cache?.read ?? 0,
            cacheWrite: data.tokens.cache?.write ?? 0,
          }
        : null;
      const cost = data.cost ?? null;
      if (cost !== null) totalCost += cost;
      if (current) current.text = blocks.join("\n");
      flush(tokens, cost);
      continue;
    }

    if (event.type === "session.execution.failed") {
      // The first error is the one that explains the run. A later failure
      // after a stop says less than the stop did.
      if (!error) error = data.error?.message ?? "the run failed";
      continue;
    }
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

  return {
    taskId: options.taskId,
    turns,
    finalAnswer: lastText,
    durationMs: options.durationMs ?? 0,
    cost: totalCost,
    rootVerified,
    firstWorkdir,
    ...(error ? { error } : {}),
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

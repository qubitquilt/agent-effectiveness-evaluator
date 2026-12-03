import path from "node:path";
import type {
  StepTokens,
  Trajectory,
  TrajectoryTurn,
  ToolCall,
} from "@aee/core";

/**
 * The OpenCode event stream, reduced to the fields AEE reads.
 *
 * The stream is one JSON object per line. A step is one assistant message: it
 * opens with a step_start, carries any text and any tool calls, and closes
 * with a step_finish that carries the cost and the token counts.
 */
interface StreamEvent {
  type: string;
  sessionID?: string;
  timestamp?: number;
  error?: { type?: string; message?: string };
  part?: {
    type?: string;
    text?: string;
    tool?: string;
    state?: {
      status?: string;
      input?: unknown;
      output?: unknown;
    };
    reason?: string;
    cost?: number;
    tokens?: {
      input?: number;
      output?: number;
      reasoning?: number;
      cache?: { read?: number; write?: number };
    };
  };
}

export interface ParseOptions {
  taskId: string;
  /** The repository root. Paths in the stream are absolute. */
  root: string;
  /** Wall clock in milliseconds, used when the stream carries no timing. */
  durationMs?: number;
}

/** The text a tool returned, whatever shape the driver wrote it in. */
function outputText(output: unknown): string {
  if (typeof output === "string") return output;
  if (output === undefined || output === null) return "";
  try {
    return JSON.stringify(output);
  } catch {
    return String(output);
  }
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
 * Turn the raw event stream into a trajectory.
 *
 * The parser is pure so it can be tested against a recorded stream without
 * spawning anything.
 */
export function parseTrajectory(
  lines: string[],
  options: ParseOptions,
): Trajectory {
  const turns: TrajectoryTurn[] = [];
  let current: TrajectoryTurn | null = null;
  let lastText = "";
  let error: string | undefined;
  let totalCost = 0;

  const flush = (tokens: StepTokens | null, cost: number | null) => {
    if (!current) return;
    current.tokens = tokens;
    current.cost = cost;
    turns.push(current);
    current = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let event: StreamEvent;
    try {
      event = JSON.parse(trimmed) as StreamEvent;
    } catch {
      continue;
    }

    if (event.type === "error") {
      error = event.error?.message ?? "the driver reported an error";
      continue;
    }

    const part = event.part;
    if (!part) continue;

    if (part.type === "step-start") {
      flush(null, null);
      current = {
        index: turns.length,
        text: "",
        toolCalls: [],
        filesRead: [],
        tokens: null,
        cost: null,
      };
      continue;
    }

    if (part.type === "text" && typeof part.text === "string") {
      const text = part.text;
      lastText = text;
      if (current) current.text += (current.text ? "\n" : "") + text;
      continue;
    }

    if (part.type === "tool") {
      const tool = part.tool ?? "unknown";
      const output = outputText(part.state?.output);
      const input = part.state?.input as { workdir?: string } | undefined;
      const call: ToolCall = {
        tool,
        input: part.state?.input,
        output,
        status: part.state?.status ?? "completed",
        workdir: input?.workdir ?? null,
      };
      if (!current) {
        current = {
          index: turns.length,
          text: "",
          toolCalls: [],
          filesRead: [],
          tokens: null,
          cost: null,
        };
      }
      current.toolCalls.push(call);
      for (const file of filesFromCall(
        tool,
        call.input,
        output,
        call.status,
        options.root,
      )) {
        if (!current.filesRead.includes(file)) current.filesRead.push(file);
      }
      continue;
    }

    if (part.type === "step-finish") {
      const tokens: StepTokens | null = part.tokens
        ? {
            input: part.tokens.input ?? 0,
            output: part.tokens.output ?? 0,
            reasoning: part.tokens.reasoning ?? 0,
            cacheRead: part.tokens.cache?.read ?? 0,
            cacheWrite: part.tokens.cache?.write ?? 0,
          }
        : null;
      const cost = part.cost ?? null;
      if (cost !== null) totalCost += cost;
      flush(tokens, cost);
    }
  }

  // A run that stops without a closing step still produced a turn.
  if (current) flush(null, null);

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

/**
 * Observability vocabulary for a probe run.
 *
 * A trajectory answers what the agent understood. An observation answers what
 * the run cost to produce that understanding: every model request, its
 * tokens by kind, its wall clock, the payloads that moved, the retries and
 * compactions in between. The two are kept apart on purpose. Scoring reads
 * the trajectory; billing, debugging and payload monitoring read the
 * observation, and neither has to pay for the other.
 *
 * Everything here is a plain value. There is no Node API in this module, so
 * the browser rule for `core` still holds.
 */

import type {
  StepTokens,
  ToolCall,
  Trajectory,
  TrajectoryTurn,
} from "./driver.js";

/** Tokens split by kind, summed over a whole run. */
export interface TokenBreakdown {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
  /**
   * Input plus output plus reasoning. Cache reads and writes are reported
   * separately and never folded into this number, so `total` here is the
   * same number `totalTokens` has always returned for a trajectory.
   */
  total: number;
}

export function emptyTokenBreakdown(): TokenBreakdown {
  return {
    input: 0,
    output: 0,
    reasoning: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
  };
}

/** Add one step's tokens into a breakdown. Null steps add nothing. */
export function addStepTokens(
  into: TokenBreakdown,
  tokens: StepTokens | null,
): TokenBreakdown {
  if (!tokens) return into;
  into.input += tokens.input;
  into.output += tokens.output;
  into.reasoning += tokens.reasoning;
  into.cacheRead += tokens.cacheRead;
  into.cacheWrite += tokens.cacheWrite;
  into.total += tokens.input + tokens.output + tokens.reasoning;
  return into;
}

/** The token breakdown of a set of turns. */
export function tokenBreakdownFromTurns(
  turns: readonly TrajectoryTurn[],
): TokenBreakdown {
  const breakdown = emptyTokenBreakdown();
  for (const turn of turns) addStepTokens(breakdown, turn.tokens);
  return breakdown;
}

/** A model, as a run reported it. */
export interface ModelObservation {
  providerID: string;
  id: string;
  variant?: string;
}

/** An error the way the server structured it, reduced to what monitoring needs. */
export interface StructuredErrorObservation {
  type?: string;
  message: string;
  status?: number;
  retryAfterMs?: number;
}

/**
 * One model request: one step of an agent turn, or one compaction.
 *
 * The request is the unit the provider bills, so it is the unit token and
 * payload monitoring reads. `startedAt` and `endedAt` are epoch milliseconds
 * from the server event envelope; `durationMs` is their difference when both
 * are known and null when the stream did not carry the times.
 */
export interface RequestObservation {
  index: number;
  /**
   * `step` is an agent turn. `compaction` is the harness summarising its own
   * context. `background` is a billed call the loop did not make (a title, a
   * generated name), reported by the server as session usage.
   */
  kind: "step" | "compaction" | "background";
  /** For a background request, what the server said the call was for. */
  source?: string;
  messageId?: string;
  agent?: string;
  model?: ModelObservation;
  startedAt?: number;
  firstTokenAt?: number;
  endedAt?: number;
  durationMs?: number;
  timeToFirstTokenMs?: number;
  finish?: string;
  rawFinish?: string;
  tokens: StepTokens | null;
  cost: number | null;
  /** UTF-8 bytes of the text the assistant produced in this request. */
  textBytes: number;
  /** UTF-8 bytes of the reasoning the assistant produced, when it reported any. */
  reasoningBytes: number;
  toolCallCount: number;
  filesRead: string[];
  error?: StructuredErrorObservation;
}

/** One scheduled retry of a failed request. */
export interface RetryObservation {
  attempt: number;
  /** Epoch milliseconds the server named for the retry, when it named one. */
  at?: number;
  error?: StructuredErrorObservation;
}

/** One context compaction: a model call made by the harness, not the agent. */
export interface CompactionObservation {
  reason: "auto" | "manual";
  startedAt?: number;
  endedAt?: number;
  durationMs?: number;
  tokens: StepTokens | null;
  cost: number | null;
  /** UTF-8 bytes of the summary text compaction produced. */
  textBytes: number;
  error?: StructuredErrorObservation;
}

/**
 * What a whole run cost, in requests and bytes as well as tokens.
 *
 * `totalPayloadBytes` is the size of every captured event serialised as
 * JSON. It is the payload-monitoring number: what actually moved between
 * the server and the driver, including the events the trajectory discards.
 */
export interface TrajectoryObservation {
  sessionId?: string;
  agent?: string;
  model?: ModelObservation;
  startedAt?: number;
  endedAt?: number;
  requests: RequestObservation[];
  compactions: CompactionObservation[];
  retries: RetryObservation[];
  tokens: TokenBreakdown;
  cost: number;
  toolCalls: number;
  toolErrors: number;
  textBytes: number;
  reasoningBytes: number;
  totalPayloadBytes: number;
  /** Every captured event, by type. Unknown types are counted here too. */
  eventCount: number;
  eventsByType: Record<string, number>;
  /** Event types the parser does not interpret. Counted, never dropped silently. */
  unknownEventTypes: string[];
  /** How many `session.usage.updated` snapshots the server published. */
  usageSnapshots: number;
  /** The last usage snapshot, when the server published one. */
  lastUsageSnapshot?: { cost: number; tokens: TokenBreakdown };
  errors: StructuredErrorObservation[];
  /** Events delivered for other sessions and dropped before parsing. */
  droppedForeignEvents?: number;
  /** Where the raw recording was written, when recording was on. */
  recording?: {
    directory: string;
    eventsFile: string;
    manifestFile: string;
    redacted: boolean;
    redactedFields: number;
    truncatedFields: number;
    /** Set when the recording failed. The measurement still stands. */
    error?: string;
  };
}

/** Where in a driver run an observation came from. */
export interface ObservationContext {
  /** The directory check the driver runs before a probe is a probe too, and it costs tokens. */
  phase: "probe" | "directory-probe";
  taskId: string;
  cwd: string;
}

/**
 * A sink for everything a run emits, beyond the trajectory.
 *
 * A sink is a monitoring hook: the driver calls it and carries on whatever
 * it does. A sink that throws never costs the measurement; the driver
 * swallows the failure and reports it through `onError` when it can.
 */
export interface ObservationSink {
  onEvent?(event: unknown, context: ObservationContext): void;
  onRequest?(request: RequestObservation, context: ObservationContext): void;
  onToolCall?(call: ToolCall, context: ObservationContext): void;
  onRunComplete?(
    trajectory: Trajectory,
    observation: TrajectoryObservation,
    context: ObservationContext,
  ): void;
  onError?(error: unknown, context: ObservationContext): void;
}

/** The median time to first token over a set of requests, or null when none reported one. */
export function medianTimeToFirstTokenMs(
  requests: readonly RequestObservation[],
): number | null {
  const values = requests
    .map((request) => request.timeToFirstTokenMs)
    .filter((value): value is number => value !== undefined);
  return median(values);
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 0
      ? ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
      : (sorted[middle] as number);
  return Number(value.toFixed(2));
}

const encoder = new TextEncoder();

/** The size of a string in UTF-8 bytes. */
export function utf8Bytes(text: string): number {
  return encoder.encode(text).length;
}

/**
 * The size of a value as it would travel: its JSON serialisation in bytes.
 *
 * A value JSON cannot serialise (a cycle, a bigint) counts as zero rather
 * than throwing, because payload accounting must never cost the run it is
 * accounting for.
 */
export function payloadBytes(value: unknown): number {
  if (value === undefined) return 0;
  try {
    const text = JSON.stringify(value);
    return text === undefined ? 0 : utf8Bytes(text);
  } catch {
    return 0;
  }
}

/**
 * Whether a payload key names a secret.
 *
 * This is the redaction predicate the recording layer uses. Keys are split
 * into words on separators and case boundaries, so `GITHUB_TOKEN`,
 * `authToken`, `dbPassword` and `sessionCookie` all name themselves. A word
 * that names a credential makes the key secret, except where the word is
 * plainly counting rather than authenticating: `tokenCount`, `inputTokens`
 * and friends stay readable, because recordings are full of token metrics
 * and redacting them would hide the numbers the recording exists to keep.
 */
const SECRET_WORDS = new Set([
  "token",
  "auth",
  "authorization",
  "secret",
  "password",
  "passwd",
  "credential",
  "credentials",
  "cookie",
  "bearer",
]);

/**
 * Joined key forms whose words alone (`api`, `key`) would not trip the word
 * list. Matched as substrings of the joined key, so a prefix, suffix or
 * plural (`x-api-key`, `apiKeyV2`, `accessTokens`) does not defeat them.
 */
const SECRET_SUBSTRINGS = [
  "apikey",
  "accesstoken",
  "refreshtoken",
  "authtoken",
  "apitoken",
  "secretkey",
  "privatekey",
  "clientsecret",
  "bearertoken",
  "password",
  "passwd",
];

const COUNTING_WORDS = new Set(["count", "counts", "total", "usage", "sum"]);

function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^a-zA-Z0-9]+/)
    .filter((word) => word.length > 0)
    .map((word) => word.toLowerCase());
}

export function isSecretKey(key: string): boolean {
  const words = keyWords(key);
  if (words.length === 0) return false;
  if (SECRET_SUBSTRINGS.some((part) => words.join("").includes(part))) {
    return true;
  }
  return words.some((word, index) => {
    const isTokenWord = word === "token" || word === "tokens";
    if (!SECRET_WORDS.has(word) && !isTokenWord) return false;
    // `tokenCount`, `inputTokens`: the token word is counting, not carrying.
    if (isTokenWord) {
      const next = words[index + 1];
      const prev = words[index - 1];
      if (next !== undefined && COUNTING_WORDS.has(next)) return false;
      if (
        prev === "input" ||
        prev === "output" ||
        prev === "total" ||
        prev === "cache"
      ) {
        return false;
      }
    }
    return true;
  });
}

/**
 * The observation a trajectory implies, for a driver that reports none.
 *
 * Tokens and tool counts are derived from the turns, so a suite still gets
 * a breakdown from an adapter that only honours the trajectory contract.
 * Requests, retries and payload bytes stay empty: a driver that did not
 * report them is not guessed at.
 */
export function observationFromTrajectory(
  trajectory: Trajectory,
): TrajectoryObservation {
  const tokens = tokenBreakdownFromTurns(trajectory.turns);
  let toolCalls = 0;
  let toolErrors = 0;
  let textBytes = 0;
  let reasoningBytes = 0;
  for (const turn of trajectory.turns) {
    textBytes += utf8Bytes(turn.text);
    if (turn.reasoningText) reasoningBytes += utf8Bytes(turn.reasoningText);
    toolCalls += turn.toolCalls.length;
    toolErrors += turn.toolCalls.filter(
      (call) => call.status === "error",
    ).length;
  }
  return {
    ...(trajectory.sessionId ? { sessionId: trajectory.sessionId } : {}),
    ...(trajectory.agent ? { agent: trajectory.agent } : {}),
    ...(trajectory.model ? { model: trajectory.model } : {}),
    requests: trajectory.turns.map((turn, index) => ({
      index,
      kind: "step" as const,
      ...(turn.messageId ? { messageId: turn.messageId } : {}),
      ...(turn.agent ? { agent: turn.agent } : {}),
      ...(turn.model ? { model: turn.model } : {}),
      ...(turn.startedAt !== undefined ? { startedAt: turn.startedAt } : {}),
      ...(turn.firstTokenAt !== undefined
        ? { firstTokenAt: turn.firstTokenAt }
        : {}),
      ...(turn.endedAt !== undefined ? { endedAt: turn.endedAt } : {}),
      ...(turn.durationMs !== undefined ? { durationMs: turn.durationMs } : {}),
      ...(turn.timeToFirstTokenMs !== undefined
        ? { timeToFirstTokenMs: turn.timeToFirstTokenMs }
        : {}),
      ...(turn.finish ? { finish: turn.finish } : {}),
      ...(turn.rawFinish ? { rawFinish: turn.rawFinish } : {}),
      tokens: turn.tokens,
      cost: turn.cost,
      textBytes: utf8Bytes(turn.text),
      reasoningBytes: turn.reasoningText ? utf8Bytes(turn.reasoningText) : 0,
      toolCallCount: turn.toolCalls.length,
      filesRead: [...turn.filesRead],
      ...(turn.error ? { error: turn.error } : {}),
    })),
    compactions: [],
    retries: [],
    tokens,
    cost: trajectory.turns.reduce((sum, turn) => sum + (turn.cost ?? 0), 0),
    toolCalls,
    toolErrors,
    textBytes,
    reasoningBytes,
    totalPayloadBytes: 0,
    eventCount: 0,
    eventsByType: {},
    unknownEventTypes: [],
    usageSnapshots: 0,
    errors: trajectory.turns
      .map((turn) => turn.error)
      .filter(
        (error): error is StructuredErrorObservation => error !== undefined,
      ),
  };
}

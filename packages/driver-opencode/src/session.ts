import type { ProbeTask } from "@aee/core";
import type { OpenCodeHost } from "./host.js";

/**
 * One event from the OpenCode server.
 *
 * The server reports a run as a stream of events. The shape is reduced to
 * the fields the trajectory reads, so the parser stays pure and can be tested
 * against a recorded stream.
 */
export interface StreamEvent {
  type: string;
  /** The event's own id, when the server publishes one. */
  id?: string;
  /** Epoch milliseconds when the server created the event. */
  created?: number;
  /** The durable log position, when the server assigns one. */
  durable?: { aggregateID?: string; seq?: number; version?: number };
  metadata?: Record<string, unknown>;
  /**
   * Epoch milliseconds when this process received the event, stamped by
   * the pump. The server envelope is the clock of record; this is the
   * fallback for a stream that carries no envelope times, and the proof a
   * recorded stream was received in the order it is stored.
   */
  receivedAt?: number;
  data?: {
    sessionID?: string;
    assistantMessageID?: string;
    id?: string;
    name?: string;
    agent?: string;
    model?: { providerID?: string; id?: string; variant?: string };
    input?: unknown;
    content?: Array<{ type?: string; text?: string }>;
    error?: {
      type?: string;
      message?: string;
      status?: number;
      retryAfterMs?: number;
      response?: { body?: string };
    };
    ordinal?: number;
    text?: string;
    delta?: string;
    finish?: string;
    rawFinish?: string;
    cost?: number;
    metadata?: Record<string, unknown>;
    executed?: boolean;
    started?: number;
    at?: number;
    attempt?: number;
    reason?: string;
    files?: string[];
    status?: unknown;
    tokens?: {
      input?: number;
      output?: number;
      reasoning?: number;
      cache?: { read?: number; write?: number };
    };
    [key: string]: unknown;
  };
}

/** A model, in the form the OpenCode server takes. */
export interface ModelReference {
  providerID: string;
  id: string;
  variant?: string;
}

/**
 * Parse a model string.
 *
 * OpenCode names a model `provider/model`, and the model itself may name a
 * vendor, as in `openrouter/~deepseek/deepseek-flash-latest`. The provider
 * is therefore everything before the first slash, and the rest is the model.
 * A variant is written after a hash.
 */
export function parseModel(model: string): ModelReference {
  const trimmed = model.trim();
  const slash = trimmed.indexOf("/");
  if (slash <= 0 || slash === trimmed.length - 1) {
    throw new Error(
      `the model "${model}" is not in the provider/model form OpenCode expects`,
    );
  }
  const providerID = trimmed.slice(0, slash);
  const rest = trimmed.slice(slash + 1);
  const hash = rest.indexOf("#");
  if (hash < 0) return { providerID, id: rest };
  const variant = rest.slice(hash + 1);
  return variant
    ? { providerID, id: rest.slice(0, hash), variant }
    : { providerID, id: rest.slice(0, hash) };
}

export interface ProbeRunOptions {
  /** The directory the run happens in. */
  cwd: string;
  /** The model the run uses. */
  model: ModelReference;
  /** The instruction given to the agent. */
  prompt: string;
  /** The title the session carries. */
  title: string;
  /** The agent the run uses. */
  agent?: string;
  /** Wall clock for the run. */
  timeoutMs?: number;
  /** Approve the permissions the run needs without asking. */
  autoApprove: boolean;
  /** Stop the run when it aborts. */
  signal?: AbortSignal;
  /**
   * Called with every event the subscription delivers, in arrival order,
   * including events for other sessions. Monitoring hooks here; the run
   * keeps only its own session's events in the result.
   */
  onEvent?: (event: StreamEvent) => void;
}

/** What one run produced. */
export interface ProbeRun {
  /** The events, in the order the server reported them. */
  events: StreamEvent[];
  /** The session the run happened in. */
  sessionId: string;
  /** Epoch milliseconds when the session was created. */
  startedAt: number;
  /** Epoch milliseconds when the run ended, one way or another. */
  endedAt: number;
  /** Events the subscription delivered for other sessions and the run dropped. */
  droppedForeignEvents: number;
  /** Set when the run did not finish cleanly. */
  error?: string;
}

/** The events that end a run. */
const END_EVENTS = new Set([
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
]);

/** An iterator that can be closed while a read is pending. */
interface ClosableIterator {
  return?: () => Promise<unknown>;
}

/**
 * Run one probe against the agent.
 *
 * The run is a session: it is created in the directory under test, prompted
 * once, and removed when it ends. The session never reaches the user's
 * session list, because the measurement runs against its own database.
 *
 * The event stream is live only and never replays, so the subscription is
 * open and has delivered its first event before the prompt is sent. A run
 * that missed its own beginning would measure less than it did.
 */
export async function runProbe(
  host: OpenCodeHost,
  options: ProbeRunOptions,
): Promise<ProbeRun> {
  const session = await host.sessions.create({
    location: { directory: options.cwd },
    title: options.title,
    model: options.model,
    ...(options.agent ? { agent: options.agent } : {}),
    permissions: [
      { action: "read", resource: "*", effect: "allow" },
      { action: "glob", resource: "*", effect: "allow" },
      { action: "grep", resource: "*", effect: "allow" },
      { action: "shell", resource: "*", effect: "allow" },
    ],
  });

  const startedAt = Date.now();
  const events: StreamEvent[] = [];
  let droppedForeignEvents = 0;
  let failure: string | undefined;
  let stopped = false;

  const iterator = host.events.subscribe()[Symbol.asyncIterator]();
  let resolveEnded: (() => void) | undefined;
  const finished = new Promise<void>((resolve) => {
    resolveEnded = resolve;
  });
  let resolveOpened: (() => void) | undefined;
  const opened = new Promise<void>((resolve) => {
    resolveOpened = resolve;
  });
  let resolveStopped: (() => void) | undefined;
  const stopSignal = new Promise<void>((resolve) => {
    resolveStopped = resolve;
  });

  // Once the run's caller has stopped waiting, the pump stops delivering:
  // an event that arrives after the run returned must not reach observers
  // or the recorded stream of a finished run.
  let accepting = true;

  const pump = (async (): Promise<void> => {
    let first = true;
    while (true) {
      const next = await iterator.next();
      if (next.done || !accepting) break;
      const event = next.value as StreamEvent;
      // Stamp arrival before anything else reads the event, so the recorded
      // stream carries the order and the cadence it was received with.
      event.receivedAt = Date.now();
      if (first) {
        first = false;
        resolveOpened?.();
      }
      try {
        options.onEvent?.(event);
      } catch {
        // A monitoring hook that throws must not cost the run it monitors.
      }
      if (event.data?.sessionID && event.data.sessionID !== session.id) {
        droppedForeignEvents++;
        continue;
      }
      events.push(event);
      if (event.type === "permission.asked") {
        void answerPermission(host, session.id, event, options.autoApprove);
      }
      if (END_EVENTS.has(event.type)) {
        if (event.type === "session.execution.failed" && !failure) {
          failure = event.data?.error?.message ?? "the run failed";
        }
        if (event.type === "session.execution.interrupted" && !failure) {
          failure = "the run was interrupted before it finished";
        }
        resolveEnded?.();
        break;
      }
    }
    resolveOpened?.();
    resolveEnded?.();
  })();

  /**
   * Stop the run.
   *
   * The first stop is the one that explains the run. A later failure says
   * less than the stop did.
   */
  const stop = (reason: string): void => {
    if (stopped) return;
    stopped = true;
    failure = reason;
    resolveStopped?.();
    void host.sessions
      .interrupt({ sessionID: session.id })
      .catch(() => undefined);
  };

  const timer = options.timeoutMs
    ? setTimeout(
        () => stop(`the run was stopped after ${options.timeoutMs} ms`),
        options.timeoutMs,
      )
    : undefined;
  const onAbort = (): void => stop("the run was stopped before it finished");
  if (options.signal?.aborted) onAbort();
  else options.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    // The wait for the first event is inside the clock. A server that never
    // answers would otherwise hang the run forever.
    await Promise.race([opened, stopSignal]);
    if (!stopped) {
      await host.sessions.prompt({
        sessionID: session.id,
        text: options.prompt,
      });
      await Promise.race([finished, stopSignal]);
    }
  } catch (caught) {
    // Carry the filtered stream out on the error, so a caller recording a
    // thrown run records this session's events — the same set a successful
    // return would have carried — not the raw subscription feed.
    if (caught !== null && typeof caught === "object") {
      Object.assign(caught, {
        events,
        sessionId: session.id,
        droppedForeignEvents,
      });
    }
    throw caught;
  } finally {
    accepting = false;
    if (timer) clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
    const closable = iterator as unknown as ClosableIterator;
    void closable.return?.().catch(() => undefined);
    void pump.catch(() => undefined);
    await host.sessions
      .remove({ sessionID: session.id })
      .catch(() => undefined);
  }

  const endedAt = Date.now();
  const run: ProbeRun = {
    events,
    sessionId: session.id,
    startedAt,
    endedAt,
    droppedForeignEvents,
  };
  return failure ? { ...run, error: failure } : run;
}

/**
 * Answer a permission request.
 *
 * There is no person on the other end of a permission request in a
 * measurement, and a run that waits for one measures nothing. The request is
 * answered once, so the tool runs and nothing is saved. A run that does not
 * approve permissions has the request rejected, and the refusal is part of
 * what the agent had to work with.
 */
async function answerPermission(
  host: OpenCodeHost,
  sessionID: string,
  event: StreamEvent,
  autoApprove: boolean,
): Promise<void> {
  const requestID = event.data?.id;
  if (!requestID) return;
  try {
    await host.permission.reply({
      sessionID,
      requestID,
      decision: autoApprove ? "once" : "reject",
    });
  } catch {
    // A request that cannot be answered is a refusal, not a crash.
  }
}

/**
 * The prompt that asks the agent where it is.
 *
 * A measurement that ran in the wrong directory is worse than no measurement,
 * because it looks like a finding. The driver asks the agent to print its own
 * working directory and refuses to record a run whose answer is not the
 * directory under test.
 */
export const DIRECTORY_PROBE =
  "Run pwd in the shell and print exactly what it printed. Do not run any other command.";

/** The probe the driver runs to find out where the agent actually is. */
export const directoryProbeTask: ProbeTask = {
  id: "directory-probe",
  surface: ".",
  prompt: DIRECTORY_PROBE,
  gold: [],
  forbiddenEntities: [],
  requiredReads: [],
  maxTurns: 4,
};

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  AgentDriver,
  DriverOptions,
  ObservationContext,
  ObservationSink,
  ProbeTask,
  Trajectory,
  TrajectoryObservation,
} from "@aee/core";
import { createMeasurementHost, type MeasurementHost } from "./host.js";
import { safeFileName, writeRecording } from "./observe.js";
import { parseTrajectory, shellOutput } from "./parse.js";
import {
  directoryProbeTask,
  parseModel,
  runProbe,
  type ModelReference,
  type StreamEvent,
} from "./session.js";

export interface OpenCodeDriverOptions {
  /** The model, in the provider/model form OpenCode expects. */
  model: string;
  /** Wall clock for one run. */
  timeoutMs?: number;
  /**
   * Where to write the raw event stream, one file per task. Recordings are
   * redacted and size-capped by default; see `docs/observability.md`.
   */
  recordDir?: string;
  /** Record raw payloads verbatim: no redaction, no truncation. A deliberate, explicit choice. */
  recordRaw?: boolean;
  /** Strings longer than this many bytes are truncated in recordings. */
  maxRecordFieldBytes?: number;
  /**
   * Approve the permissions the run needs without asking. A probe reads and
   * lists; it does not write.
   */
  autoApprove?: boolean;
  /** The agent the run uses. */
  agent?: string;
  /** Where the measurement writes its own database. */
  workDir?: string;
  /** Every event, request and tool call, as it happens. */
  observer?: ObservationSink;
}

/**
 * Drives OpenCode and turns its event stream into a trajectory.
 *
 * OpenCode is the agent. AEE does not reimplement an agent loop, and does
 * not ask the model to describe what it did. It reads the same stream the
 * server publishes, so the measurement is of the agent that actually ran.
 *
 * The server runs inside this process, against a database that belongs to
 * the measurement. A probe is one session, and the session is removed when
 * the probe ends. Nothing a run does reaches the user's own sessions.
 *
 * Observability: a run is not finished when its trajectory is parsed. The
 * observer, when one is set, hears every event as it arrives, every model
 * request and tool call as it closes, and the completed run with its full
 * observation. The directory check that precedes the first probe in a
 * directory is a run too, and it is reported as one.
 */
export class OpenCodeDriver implements AgentDriver {
  readonly name = "opencode";
  readonly model: string;
  private readonly options: OpenCodeDriverOptions;
  private readonly reference: ModelReference;
  private readonly workDir: string;
  private readonly ownsWorkDir: boolean;
  private readonly checked = new Set<string>();
  private readonly directoryProbes = new Map<string, TrajectoryObservation>();
  private readonly observerErrors: string[] = [];
  private readonly recordingCounts = new Map<string, number>();
  private readonly pendingSinks = new Set<Promise<unknown>>();
  private host: MeasurementHost | null = null;

  constructor(options: OpenCodeDriverOptions) {
    this.options = options;
    this.model = options.model;
    this.reference = parseModel(options.model);
    const given = options.workDir;
    this.ownsWorkDir = !given;
    this.workDir =
      given ?? fs.mkdtempSync(path.join(os.tmpdir(), "aee-driver-"));
  }

  async run(task: ProbeTask, options: DriverOptions): Promise<Trajectory> {
    const host = await this.ensureHost();
    await this.checkDirectory(host, options.cwd, options.observer);

    const context: ObservationContext = {
      phase: "probe",
      taskId: task.id,
      cwd: options.cwd,
    };
    const observer = options.observer ?? this.options.observer;

    const started = Date.now();
    // Collect the stream as it arrives, so a run that throws partway (a
    // rejected prompt, a dead server) still leaves a recording and an
    // observation of everything it spent before it died.
    const collected: StreamEvent[] = [];
    let run;
    try {
      run = await runProbe(host.host, {
        cwd: options.cwd,
        model: this.reference,
        prompt: task.prompt,
        title: task.id,
        ...(this.options.agent ? { agent: this.options.agent } : {}),
        ...(this.options.timeoutMs
          ? { timeoutMs: this.options.timeoutMs }
          : {}),
        autoApprove: this.options.autoApprove !== false,
        ...(options.signal ? { signal: options.signal } : {}),
        onEvent: (event) => {
          collected.push(event);
          this.notifyEvent(observer, event, context);
        },
      });
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      // Prefer the filtered stream `runProbe` attached to its error; the
      // collected feed includes other sessions' events and is a fallback.
      const partial = caught as {
        events?: StreamEvent[];
        sessionId?: string;
        droppedForeignEvents?: number;
      };
      const events = partial.events ?? collected;
      const trajectory = parseTrajectory(events, {
        taskId: task.id,
        root: options.cwd,
        durationMs: Date.now() - started,
        error: message,
        ...(partial.sessionId ? { sessionId: partial.sessionId } : {}),
        ...(partial.droppedForeignEvents !== undefined
          ? { droppedForeignEvents: partial.droppedForeignEvents }
          : {}),
      });
      // The measurement never completed, so there is nothing to verify.
      trajectory.rootVerified = false;
      this.record(task.id, events, trajectory, context);
      this.notifyRun(observer, trajectory, context);
      return trajectory;
    }
    const durationMs = Date.now() - started;

    const trajectory = parseTrajectory(run.events, {
      taskId: task.id,
      root: options.cwd,
      durationMs,
      sessionId: run.sessionId,
      droppedForeignEvents: run.droppedForeignEvents,
      ...(run.error ? { error: run.error } : {}),
    });

    this.record(task.id, run.events, trajectory, context);
    this.notifyRun(observer, trajectory, context);
    return trajectory;
  }

  /** Stop every server this driver started. */
  async stop(): Promise<void> {
    const host = this.host;
    this.host = null;
    if (host) await host.close();
    if (this.ownsWorkDir) {
      fs.rmSync(this.workDir, { recursive: true, force: true });
    }
  }

  /**
   * The observation of the directory check for a directory, when one ran.
   *
   * The check is a real agent run with real tokens and a real cost. It is
   * reported here rather than folded into the first probe's numbers, so a
   * run's cost is never padded by a harness decision it did not make.
   */
  directoryProbeObservation(cwd: string): TrajectoryObservation | undefined {
    return this.directoryProbes.get(cwd);
  }

  /** Every directory check this driver ran, by directory. */
  directoryProbeObservations(): {
    cwd: string;
    observation: TrajectoryObservation;
  }[] {
    return [...this.directoryProbes.entries()].map(([cwd, observation]) => ({
      cwd,
      observation,
    }));
  }

  /** Failures of observers and recordings, which never cost a measurement their result. */
  getObservabilityErrors(): readonly string[] {
    return this.observerErrors;
  }

  /**
   * Wait for async sink work still in flight, so a late rejection is noted
   * before a caller snapshots `getObservabilityErrors()`.
   */
  async flushObservers(): Promise<void> {
    while (this.pendingSinks.size > 0) {
      await Promise.allSettled([...this.pendingSinks]);
    }
  }

  /** The server, started on first use and kept for the life of the driver. */
  private async ensureHost(): Promise<MeasurementHost> {
    if (this.host) return this.host;
    this.host = await createMeasurementHost({ workDir: this.workDir });
    return this.host;
  }

  /**
   * Ask the agent where it is, once per directory.
   *
   * The session is created in the directory under test, so the run starts
   * there. The agent is asked anyway, because the session says where the run
   * started and the agent says where its shell ran, and a run that cannot be
   * shown to have measured the target is excluded from the metrics rather
   * than averaged in.
   */
  private async checkDirectory(
    host: MeasurementHost,
    cwd: string,
    runObserver?: ObservationSink,
  ): Promise<void> {
    if (this.checked.has(cwd)) return;

    const context: ObservationContext = {
      phase: "directory-probe",
      taskId: directoryProbeTask.id,
      cwd,
    };
    const observer = runObserver ?? this.options.observer;

    const started = Date.now();
    const collected: StreamEvent[] = [];
    let run;
    try {
      run = await runProbe(host.host, {
        cwd,
        model: this.reference,
        prompt: directoryProbeTask.prompt,
        title: "aee-directory-probe",
        ...(this.options.agent ? { agent: this.options.agent } : {}),
        ...(this.options.timeoutMs
          ? { timeoutMs: this.options.timeoutMs }
          : {}),
        autoApprove: this.options.autoApprove !== false,
        onEvent: (event) => {
          collected.push(event);
          this.notifyEvent(observer, event, context);
        },
      });
    } catch (caught) {
      // The check is refused either way, but what it spent is still recorded.
      const partial = caught as {
        events?: StreamEvent[];
        sessionId?: string;
        droppedForeignEvents?: number;
      };
      const events = partial.events ?? collected;
      const trajectory = parseTrajectory(events, {
        taskId: directoryProbeTask.id,
        root: cwd,
        durationMs: Date.now() - started,
        error: caught instanceof Error ? caught.message : String(caught),
        ...(partial.sessionId ? { sessionId: partial.sessionId } : {}),
        ...(partial.droppedForeignEvents !== undefined
          ? { droppedForeignEvents: partial.droppedForeignEvents }
          : {}),
      });
      if (trajectory.observation) {
        this.directoryProbes.set(cwd, trajectory.observation);
      }
      this.record(directoryProbeTask.id, events, trajectory, context);
      this.notifyRun(observer, trajectory, context);
      throw caught;
    }

    const trajectory = parseTrajectory(run.events, {
      taskId: directoryProbeTask.id,
      root: cwd,
      durationMs: Date.now() - started,
      sessionId: run.sessionId,
      droppedForeignEvents: run.droppedForeignEvents,
      ...(run.error ? { error: run.error } : {}),
    });
    if (trajectory.observation) {
      this.directoryProbes.set(cwd, trajectory.observation);
    }
    this.record(directoryProbeTask.id, run.events, trajectory, context);
    this.notifyRun(observer, trajectory, context);

    const output = shellOutput(run.events);
    const printed = output ? printedDirectory(output) : null;
    if (run.error) {
      throw new Error(`the directory check failed: ${run.error}`);
    }
    if (!printed) {
      throw new Error(
        "the agent did not print a directory, so the run cannot be shown to have measured the target",
      );
    }
    if (!sameDirectory(printed, cwd)) {
      throw new Error(
        `the agent printed ${printed}, and the directory under test is ${cwd}. ` +
          "The measurement is refused rather than recorded against the wrong repository.",
      );
    }
    // The directory is only marked once it has been proved. A directory that
    // failed the check stays unproved, so every probe in it is refused.
    this.checked.add(cwd);
  }

  private notifyEvent(
    observer: ObservationSink | undefined,
    event: StreamEvent,
    context: ObservationContext,
  ): void {
    if (!observer?.onEvent) return;
    this.callSink(observer, context, () => observer.onEvent?.(event, context));
  }

  private notifyRun(
    observer: ObservationSink | undefined,
    trajectory: Trajectory,
    context: ObservationContext,
  ): void {
    if (!observer) return;
    // Each callback is isolated: one throwing sink method must not starve
    // the requests, tool calls and completion behind it.
    if (trajectory.observation) {
      for (const request of trajectory.observation.requests) {
        this.callSink(observer, context, () =>
          observer.onRequest?.(request, context),
        );
      }
    }
    for (const turn of trajectory.turns) {
      for (const call of turn.toolCalls) {
        this.callSink(observer, context, () =>
          observer.onToolCall?.(call, context),
        );
      }
    }
    if (trajectory.observation) {
      this.callSink(observer, context, () =>
        observer.onRunComplete?.(trajectory, trajectory.observation!, context),
      );
    }
  }

  /**
   * Call one sink method, absorbing both a synchronous throw and an async
   * rejection, and report the failure through the sink's own `onError`.
   */
  private callSink(
    observer: ObservationSink,
    context: ObservationContext,
    call: () => unknown,
  ): void {
    const track = (promise: Promise<unknown>): Promise<unknown> => {
      this.pendingSinks.add(promise);
      void promise.finally(() => {
        this.pendingSinks.delete(promise);
      });
      return promise;
    };
    const report = (error: unknown): void => {
      this.noteObserverError(error, context);
      try {
        const reported: unknown = observer.onError?.(error, context);
        if (reported instanceof Promise) {
          track(reported.catch(() => undefined));
        }
      } catch {
        // The error hook itself failing is noted above and goes no further.
      }
    };
    try {
      const result = call();
      if (result instanceof Promise) {
        track(result.catch(report));
      }
    } catch (error) {
      report(error);
    }
  }

  private noteObserverError(error: unknown, context: ObservationContext): void {
    const message = error instanceof Error ? error.message : String(error);
    this.observerErrors.push(`${context.phase}:${context.taskId}: ${message}`);
  }

  /**
   * Write the redacted event stream and its manifest, when recording is on.
   *
   * A recording failure must not cost the measurement, so it is caught, but
   * it is no longer silent: it lands on the observation the caller reads and
   * in `getObservabilityErrors`.
   */
  private record(
    taskId: string,
    events: StreamEvent[],
    trajectory: Trajectory,
    context: ObservationContext,
  ): void {
    if (!this.options.recordDir) return;
    const directory = this.options.recordDir;
    // One driver records pilot arms and repeats into one directory, and
    // every directory check shares a task id. Number each run's files so
    // recordings accumulate instead of overwriting each other — including
    // across processes, so skip numbers a previous invocation already used.
    const stem = safeFileName(taskId);
    let seen = (this.recordingCounts.get(stem) ?? 0) + 1;
    const baseFor = (n: number): string => (n === 1 ? stem : `${stem}-${n}`);
    while (
      fs.existsSync(path.join(directory, `${baseFor(seen)}.ndjson`)) ||
      fs.existsSync(path.join(directory, `${baseFor(seen)}.meta.json`))
    ) {
      seen++;
    }
    this.recordingCounts.set(stem, seen);
    const fileBase = baseFor(seen);
    try {
      const result = writeRecording(directory, taskId, events, trajectory, {
        redact: this.options.recordRaw !== true,
        fileBase,
        ...(this.options.maxRecordFieldBytes !== undefined
          ? { maxFieldBytes: this.options.maxRecordFieldBytes }
          : {}),
      });
      if (trajectory.observation) {
        trajectory.observation.recording = {
          directory,
          eventsFile: result.eventsFile,
          manifestFile: result.manifestFile,
          redacted: this.options.recordRaw !== true,
          redactedFields: result.report.redactedFields,
          truncatedFields: result.report.truncatedFields,
        };
        // The manifest was written before the recording was attached to the
        // observation. Refresh its copy so the file on disk matches the
        // observation the caller holds. The events hash is unaffected.
        try {
          const manifest = JSON.parse(
            fs.readFileSync(result.manifestFile, "utf8"),
          ) as { observation?: unknown };
          manifest.observation = trajectory.observation;
          fs.writeFileSync(
            result.manifestFile,
            `${JSON.stringify(manifest, null, 2)}\n`,
          );
        } catch {
          // A manifest refresh failure leaves the original manifest, which
          // is still a faithful record of the stream it hashes.
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.noteObserverError(error, context);
      if (trajectory.observation) {
        trajectory.observation.recording = {
          directory,
          eventsFile: path.join(directory, `${fileBase}.ndjson`),
          manifestFile: path.join(directory, `${fileBase}.meta.json`),
          redacted: this.options.recordRaw !== true,
          redactedFields: 0,
          truncatedFields: 0,
          error: message,
        };
      }
    }
  }
}

/**
 * The directory the agent printed.
 *
 * The agent may wrap the answer in a fence, so the fence is skipped and the
 * first line that is not one is taken.
 */
export function printedDirectory(output: string): string | null {
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith("```")) continue;
    return trimmed.replace(/^['"`]+|['"`]+$/g, "");
  }
  return null;
}

/**
 * Whether two paths name the same directory.
 *
 * The paths are resolved before they are compared. On macOS a temporary
 * directory lives under `/var`, which is a symlink to `/private/var`, and the
 * agent prints the resolved path. Comparing the raw strings would reject every
 * run that worked.
 */
export function sameDirectory(left: string, right: string): boolean {
  const resolve = (value: string): string => {
    try {
      return fs.realpathSync(value);
    } catch {
      return path.resolve(value);
    }
  };
  return resolve(left) === resolve(right);
}

export { parseTrajectory } from "./parse.js";
export { createMeasurementHost } from "./host.js";
export {
  parseModel,
  runProbe,
  DIRECTORY_PROBE,
  type ProbeRun,
  type ProbeRunOptions,
  type StreamEvent,
} from "./session.js";
export { SESSION_ENVIRONMENT } from "./host.js";
export {
  redactPayload,
  safeFileName,
  sha256,
  writeRecording,
  type RecordingManifest,
  type RecordingOptions,
  type RecordingResult,
  type RedactionReport,
} from "./observe.js";
export {
  manifestFor,
  observationDurationMs,
  readRecording,
  readRecordings,
  replayTrajectory,
  RecordingRefusedError,
  type ReadRecordingOptions,
  type Recording,
  type ReplayTrajectoryOptions,
} from "./replay.js";

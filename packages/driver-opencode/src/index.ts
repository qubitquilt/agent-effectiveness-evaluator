import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  AgentDriver,
  DriverOptions,
  ProbeTask,
  Trajectory,
} from "@aee/core";
import { createMeasurementHost, type MeasurementHost } from "./host.js";
import { parseTrajectory, shellOutput } from "./parse.js";
import {
  directoryProbeTask,
  parseModel,
  runProbe,
  type ModelReference,
} from "./session.js";

export interface OpenCodeDriverOptions {
  /** The model, in the provider/model form OpenCode expects. */
  model: string;
  /** Wall clock for one run. */
  timeoutMs?: number;
  /** Where to write the raw event stream, one file per task. */
  recordDir?: string;
  /**
   * Approve the permissions the run needs without asking. A probe reads and
   * lists; it does not write.
   */
  autoApprove?: boolean;
  /** The agent the run uses. */
  agent?: string;
  /** Where the measurement writes its own database. */
  workDir?: string;
}

/**
 * Drives OpenCode and turns its event stream into a trajectory.
 *
 * OpenCode is the agent. AEE does not reimplement an agent loop, and does
 * not ask the model to describe what it did. It reads the same stream the
 * server publishes, so the measurement is of the agent that actually ran.
 *
 * The server runs inside this process, against a database that belongs to the
 * measurement. A probe is one session, and the session is removed when the
 * probe ends. Nothing a run does reaches the user's own sessions.
 */
export class OpenCodeDriver implements AgentDriver {
  readonly name = "opencode";
  readonly model: string;
  private readonly options: OpenCodeDriverOptions;
  private readonly reference: ModelReference;
  private readonly workDir: string;
  private readonly ownsWorkDir: boolean;
  private readonly checked = new Set<string>();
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
    await this.checkDirectory(host, options.cwd);

    const started = Date.now();
    const run = await runProbe(host.host, {
      cwd: options.cwd,
      model: this.reference,
      prompt: task.prompt,
      title: task.id,
      ...(this.options.agent ? { agent: this.options.agent } : {}),
      ...(this.options.timeoutMs ? { timeoutMs: this.options.timeoutMs } : {}),
      autoApprove: this.options.autoApprove !== false,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const durationMs = Date.now() - started;

    this.record(task.id, run.events);

    return parseTrajectory(run.events, {
      taskId: task.id,
      root: options.cwd,
      durationMs,
      ...(run.error ? { error: run.error } : {}),
    });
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
  ): Promise<void> {
    if (this.checked.has(cwd)) return;

    const run = await runProbe(host.host, {
      cwd,
      model: this.reference,
      prompt: directoryProbeTask.prompt,
      title: "aee-directory-probe",
      ...(this.options.agent ? { agent: this.options.agent } : {}),
      ...(this.options.timeoutMs ? { timeoutMs: this.options.timeoutMs } : {}),
      autoApprove: this.options.autoApprove !== false,
    });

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

  /** Write the raw event stream, when the run asked for it. */
  private record(taskId: string, events: unknown[]): void {
    if (!this.options.recordDir) return;
    try {
      const directory = this.options.recordDir;
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(
        path.join(directory, `${safeFileName(taskId)}.ndjson`),
        events.map((event) => JSON.stringify(event)).join("\n"),
      );
    } catch {
      // A recording failure must not cost the measurement.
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

/**
 * A file name a probe id can be written under.
 *
 * A probe id carries the surface it is about, and a surface path carries
 * colons on some systems. The recording is a convenience, so the name is
 * reduced rather than the probe.
 */
export function safeFileName(id: string): string {
  return (
    id.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "probe"
  );
}

export { parseTrajectory } from "./parse.js";
export { createMeasurementHost } from "./host.js";
export { parseModel, runProbe, DIRECTORY_PROBE } from "./session.js";
export { SESSION_ENVIRONMENT } from "./host.js";

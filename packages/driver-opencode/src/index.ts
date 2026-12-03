import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type {
  AgentDriver,
  DriverOptions,
  ProbeTask,
  Trajectory,
} from "@aee/core";
import { parseTrajectory } from "./parse.js";
import { OpenCodeServer } from "./server.js";

/**
 * Environment variables that bind a run to the agent session that launched it.
 *
 * A session that runs inside another agent carries that agent's configuration
 * and its project directory. A measurement run must not inherit them: the
 * agent under measurement would run in the wrong directory, and the run would
 * record the wrong repository.
 *
 * Unsetting OPENCODE_CONFIG restores the user's own OpenCode configuration,
 * which is where the model defaults and the permissions live.
 */
export const SESSION_ENVIRONMENT = [
  "OPENCHAMBER_OPENCODE_CWD",
  "OPENCHAMBER_AGENT_TOOL_URL",
  "OPENCHAMBER_AGENT_TOOL_TOKEN",
  "OPENCHAMBER_HOST",
  "OPENCHAMBER_RUNTIME",
  "OPENCHAMBER_INJECTED_ENV",
  "OPENCHAMBER_DIST_DIR",
  "OPENCHAMBER_DESKTOP_REGISTRY_ID",
  "OPENCHAMBER_CHATS_DIR",
  "OPENCHAMBER_UI_PASSWORD",
  "OPENCHAMBER_SKIP_API_COMPRESSION",
  "OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE",
  "OPENCHAMBER_DESKTOP_NOTIFY",
  "OPENCODE_CONFIG",
  "OPENCODE_SESSION_ID",
  "OPENCODE_CLIENT",
  "OPENCODE_PASSWORD",
  "OPENCODE_SERVER_PASSWORD",
  "OPENCODE_TERMINAL",
];

/** The environment a measurement run gets: the session's, minus the session's bindings. */
export function measurementEnvironment(
  base: NodeJS.ProcessEnv = process.env,
  extra: Record<string, string> = {},
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  for (const name of SESSION_ENVIRONMENT) delete env[name];
  return { ...env, ...extra };
}

export interface OpenCodeDriverOptions {
  /** The model, in the provider/model form the OpenCode CLI expects. */
  model: string;
  /** The OpenCode binary. Defaults to opencode on the path. */
  binary?: string;
  /** Wall clock for one run. */
  timeoutMs?: number;
  /** Extra flags passed to the CLI. */
  extraArgs?: string[];
  /** Where to write the raw event stream, one file per task. */
  recordDir?: string;
  /**
   * Approve the permissions the run needs without asking. A probe reads and
   * lists; it does not write.
   */
  autoApprove?: boolean;
  /** How long the private server may take to answer. */
  serverTimeoutMs?: number;
  /** How many times to retry when the server comes up in the wrong directory. */
  directoryRetries?: number;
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

/**
 * Drives the OpenCode CLI and turns its event stream into a trajectory.
 *
 * The CLI is the agent. AEE does not reimplement an agent loop, and does not
 * ask the model to describe what it did. It reads the same stream the CLI
 * prints, so the measurement is of the agent that actually ran.
 */
export class OpenCodeDriver implements AgentDriver {
  readonly name = "opencode";
  readonly model: string;
  private readonly options: OpenCodeDriverOptions;
  private readonly servers = new Map<string, OpenCodeServer>();

  constructor(options: OpenCodeDriverOptions) {
    this.options = options;
    this.model = options.model;
  }

  async run(task: ProbeTask, options: DriverOptions): Promise<Trajectory> {
    const binary = this.options.binary ?? "opencode";
    const server = await this.serverFor(binary, options);
    const args = this.arguments(task, options, server.url);

    const started = Date.now();
    const { lines, exitCode, stderr } = await this.spawn(
      binary,
      args,
      options,
      server.clientEnv,
    );
    const durationMs = Date.now() - started;

    if (this.options.recordDir) {
      try {
        const directory = this.options.recordDir;
        fs.mkdirSync(directory, { recursive: true });
        fs.writeFileSync(
          path.join(directory, `${safeFileName(task.id)}.ndjson`),
          lines.join("\n"),
        );
      } catch {
        // A recording failure must not cost the measurement.
      }
    }

    const trajectory = parseTrajectory(lines, {
      taskId: task.id,
      root: options.cwd,
      durationMs,
    });

    if (exitCode !== 0 && !trajectory.error) {
      trajectory.error = `the driver exited with code ${exitCode}${stderr ? `: ${stderr.slice(0, 400)}` : ""}`;
    }
    return trajectory;
  }

  /** Stop every server this driver started. */
  stop(): void {
    for (const server of this.servers.values()) server.stop();
    this.servers.clear();
  }

  private arguments(
    task: ProbeTask,
    options: DriverOptions,
    serverUrl: string,
  ): string[] {
    return [
      "run",
      "--format",
      "json",
      "--server",
      serverUrl,
      "--model",
      this.options.model,
      ...(this.options.autoApprove === false ? [] : ["--auto"]),
      ...(this.options.extraArgs ?? []),
      task.prompt,
      // The directory is a positional argument, and it is not optional in
      // practice. Left out, the agent works in whatever directory the
      // surrounding session happens to be in.
      options.cwd,
    ];
  }

  /**
   * The server for one directory, started and checked on first use.
   *
   * The CLI has a background service that outlives a command. A run that
   * attaches to it works in the wrong directory while reporting success. A
   * private server removes the dependency, and the check removes the
   * remaining ambiguity.
   */
  private async serverFor(
    binary: string,
    options: DriverOptions,
  ): Promise<OpenCodeServer> {
    const existing = this.servers.get(options.cwd);
    if (existing) return existing;

    const env = measurementEnvironment(
      process.env,
      options.apiKey ? { OPENROUTER_API_KEY: options.apiKey } : {},
    );
    const attempts = (this.options.directoryRetries ?? 2) + 1;
    let lastProblem = "";

    for (let attempt = 1; attempt <= attempts; attempt++) {
      const server = await OpenCodeServer.start(
        binary,
        options.cwd,
        env,
        this.options.serverTimeoutMs ?? 60_000,
      );
      const problem = await this.checkDirectory(binary, options, server);
      if (!problem) {
        this.servers.set(options.cwd, server);
        return server;
      }
      server.stop();
      lastProblem = problem;
    }

    throw new Error(
      `the agent ran in the wrong directory on ${attempts} attempts: ${lastProblem}. ` +
        "The measurement is refused rather than recorded against the wrong repository.",
    );
  }

  /** Ask the agent where it is, and report what it said when it is wrong. */
  private async checkDirectory(
    binary: string,
    options: DriverOptions,
    server: OpenCodeServer,
  ): Promise<string> {
    const probe: ProbeTask = {
      id: "directory-probe",
      surface: ".",
      prompt: DIRECTORY_PROBE,
      gold: [],
      forbiddenEntities: [],
      requiredReads: [],
      maxTurns: 4,
    };
    const args = this.arguments(probe, options, server.url);
    const { lines } = await this.spawn(binary, args, options, server.clientEnv);
    const trajectory = parseTrajectory(lines, {
      taskId: probe.id,
      root: options.cwd,
    });
    const output = trajectory.turns
      .flatMap((turn) => turn.toolCalls)
      .find((call) => call.tool === "shell")
      ?.output.trim();
    if (!output) return "the agent did not print a directory";
    if (!sameDirectory(output, options.cwd)) {
      return `the agent printed ${output}, and the directory under test is ${options.cwd}`;
    }
    return "";
  }

  private spawn(
    binary: string,
    args: string[],
    options: DriverOptions,
    env: NodeJS.ProcessEnv,
  ): Promise<{ lines: string[]; exitCode: number; stderr: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(binary, args, {
        cwd: options.cwd,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });

      const lines: string[] = [];
      let stderr = "";
      let buffer = "";

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        buffer += chunk;
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          if (line.trim()) lines.push(line);
          newline = buffer.indexOf("\n");
        }
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });

      let timer: NodeJS.Timeout | undefined;
      const finish = (exitCode: number) => {
        if (timer) clearTimeout(timer);
        if (buffer.trim()) lines.push(buffer);
        resolve({ lines, exitCode, stderr });
      };

      if (this.options.timeoutMs) {
        timer = setTimeout(() => {
          child.kill("SIGTERM");
          finish(124);
        }, this.options.timeoutMs);
      }

      options.signal?.addEventListener("abort", () => {
        child.kill("SIGTERM");
        finish(130);
      });

      child.on("error", (error: Error) => {
        if (timer) clearTimeout(timer);
        reject(error);
      });
      child.on("close", (code) => finish(code ?? 0));
    });
  }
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
export { OpenCodeServer } from "./server.js";

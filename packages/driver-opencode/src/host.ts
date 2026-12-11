import fs from "node:fs";
import path from "node:path";
import type { OpenCode } from "@opencode/sdk";
import { openCodePaths, type OpenCodePaths } from "./paths.js";

/** The embedded OpenCode server. */
export type OpenCodeHost = Awaited<ReturnType<typeof OpenCode.create>>;

/**
 * The environment variables that bind a run to the session that launched it.
 *
 * A session that runs inside another agent carries that agent's configuration
 * and its project directory. A measurement run must not inherit them: the
 * agent under measurement would run with another agent's settings, and the
 * run would record the wrong repository.
 *
 * The SDK embeds the server in this process, so the variables are removed
 * from this process for as long as the host is alive and put back when it
 * closes. `OPENCODE_CONFIG_DIR` is read before they are removed, because it
 * says where the user's own configuration lives.
 */
export const SESSION_ENVIRONMENT = [
  "OPENCODE_CONFIG_CONTENT",
  "OPENCODE_CONFIG_DIR",
  "OPENCODE_DB",
  "OPENCODE_SESSION_ID",
  "OPENCODE_CLIENT",
  "OPENCODE_PASSWORD",
  "OPENCODE_SERVER_PASSWORD",
  "OPENCODE_TERMINAL",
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
];

/** Puts the environment back the way it was. */
export interface EnvironmentScrub {
  restore(): void;
}

/**
 * Remove the variables that bind the run to the surrounding session.
 *
 * The variables are restored by `restore`, because the process they run in
 * belongs to somebody else and the run is not its owner.
 */
export function scrubSessionEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): EnvironmentScrub {
  const saved = new Map<string, string | undefined>();
  for (const name of SESSION_ENVIRONMENT) {
    saved.set(name, env[name]);
    delete env[name];
  }
  return {
    restore(): void {
      for (const [name, value] of saved) {
        if (value === undefined) delete env[name];
        else env[name] = value;
      }
    },
  };
}

/**
 * A measurement's own OpenCode host.
 *
 * The host owns a database that belongs to the measurement. The user's
 * database holds their sessions, and a measurement that wrote to it would
 * leave one single prompt session behind for every probe it ran.
 */
export interface MeasurementHost {
  /** The embedded server. */
  readonly host: OpenCodeHost;
  /** The database the measurement wrote to. Never the user's. */
  readonly databasePath: string;
  /** Release the host and put the environment back. */
  close(): Promise<void>;
}

export interface MeasurementHostOptions {
  /** Where the measurement writes its own database. */
  workDir: string;
  /** The user's OpenCode directories. */
  paths?: OpenCodePaths;
}

/**
 * The database the measurement writes to.
 *
 * The user's database holds their sessions. A measurement that wrote to it
 * would leave one single prompt session behind for every probe it ran, and
 * the session list would fill with runs that were never a conversation.
 */
export function measurementDatabasePath(workDir: string): string {
  return path.join(workDir, "aee-measurement.db");
}

/**
 * Start an OpenCode server inside this process.
 *
 * Four things are pinned, and each of them was found by running a measurement
 * and looking at what it left behind.
 *
 * - The database is the measurement's own, so the run leaves nothing in the
 *   user's session list.
 * - The events are not persisted, so the run leaves no event log behind.
 * - The model catalog is read from the user's cache, because a host without
 *   it has no route to any model and every run fails with `provider.no-route`.
 * - The configuration directory is the user's own, so the agent under
 *   measurement is the agent the user runs.
 */
export async function createMeasurementHost(
  options: MeasurementHostOptions,
): Promise<MeasurementHost> {
  const paths = options.paths ?? openCodePaths();
  const databasePath = measurementDatabasePath(options.workDir);
  const catalog = path.join(paths.cache, "models.json");
  const scrub = scrubSessionEnvironment();

  try {
    const { OpenCode } = await import("@opencode/sdk");
    const host = await OpenCode.create({
      database: { path: databasePath },
      events: { persist: false },
      models: fs.existsSync(catalog) ? { file: catalog } : { fetch: true },
      config: { directory: paths.config },
    });
    return {
      host,
      databasePath,
      close: async () => {
        try {
          await host.close();
        } finally {
          scrub.restore();
        }
      },
    };
  } catch (error) {
    scrub.restore();
    throw error;
  }
}

import os from "node:os";
import path from "node:path";

/**
 * The directories the user's own OpenCode keeps.
 *
 * A measurement runs the user's agent, not a stock one. The model defaults
 * and the permissions live in the global configuration, and the catalog the
 * model routes come from lives in the cache. Both are read from the places
 * the OpenCode CLI reads them from, so the agent under measurement is the
 * agent the user actually runs.
 */
export interface OpenCodePaths {
  /** The global configuration directory. */
  config: string;
  /** The cache directory, which holds the model catalog. */
  cache: string;
  /** The data directory, which holds the credential store. */
  data: string;
}

/**
 * The OpenCode directories for this machine.
 *
 * The XDG variables are honoured because they are what OpenCode honours, and
 * `OPENCODE_CONFIG_DIR` is honoured because it is the variable OpenCode uses
 * for the configuration directory. Everything else falls back to the same
 * places OpenCode falls back to.
 */
export function openCodePaths(
  env: NodeJS.ProcessEnv = process.env,
): OpenCodePaths {
  const home = env.HOME ?? env.USERPROFILE ?? os.homedir();
  const configHome = env.XDG_CONFIG_HOME ?? path.join(home, ".config");
  const cacheHome = env.XDG_CACHE_HOME ?? path.join(home, ".cache");
  const dataHome = env.XDG_DATA_HOME ?? path.join(home, ".local", "share");
  return {
    config: env.OPENCODE_CONFIG_DIR ?? path.join(configHome, "opencode"),
    cache: path.join(cacheHome, "opencode"),
    data: path.join(dataHome, "opencode"),
  };
}

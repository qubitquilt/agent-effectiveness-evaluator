import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Where the credential for the decision tier comes from.
 *
 * The decision tier is the only part of the tool that needs a key, and the
 * only part that cannot ask the model it runs against. The probe tier runs
 * the OpenCode CLI, which already holds an OpenRouter credential in the
 * OpenCode auth store. Reading that store means one credential for both
 * halves of the tool, and no key pasted into a terminal.
 *
 * The key is read, never logged, and never written to the repository.
 */

const OPEN_ROUTER = "openrouter";

/** The OpenCode auth store, on each platform. */
function authStorePaths(env: NodeJS.ProcessEnv): string[] {
  const home = env.HOME ?? env.USERPROFILE ?? os.homedir();
  const paths = [path.join(home, ".local", "share", "opencode", "auth.json")];
  if (env.APPDATA) {
    paths.push(path.join(env.APPDATA, "opencode", "auth.json"));
  }
  paths.push(path.join(home, "AppData", "Roaming", "opencode", "auth.json"));
  return paths;
}

/** The OpenRouter key in the OpenCode auth store, when there is one. */
export function openCodeAuthKey(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  for (const file of authStorePaths(env)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object") continue;
    const entry = (parsed as Record<string, unknown>)[OPEN_ROUTER];
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const value = record.key ?? record.apiKey;
    if (typeof value === "string" && value.trim().length > 0)
      return value.trim();
  }
  return null;
}

/**
 * The OpenRouter credential, from the environment or from the auth store.
 *
 * The environment comes first, so a caller that has a key passes it
 * explicitly and the store is only the fallback.
 */
export function openRouterApiKey(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const fromEnv = env.OPENROUTER_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  return openCodeAuthKey(env);
}

/** What to tell a caller that has no credential. */
export const NO_CREDENTIAL_MESSAGE =
  `the decision tier needs an OpenRouter credential. Set OPENROUTER_API_KEY, ` +
  `or store one for OpenCode with \`opencode auth login\`.`;

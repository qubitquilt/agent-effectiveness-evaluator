import type { RepoModel } from "@aee/discover";

export type CommandKind =
  | "make"
  | "script"
  | "workspace"
  | "turbo"
  | "just"
  | "compose-service"
  | "manifest-path"
  | "builtin"
  | "binary"
  | "file"
  | "tool";

export interface CommandClaim {
  raw: string;
  head: string;
  kind: CommandKind;
  /** The workspace package a command names, when it names one. */
  package: string | null;
  /**
   * Where the command was written.
   *
   * A command in a shell code block is something to run. A command mentioned
   * in prose is often an example of another project's mistake, quoted to
   * illustrate a point. Inline commands are therefore informational; fenced
   * ones are claims about this repository.
   */
  source: "fenced" | "inline";
  /** The script, target, or service name to verify. */
  target: string | null;
  /** The manifest path to verify, for `kubectl apply -f`. */
  path: string | null;
}

/**
 * Package manager subcommands that operate on the package manager itself, not
 * on a script the project declares.
 */
/**
 * Package manager operations, not project scripts.
 *
 * The list deliberately omits names such as build, test, lint and dev: those are
 * script names a project declares, and `pnpm build` runs the project script of
 * that name. Treating them as builtins would hide a real missing script.
 */
const PACKAGE_MANAGER_BUILTINS = new Set([
  "install",
  "i",
  "ci",
  "add",
  "remove",
  "rm",
  "uninstall",
  "prune",
  "publish",
  "pack",
  "dedupe",
  "outdated",
  "audit",
  "fund",
  "init",
  "why",
  "link",
  "unlink",
  "store",
  "create",
  "list",
  "ls",
  "info",
  "update",
  "upgrade",
  "help",
  "version",
  "config",
  "login",
  "logout",
  "whoami",
  "cache",
  "doctor",
  "bin",
  "global",
  "root",
  "env",
  "dotenv",
  "approve",
  "exec",
  "dlx",
  "deps",
]);

const PACKAGE_MANAGERS = new Set(["pnpm", "npm", "yarn", "bun"]);
const BINARY_RUNNERS = new Set(["npx", "bunx", "pnpx"]);
const FILE_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "js",
  "mjs",
  "cjs",
  "py",
  "sh",
  "rb",
  "go",
  "rs",
]);

const FENCE_PATTERN = /^([ \t]*)(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n?\1\2/gm;
const BACKTICK_PATTERN = /`([^`\n]{2,200})`/g;
const INLINE_COMMAND_START =
  /^(make|pnpm|npm|yarn|bun|turbo|just|cargo|go|kubectl|helm|docker|git|dotnet|uv|mix|rails|terraform|python3?|node)\s+\S/;

function isShellBlock(language: string): boolean {
  const lang = language.trim().toLowerCase();
  return (
    lang === "" ||
    [
      "bash",
      "sh",
      "shell",
      "zsh",
      "console",
      "shell-session",
      "terminal",
      "text",
    ].includes(lang)
  );
}

/** Pull every command-looking line out of a document. */
export function extractCommandLines(text: string): string[] {
  return extractCommandLinesWithSource(text).map((entry) => entry.text);
}

/** Every command-looking line, with the place it was written. */
export function extractCommandLinesWithSource(
  text: string,
): { text: string; source: "fenced" | "inline" }[] {
  const blocks: { text: string; source: "fenced" | "inline" }[] = [];
  FENCE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = FENCE_PATTERN.exec(text)) !== null) {
    if (!isShellBlock(match[3] ?? "")) continue;
    for (const line of (match[4] ?? "").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("$"))
        continue;
      // A compound line is several commands. Each one is verified on its own:
      // `cd repo && pnpm run build` says two things, and only one names a script.
      for (const segment of trimmed.split(/&&|\|\||;|\|/)) {
        const part = segment.trim();
        if (part) blocks.push({ text: part, source: "fenced" });
      }
    }
  }
  BACKTICK_PATTERN.lastIndex = 0;
  while ((match = BACKTICK_PATTERN.exec(text)) !== null) {
    const value = (match[1] ?? "").trim();
    if (INLINE_COMMAND_START.test(value))
      blocks.push({ text: value, source: "inline" });
  }
  return blocks;
}

/**
 * Classify one command line.
 *
 * The grammar exists because "the script does not exist" is only meaningful
 * for the commands that actually name a project script. `npm ci` is not a
 * missing script. `bun x tsc` runs a binary. `bun run nx` runs a dependency.
 */
export function classifyCommand(
  raw: string,
  source: "fenced" | "inline" = "fenced",
): CommandClaim | null {
  let command = raw.replace(/^[A-Za-z_][A-Za-z0-9_]*=\S*\s+/, "");
  // A subshell is still a command. `(source .env && make local-run)` runs make
  // with the target `local-run`, not with the target `local-run)`.
  const grouped = command.startsWith("(");
  if (grouped) command = command.replace(/^\(+/, "");
  command = command.split(/&&|\|\||;|\|/)[0]?.trim() ?? "";
  if (grouped) command = command.replace(/\)+$/, "").trim();
  if (!command || command.includes("<") || command.includes("$(")) return null;

  const parts = command.split(/\s+/);
  const head = parts[0] as string;
  const claim = (
    kind: CommandKind,
    target: string | null = null,
    path: string | null = null,
    packageName: string | null = null,
  ) => ({
    raw: command,
    head,
    kind,
    source,
    package: packageName,
    target,
    path,
  });

  if (head === "make") {
    const target = parts[1];
    if (!target || target.startsWith("-")) return null;
    return claim("make", target);
  }

  if (head === "yarn" && parts[1] === "workspace") {
    // `yarn workspace <package> <command>`. The command names a script of
    // that package, not of the repository, so the package has to be resolved.
    const packageName = parts[2];
    if (!packageName) return null;
    const command = parts[3];
    if (!command) return null;
    if (command === "run") {
      const script = parts[4];
      if (!script) return null;
      return claim("workspace", script, null, packageName);
    }
    if (command === "exec") return claim("workspace", null, null, packageName);
    return claim("workspace", command, null, packageName);
  }

  if (PACKAGE_MANAGERS.has(head)) {
    let name = parts[1];
    if (!name) return null;
    if (head === "yarn" && (name === "workspaces" || name === "constraints")) {
      return claim("builtin", name);
    }
    if (name === "x" || (name === "run" && parts[2] === "x"))
      return claim("binary");
    if (name === "exec" || name === "dlx") return claim("binary");
    if (name === "run") name = parts[2];
    if (!name || name.startsWith("-")) return null;
    if (PACKAGE_MANAGER_BUILTINS.has(name)) return claim("builtin", name);
    if (head === "bun" && FILE_EXTENSIONS.has(name.split(".").pop() ?? "")) {
      return claim("file", name);
    }
    return claim("script", name);
  }

  if (head === "turbo") {
    if (parts[1] !== "run") return null;
    const target = parts[2];
    if (!target || target.startsWith("-")) return null;
    return claim("turbo", target);
  }

  if (head === "just") {
    const target = parts[1];
    if (!target) return null;
    return claim("just", target);
  }

  if (head === "kubectl") {
    const index = parts.indexOf("-f");
    if (index < 0 || !parts[index + 1]) return null;
    const value = parts[index + 1] as string;
    if (value.startsWith("http")) return null;
    // A single dash is standard input, not a file.
    if (value === "-") return null;
    return claim("manifest-path", null, value);
  }

  if (head === "docker" && parts[1] === "compose") {
    const index = parts.indexOf("run");
    if (index < 0 || !parts[index + 1]) return null;
    return claim("compose-service", parts[index + 1] as string);
  }

  if (BINARY_RUNNERS.has(head)) return claim("binary");

  return claim("tool", head);
}

/**
 * Whether a target name resolves in this repository.
 *
 * `run` scope and external scope are separate concerns: a document that
 * clones another repository and then runs commands inside it is not making a
 * false claim about this repository.
 */
export function targetExists(repo: RepoModel, claim: CommandClaim): boolean {
  switch (claim.kind) {
    case "make":
      return repo.makeTargets.has(claim.target ?? "");
    case "turbo":
      return repo.turboTasks.has(claim.target ?? "");
    case "just":
      return repo.justTargets.has(claim.target ?? "");
    case "script":
      return (
        repo.scriptNames.has(claim.target ?? "") ||
        repo.makeTargets.has(claim.target ?? "") ||
        repo.justTargets.has(claim.target ?? "") ||
        repo.turboTasks.has(claim.target ?? "") ||
        repo.dependencyBins.has(claim.target ?? "")
      );
    case "compose-service":
      return repo.composeServices.has(claim.target ?? "");
    case "workspace": {
      if (!claim.package) return true;
      const scripts = repo.packageScripts.get(claim.package);
      // The package is unknown to the model, so the command is not a claim
      // about a script this repository declares.
      if (!scripts) return true;
      if (!claim.target) return true;
      return scripts.has(claim.target);
    }
    default:
      return true;
  }
}

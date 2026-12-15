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

/**
 * The kinds whose target is a script or a target this repository declares.
 *
 * A command group holds several commands, and the one that names a project
 * target is the claim the document makes about this repository.
 */
const PROJECT_TARGET_KINDS = new Set<CommandKind>([
  "make",
  "script",
  "workspace",
  "turbo",
  "just",
]);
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

/**
 * Split a shell line into the commands it holds.
 *
 * The separators only split at parenthesis depth zero. A subshell is one
 * command, so the `&&` inside `(source .env && make build)` belongs to the
 * subshell and not to the line.
 */
export function splitShellCommands(line: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  let index = 0;
  while (index < line.length) {
    const char = line[index] as string;
    const next = line[index + 1];
    if (char === "(") depth++;
    else if (char === ")") depth = Math.max(0, depth - 1);
    let separatorLength = 0;
    if (depth === 0) {
      if (char === ";") separatorLength = 1;
      else if (char === "|" && next === "|") separatorLength = 2;
      else if (char === "|") separatorLength = 1;
      else if (char === "&" && next === "&") separatorLength = 2;
    }
    if (separatorLength > 0) {
      parts.push(current);
      current = "";
      index += separatorLength;
      continue;
    }
    current += char;
    index++;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter((part) => part.length > 0);
}

/**
 * The commands one shell line holds.
 *
 * A subshell is one command group. `(source .env && make build)` holds two
 * commands, and the parenthesis belongs to neither of them. The group is
 * opened up here so that every command inside it is checked on its own.
 */
export function commandsIn(line: string): string[] {
  const out: string[] = [];
  for (const segment of splitShellCommands(line)) {
    if (!segment.startsWith("(")) {
      out.push(segment);
      continue;
    }
    const inner = segment.replace(/^\(+/, "").replace(/\)+$/, "").trim();
    if (!inner) continue;
    out.push(...commandsIn(inner));
  }
  return out;
}

/** One command-looking line, with where it was written. */
export interface ExtractedCommandLine {
  text: string;
  source: "fenced" | "inline";
  /**
   * The fenced block the command sits in, or null for an inline command.
   *
   * A block is one setup narrative: clone, enter, install, run. The block
   * is the scope at which an external clone suppresses the commands that
   * belong to the cloned repository, and no wider.
   */
  blockId: number | null;
  /**
   * The targets cloned by `git clone` commands in the same fenced block.
   *
   * Empty for inline commands: a clone mentioned in prose is not a setup
   * block, and it suppresses nothing.
   */
  cloneTargets: string[];
}

/** Pull every command-looking line out of a document. */
export function extractCommandLines(text: string): string[] {
  return extractCommandLinesWithSource(text).map((entry) => entry.text);
}

/** Every command-looking line, with the place it was written. */
export function extractCommandLinesWithSource(
  text: string,
): ExtractedCommandLine[] {
  const blocks: ExtractedCommandLine[] = [];
  FENCE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  let blockId = 0;
  while ((match = FENCE_PATTERN.exec(text)) !== null) {
    if (!isShellBlock(match[3] ?? "")) continue;
    const body = match[4] ?? "";
    const cloneTargets = gitCloneTargets(body);
    const id = blockId++;
    for (const line of body.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("$"))
        continue;
      // A compound line is several commands. Each one is verified on its own:
      // `cd repo && pnpm run build` says two things, and only one names a script.
      for (const command of commandsIn(trimmed)) {
        blocks.push({
          text: command,
          source: "fenced",
          blockId: id,
          cloneTargets,
        });
      }
    }
  }
  BACKTICK_PATTERN.lastIndex = 0;
  while ((match = BACKTICK_PATTERN.exec(text)) !== null) {
    const value = (match[1] ?? "").trim();
    if (INLINE_COMMAND_START.test(value))
      blocks.push({
        text: value,
        source: "inline",
        blockId: null,
        cloneTargets: [],
      });
  }
  return blocks;
}

/** Flags that take the following token as their value. */
const CLONE_VALUE_FLAGS = new Set([
  "-b",
  "--branch",
  "--depth",
  "-o",
  "--origin",
  "-u",
  "--upload-pack",
  "--template",
  "-c",
  "--config",
  "--reference",
  "--separate-git-dir",
  "--filter",
  "-j",
  "--jobs",
  "--bundle-uri",
  "--revision",
  "--server-option",
  "--recurse-submodules-path",
]);

/** Global `git` options that take the following token as their value. */
const GIT_GLOBAL_VALUE_FLAGS = new Set([
  "-C",
  "-c",
  "--config-env",
  "--exec-path",
  "--git-dir",
  "--namespace",
  "--super-prefix",
  "--work-tree",
]);

/**
 * The target of every `git clone` in a piece of shell text.
 *
 * A clone names the repository the block operates on. The target is the
 * first token that is not a flag, with flags that take a value skipped
 * along with the value. A bare `git clone` with no target names nothing.
 */
export function gitCloneTargets(text: string): string[] {
  const targets: string[] = [];
  // A backslash at the end of a line continues the command on the next.
  const joined = text.replace(/\\[ \t]*\r?\n/g, " ");
  for (const line of joined.split("\n")) {
    const trimmed = line.trim().replace(/^\$\s+/, "");
    if (!trimmed || trimmed.startsWith("#")) continue;
    for (const segment of commandsIn(trimmed)) {
      const tokens = segment.trim().split(/\s+/).filter(Boolean);
      // A clone may sit behind env assignments or sudo, like the command
      // grammar's own stripping in classifyCommand.
      let index = 0;
      let droppedSudo = false;
      while (index < tokens.length) {
        const token = tokens[index] as string;
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) {
          index++;
          continue;
        }
        if (token === "sudo") {
          droppedSudo = true;
          index++;
          continue;
        }
        if (droppedSudo && token.startsWith("-")) {
          index++;
          continue;
        }
        break;
      }
      if (tokens[index] !== "git") continue;
      // Skip global git options (`git -C parent clone …`) to the subcommand.
      index++;
      let cloning = false;
      for (; index < tokens.length; index++) {
        const token = tokens[index] as string;
        if (token === "clone") {
          cloning = true;
          index++;
          break;
        }
        if (token.startsWith("-")) {
          if (!token.includes("=") && GIT_GLOBAL_VALUE_FLAGS.has(token))
            index++;
          continue;
        }
        break;
      }
      if (!cloning) continue;
      for (; index < tokens.length; index++) {
        const token = tokens[index] as string;
        if (token === "--") continue;
        if (token.startsWith("-")) {
          if (!token.includes("=") && CLONE_VALUE_FLAGS.has(token)) index++;
          continue;
        }
        const target = token
          .replace(/^["'`]+|["'`]+$/g, "")
          .replace(/[)\];,]+$/, "");
        if (target) targets.push(target);
        break;
      }
    }
  }
  return targets;
}

/**
 * The repository a clone target names, or null when it names none.
 *
 * `https://github.com/owner/repo.git`, `git@github.com:owner/repo.git` and
 * `../repo` all name `repo`. The owner is not part of the name: clone
 * instructions are routinely written with a placeholder owner. A
 * placeholder target such as `<repo-url>` names no repository, and a
 * variable or glob names none either.
 */
export function cloneRepositoryName(target: string): string | null {
  const cleaned = target
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\/+$/, "");
  if (!cleaned || /[<>\${}*?]/.test(cleaned)) return null;
  let pathPart = cleaned;
  const scheme = cleaned.indexOf("://");
  if (scheme >= 0) {
    const afterHost = cleaned.slice(scheme + 3);
    const slash = afterHost.indexOf("/");
    if (slash < 0) return null;
    pathPart = afterHost.slice(slash + 1);
  } else if (/^[^/\s]+@[^/\s:]+:/.test(cleaned)) {
    pathPart = cleaned.slice(cleaned.indexOf(":") + 1);
  }
  const last = pathPart.split("/").filter(Boolean).pop() ?? "";
  const name = last.replace(/\.git$/i, "");
  if (!name || /[<>\${}*?]/.test(name)) return null;
  return name;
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
  const command = raw.replace(/^[A-Za-z_][A-Za-z0-9_]*=\S*\s+/, "");
  let fallback: CommandClaim | null = null;
  for (const one of commandsIn(command)) {
    const claim = classifyOne(one, source);
    if (!claim) continue;
    // A group holds several commands. The one that names a script or a target
    // this repository declares is the claim the document makes about it.
    if (PROJECT_TARGET_KINDS.has(claim.kind)) return claim;
    fallback ??= claim;
  }
  return fallback;
}

/**
 * Classify a single command.
 *
 * The command has already been separated from the ones it was grouped with.
 */
function classifyOne(
  raw: string,
  source: "fenced" | "inline",
): CommandClaim | null {
  const command = raw.trim();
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
 * External scope is separate, and narrower than it was: a command in the
 * same fenced block as a clone of another repository is not making a false
 * claim about this repository. The caller applies that scope; this
 * function only answers whether the name resolves here.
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

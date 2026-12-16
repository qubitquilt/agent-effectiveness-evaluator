import fs from "node:fs";
import path from "node:path";
import {
  ARCHIVE_DOC_PATTERN,
  VENDORED_DOC_PREFIXES,
  walkFiles,
} from "./walk.js";
import {
  generatedScriptAssignments,
  isShellScript,
  stripShellHeredocs,
} from "./shell.js";

export interface DocFile {
  /** Absolute path. */
  absolute: string;
  /** Repository-relative path with forward slashes. */
  relative: string;
  lines: number;
  bytes: number;
  text: string;
  /** True for plans, ADRs, retros and audits. */
  archive: boolean;
}

export interface Surface {
  /** Repository-relative directory. */
  relative: string;
  absolute: string;
  /** The manifest that defines the surface. */
  manifest: string;
  hasReadme: boolean;
}

export interface Service {
  kind: "dockerfile" | "compose";
  /** Repository-relative path for a Dockerfile, the service name for compose. */
  name: string;
  absolute: string;
}

export interface CommandTarget {
  kind: "script" | "make" | "just" | "turbo";
  name: string;
  /** Where the target is defined. */
  source: string;
}

/** One place the code reads a configuration variable. */
export interface ConfigVarSite {
  /** Repository-relative file. */
  file: string;
  /** The line the read is on, counted from one. */
  line: number;
  /** The expression the variable appears in. */
  expression: string;
  /** The lines around the read, for evidence. */
  context: string;
  /**
   * The wider block around the read.
   *
   * A default is often a few lines away from the read: the code reads the
   * variable, checks it, and returns the default three lines later. The
   * narrow window stops before that line, and the decision sees a read with
   * no default.
   */
  scope: string;
  /** True when the read happens in test code. */
  testOnly: boolean;
  /** True when this line is the read itself rather than a mention of it. */
  isRead: boolean;
}

/**
 * A value the code falls back to when a variable is not set.
 *
 * The token is what the read site says. The value is what it means: a
 * literal resolves to itself, and an identifier resolves to the constant it
 * names, which is often in another file.
 */
export interface ConfigFallback {
  /** The token after the fallback operator, as written. */
  token: string;
  /** The value the token means, or null when it could not be resolved. */
  value: string | null;
  /** The file the fallback was found in. */
  file: string;
  /** The line the fallback was found on. */
  line: number;
}

export interface ConfigVar {
  name: string;
  /** Repository-relative file that reads it. */
  source: string;
  /** True when the read happens in test code. */
  testOnly: boolean;
  /** Every place the code reads it. */
  sites: ConfigVarSite[];
  /** The values the code falls back to when the variable is not set. */
  fallbacks: ConfigFallback[];
  /**
   * The constant the repository names after this variable.
   *
   * A default is often declared as a constant and applied in another file.
   * `BOOP_DECISION_MODEL` is read with a `null` fallback and the real
   * default is `DEFAULT_DECISION_MODEL`, and the only thing that connects
   * them is the naming convention.
   */
  defaultConstant: ConstantValue | null;
}

export interface RepoModel {
  root: string;
  name: string;
  files: string[];
  docs: DocFile[];
  surfaces: Surface[];
  services: Service[];
  commands: CommandTarget[];
  configVars: ConfigVar[];
  /** The constants the repository declares, and the value each one holds. */
  constants: Map<string, ConstantValue>;
  /** Every script name across every package.json. */
  scriptNames: Set<string>;
  /** The scripts the root package declares. */
  rootScripts: Set<string>;
  /** The scripts each package declares, keyed by the package name. */
  packageScripts: Map<string, Set<string>>;
  /**
   * The name the root package.json declares, when it declares one.
   *
   * A clone instruction names this repository by the name on its remote,
   * which is the package name when the directory was renamed on the way
   * down: `nvr-backup` clones as `scrypted-nvr-backup`.
   */
  rootPackageName: string | null;
  makeTargets: Set<string>;
  justTargets: Set<string>;
  turboTasks: Set<string>;
  /** Dependency names, usable as `bun run <name>`. */
  dependencyBins: Set<string>;
  composeServices: Set<string>;
  /** Files that declare example configuration. */
  envExampleFiles: string[];
  envExampleVars: Set<string>;
  /** Agent entry files at the repository root. */
  agentEntries: string[];
  /** Root README and friends, used as reachability seeds. */
  rootEntries: string[];
  /** Every file name mapped to the paths that carry it. */
  basenameIndex: Map<string, string[]>;
  /** Concatenated documentation text, used for cross-document checks. */
  docText: string;
  counts: {
    files: number;
    docs: number;
    links: number;
    anchors: number;
    pathClaims: number;
    commands: number;
    configVars: number;
    services: number;
    packages: number;
  };
}

const CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".go",
  ".py",
  ".rb",
  ".rs",
  ".java",
  ".kt",
  ".cs",
  ".php",
  ".sh",
  ".bash",
  ".zsh",
  ".sql",
  ".svelte",
  ".vue",
  ".ex",
  ".exs",
  ".scala",
]);

/**
 * Environment variables that are part of the machine, not the application's
 * configuration. Flagging these as missing configuration is noise.
 */
export const AMBIENT_ENV_VARS = new Set([
  "NODE_ENV",
  "HOME",
  "PATH",
  "PWD",
  "OLDPWD",
  "USER",
  "LOGNAME",
  "SHELL",
  "TMPDIR",
  "TEMP",
  "TMP",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TZ",
  "CI",
  "HOSTNAME",
  "TERM",
  "TERM_PROGRAM",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_STATE_HOME",
  "NO_COLOR",
  "FORCE_COLOR",
  "SHLVL",
  "NVM_HOME",
  "NVM_BIN",
  "NODE",
  "GOPATH",
  "GOROOT",
  "GOMODCACHE",
  "GOCACHE",
  "CARGO_HOME",
  "RUSTUP_HOME",
  "JAVA_HOME",
  "VIRTUAL_ENV",
  "PYTHONPATH",
  "PYTHONHOME",
  "npm_execpath",
  "npm_node_execpath",
]);

const ENV_READ_PATTERNS: RegExp[] = [
  /process\.env\.([A-Z][A-Z0-9_]*)/g,
  /process\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
  /os\.Getenv\(["']([A-Z][A-Z0-9_]*)["']\)/g,
  /os\.environ\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
  /os\.environ\.get\(["']([A-Z][A-Z0-9_]*)["']/g,
  /os\.getenv\(["']([A-Z][A-Z0-9_]*)["']/g,
  /ENV\[['"]([A-Z][A-Z0-9_]*)['"]\]/g,
  /ENV\.fetch\(["']([A-Z][A-Z0-9_]*)['"]\)/g,
  // A project-local helper that reads an environment variable with a default,
  // which is the common Go idiom: `getenv("PORT", "8080")`. The argument has to
  // look like an environment variable name, and the lookbehind keeps the
  // `os.Getenv` form from being counted twice.
  /(?<![.\w])getenv\(["']([A-Z][A-Z0-9_]*)["']/g,
  /System\.getenv\(["']([A-Z][A-Z0-9_]*)['"]\)/g,
];

/**
 * The manifests that mark a directory as a surface of its own.
 *
 * A package.json-only model misses every repository that ships Go, Rust,
 * Python or Helm. Those are surfaces, and a probe that never reaches them
 * reports coverage it does not have.
 */
const SURFACE_MANIFESTS = new Set([
  "go.mod",
  "Cargo.toml",
  "pyproject.toml",
  "setup.py",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "Chart.yaml",
]);

/**
 * Directories that hold test data rather than shipped code.
 */
const FIXTURE_PATH =
  /(^|\/)(fixtures?|testdata|__fixtures__|__snapshots__|examples?|samples?|site-packages|dist-packages|vendor|vendored|third_party|3rdparty)(\/|$)/;

const TEST_PATH_PATTERN =
  /(^|[\\/])(__tests__|tests?|spec|e2e|fixtures?)([\\/]|$)|[._-](test|spec)\.[a-z]+$|[._-]test_[a-z0-9]+$|^test_[a-z0-9]+\.go$|_test\.go$/;

/** Whether a line is a comment rather than code. */
function isCommentLine(expression: string): boolean {
  const trimmed = expression.trimStart();
  return (
    trimmed.startsWith("//") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("/*") ||
    trimmed.startsWith("<!--")
  );
}

/**
 * The constants a repository declares, and the value each one holds.
 *
 * A default is often a named constant, and the constant is often in another
 * file from the read. `BOOP_STE_MAX_DRIFT` falls back to
 * `DEFAULT_STE_MAX_DRIFT`, and that constant holds `0`.
 */
export interface ConstantValue {
  /** The name the constant is declared under. */
  name: string;
  value: string;
  file: string;
  line: number;
}

function collectConstants(
  files: string[],
  relative: (file: string) => string,
): Map<string, ConstantValue> {
  const constants = new Map<string, ConstantValue>();
  // The value ends at the closing quote or the last digit. A word boundary
  // after a quoted value would never match, because the quote and the
  // semicolon are both non-word characters.
  const pattern =
    /(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*(?::[^=]+?)?=\s*(?:"([^"]*)"|'([^']*)'|([0-9][0-9_]*(?:\.[0-9]+)?(?:\s*[+\-*]\s*[0-9][0-9_]*(?:\.[0-9]+)?)*)|(true|false|null)|([A-Z][A-Z0-9_]*))/g;
  for (const file of files) {
    if (!CODE_EXTENSIONS.has(path.extname(file))) continue;
    const text = readText(file);
    if (!text) continue;
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const name = match[1] as string;
      if (constants.has(name)) continue;
      const at = text.slice(0, match.index).split("\n").length;
      let value: string;
      if (match[4] !== undefined) {
        value = expressionValue(match[4] as string) ?? "";
      } else if (match[6] !== undefined) {
        // A constant whose value is another constant. It is resolved in a
        // second pass, because the other one may be declared later.
        value = match[6] as string;
      } else {
        value = match[2] ?? match[3] ?? match[5] ?? "";
      }
      // A constant whose value is another constant is resolved in a second
      // pass, because the other one may be declared later in the file.
      constants.set(name, {
        name,
        value,
        file: relative(file),
        line: at,
      });
    }
    // Python module-level constants: `DEFAULT_TRIAL_MESSAGES = 5` at the
    // top of a module. Only unindented assignments count, so locals and
    // class fields (which are settings in their own right, not constants a
    // fallback names) stay out.
    if (path.extname(file) === ".py") {
      const pyPattern =
        /^([A-Z][A-Z0-9_]*)\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)'|([0-9][0-9_]*(?:\.[0-9]+)?)|(True|False|None))\s*(?:#.*)?$/gm;
      let pyMatch: RegExpExecArray | null;
      while ((pyMatch = pyPattern.exec(text)) !== null) {
        const name = pyMatch[1] as string;
        if (constants.has(name)) continue;
        let value: string;
        if (pyMatch[4] !== undefined) {
          value = (pyMatch[4] as string).replace(/_/g, "");
        } else if (pyMatch[5] !== undefined) {
          value =
            pyMatch[5] === "True"
              ? "true"
              : pyMatch[5] === "False"
                ? "false"
                : "null";
        } else {
          value = pyMatch[2] ?? pyMatch[3] ?? "";
        }
        constants.set(name, {
          name,
          value,
          file: relative(file),
          line: text.slice(0, pyMatch.index).split("\n").length,
        });
      }
    }
    // An object constant holds its members by name: `DEFAULT_CHUNK_OPTIONS
    // .maxChangedLinesPerChunk` is the default of a variable, and the object
    // is the only place the value is written.
    for (const member of objectMembers(text)) {
      const name = `${member.owner}.${member.key}`;
      if (constants.has(name)) continue;
      constants.set(name, {
        name,
        value: member.value,
        file: relative(file),
        line: member.line,
      });
    }
  }
  // A constant that names another constant takes that one's value.
  for (const constant of constants.values()) {
    if (constant.value === "") continue;
    const named = constants.get(constant.value);
    if (!named || named === constant) continue;
    constant.value = named.value;
  }
  return constants;
}

/**
 * The value of a constant written as an expression of numbers.
 *
 * A timeout is written `25 * 60 * 1000` and a token cap `100_000`. The
 * expression is evaluated with the arithmetic it contains, and nothing else:
 * a token that is not numbers and operators has no value here.
 */
function expressionValue(expression: string): string | null {
  const cleaned = expression.replace(/_/g, "");
  if (!/^[0-9+*\-.\s]+$/.test(cleaned)) return null;
  try {
    // The expression holds only digits and arithmetic, so this cannot run
    // anything the caller did not write.
    const value = Function(`"use strict";return (${cleaned});`)() as number;
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    return String(value);
  } catch {
    return null;
  }
}

/** One member of an object constant. */
interface ObjectMember {
  owner: string;
  key: string;
  value: string;
  line: number;
}

/**
 * The members of the object constants a file declares.
 *
 * The value of a member is a literal. A member whose value is a name is
 * left out, because resolving it needs the whole repository and this is a
 * per-file pass.
 */
function objectMembers(text: string): ObjectMember[] {
  const members: ObjectMember[] = [];
  const pattern =
    /(?:export\s+)?const\s+([A-Z][A-Z0-9_]*)\s*(?::[^=]+?)?=\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    const owner = match[1] as string;
    const start = match.index + match[0].length;
    const body = text.slice(start, start + 2000);
    const memberPattern =
      /\b([a-zA-Z_][\w]*)\s*:\s*(?:"([^"]*)"|'([^']*)'|([0-9][0-9_]*(?:\.[0-9]+)?)|(true|false|null))\s*,?/g;
    let member: RegExpExecArray | null;
    while ((member = memberPattern.exec(body)) !== null) {
      const value = member[2] ?? member[3] ?? member[4] ?? member[5] ?? "";
      members.push({
        owner,
        key: member[1] as string,
        value,
        line: text.slice(0, start + member.index).split("\n").length,
      });
    }
  }
  return members;
}

/**
 * The value a read falls back to, as written.
 *
 * The fallback is what follows the read: the other side of a `||` or a `??`,
 * or the next argument of a call that takes a default. The token is returned
 * as written, because the caller resolves it.
 */
function fallbackToken(context: string, name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const reference = new RegExp(
    `(?:process\\.env(?:\\.${escaped}|\\[['"]${escaped}['"]\\])|\\benv\\.${escaped}|os\\.Getenv\\(["']${escaped}["']\\)|os\\.getenv\\(["']${escaped}["']|os\\.environ\\.get\\(["']${escaped}["']|(?<![.\\w])getenv\\(["']${escaped}["'])`,
  ).exec(context);
  if (!reference) return null;
  let after = context.slice(reference.index + reference[0].length);
  const text = reference[0] as string;
  // The Go and Python idioms take the default as their second argument.
  // Both quote styles count: Python code writes os.getenv('NAME', '8080')
  // as often as the double-quoted form, and a pattern that only mirrors one
  // style registers the variable with no fallback at all.
  const takesDefault =
    text.startsWith("getenv(") ||
    text.startsWith("getenv('") ||
    text.startsWith('getenv("') ||
    text.startsWith("os.getenv(") ||
    text.startsWith("os.environ.get(");
  if (takesDefault && /^\s*,/.test(after)) {
    return secondArgument(after);
  }
  // The `(os.getenv("NAME") or "fallback")` form: the read's own closing
  // paren sits between the reference and the operator.
  after = after.replace(/^\s*\)/, " ");
  const match =
    /^\s*(?:\|\||\?\?|,|\bor\b)?\s*("[^"]*"|'[^']*'|[^\s,;)]+)/.exec(after);
  if (!match) return null;
  const token = match[1] as string;
  if (token === "," || token === ")" || token === ";") return null;
  // A comparison is not a fallback. `env.X !== "0"` gates a feature, and the
  // value on the other side of the operator is not what the code falls back
  // to.
  if (/^(===|!==|==|!=|>=|<=|>|<)/.test(token)) return null;
  return token;
}

/**
 * The second argument of a call that takes a default, read whole.
 *
 * `os.getenv("NAME", str(DEFAULT_TRIAL_MESSAGES))` nests a call inside the
 * argument, so a token that stops at the first closing paren truncates it.
 * The argument is scanned with a paren depth counter (skipping quoted
 * spans), and a `str(...)` wrapper is unwrapped to the token inside, which
 * the caller resolves as a literal or a constant.
 */
function secondArgument(after: string): string | null {
  let index = after.indexOf(",");
  if (index < 0) return null;
  index++;
  while (index < after.length && /\s/.test(after[index] as string)) index++;
  if (index >= after.length) return null;
  const start = index;
  let depth = 0;
  let quote: string | null = null;
  for (; index < after.length; index++) {
    const ch = after[index] as string;
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") {
      if (depth === 0) break;
      depth--;
    } else if (ch === "," && depth === 0) break;
  }
  let token = after.slice(start, index).trim();
  if (!token) return null;
  const wrapped = /^str\((.*)\)$/s.exec(token);
  if (wrapped) token = (wrapped[1] as string).trim();
  return token || null;
}

function stripQuotes(token: string): string {
  return token.replace(/^["']|["']$/g, "");
}

/**
 * The constant names a project would use for a variable's default.
 *
 * The convention is `DEFAULT_NAME` or `NAME_DEFAULT`. A project that puts a
 * prefix on its variables drops the prefix from the constant's name, so
 * `BOOP_DECISION_MODEL` pairs with `DEFAULT_DECISION_MODEL`.
 */
function constantNamesFor(name: string): string[] {
  const names = [`DEFAULT_${name}`, `${name}_DEFAULT`];
  const prefix = name.split("_")[0] as string;
  const rest = name.slice(prefix.length + 1);
  if (rest.length > 2) {
    names.push(`DEFAULT_${rest}`, `${rest}_DEFAULT`);
  }
  return names;
}

/**
 * The value a helper call falls back to.
 *
 * A call that takes the variable's name is followed by the same fallback
 * operators as any other read: `read("NAME") ?? DEFAULT`.
 */
function helperFallbackToken(expression: string, name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(
    `["']${escaped}["']\\s*\\)\\s*(?:\\|\\||\\?\\?)?\\s*("[^"]*"|'[^']*'|[^\\s,;)]+)`,
  ).exec(expression);
  if (!match) return null;
  const token = match[1] as string;
  if (/^(===|!==|==|!=|>=|<=|>|<)/.test(token)) return null;
  return token;
}

/**
 * The value of a literal, or null when the token names something.
 *
 * A quoted token is a literal. A number, a boolean and null are literals. An
 * identifier is not, and it is resolved through the constants the repository
 * declares.
 */
function literalValue(token: string): string | null {
  if (/^["']/.test(token)) return stripQuotes(token);
  if (/^-?[0-9]+(?:\.[0-9]+)?$/.test(token)) return token;
  if (token === "true" || token === "false" || token === "null") return token;
  // Python writes its booleans capitalised: `os.getenv("X", False)`.
  if (token === "True" || token === "False") return token.toLowerCase();
  return null;
}

/**
 * The names a file uses for the environment map.
 *
 * A project that passes `process.env` around reads its configuration through
 * the parameter it was given. The parameter is typed as the environment, or
 * it is assigned `process.env` directly, and either way the read looks like
 * `env.NAME` rather than `process.env.NAME`.
 *
 * The type is what makes the alias safe. A parameter typed
 * `Record<string, string | undefined>` holds an environment, and a parameter
 * typed `NodeJS.ProcessEnv` holds one too. A parameter typed `Config` does
 * not, and a file with one of those is left alone.
 */
const ENVIRONMENT_TYPES =
  "NodeJS\\.ProcessEnv|Record<string,\\s*string\\s*\\|\\s*undefined(?:\\s*\\|\\s*null)?>|Record<string,\\s*string>|\\{\\s*\\[\\s*(?:key|k)\\s*:\\s*string\\s*\\][^}]*\\}";

function environmentAliases(text: string): string[] {
  const names = new Set<string>();
  const parameter = new RegExp(`(\\w+)\\s*:\\s*(?:${ENVIRONMENT_TYPES})`, "g");
  let match: RegExpExecArray | null;
  while ((match = parameter.exec(text)) !== null) names.add(match[1] as string);
  const binding = /(?:const|let|var)\s+(\w+)\s*=\s*process\.env\b/g;
  while ((match = binding.exec(text)) !== null) names.add(match[1] as string);
  return [...names];
}

/**
 * The environment variables a file reads through a local helper.
 *
 * A project that wraps its environment in a helper reads a variable by name:
 * `read("BOOP_CHUNK_MAX_FILES")`. The helper holds `env?.[name]`, so the
 * read of the variable is invisible to a scan that looks for a literal name
 * next to `process.env`.
 *
 * The helper is found by its shape: a local function whose body reads the
 * environment map through its own parameter. The calls are then read as
 * reads of the name they carry.
 */
function helperReads(
  text: string,
  aliases: string[],
): { name: string; at: number }[] {
  if (aliases.length === 0) return [];
  const aliasGroup = aliases
    .map((alias) => alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const declarations: { helper: string; parameter: string }[] = [];
  const patterns = [
    /(?:const|let|var)\s+(\w+)\s*=\s*\(\s*(\w+)\s*(?::[^)]*)?\)\s*(?::[^=]*)?=>\s*\{/g,
    /function\s+(\w+)\s*\(\s*(\w+)\s*(?::[^)]*)?\)\s*\{/g,
  ];
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const helper = match[1] as string;
      const parameter = match[2] as string;
      const body = text.slice(match.index, match.index + 1200);
      const reads = new RegExp(
        `\\b(?:${aliasGroup})\\??\\.??\\[\\s*${parameter}\\s*\\]`,
      ).test(body);
      if (reads) declarations.push({ helper, parameter });
    }
  }
  if (declarations.length === 0) return [];

  const found: { name: string; at: number }[] = [];
  for (const declaration of declarations) {
    const calls = new RegExp(
      `\\b${declaration.helper}\\s*\\(\\s*["']([A-Z][A-Z0-9_]*)["']`,
      "g",
    );
    calls.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = calls.exec(text)) !== null) {
      found.push({ name: match[1] as string, at: match.index });
    }
  }
  return found;
}

/**
 * The local names a read is carried onward under.
 *
 * A variable is often read into a name and used under that name: the guard
 * that refuses to continue reads `cfg.WebhookSecret`, not
 * `os.Getenv("WEBHOOK_SECRET")`, and it reads `SERVICE_TOKEN`, not
 * `process.env.OPENCHAMBER_SERVICE_TOKEN`. Without the local name the
 * evidence misses the refusal and a required variable reads as an optional
 * one.
 */
function derivedNames(expression: string): string[] {
  const names: string[] = [];
  const binding =
    /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/.exec(
      expression,
    );
  if (binding) names.push(binding[1] as string);
  // A struct field: `WebhookSecret: os.Getenv("WEBHOOK_SECRET"),`. The value
  // has to end the line, so a ternary is not mistaken for a field.
  if (!expression.includes("?")) {
    const field =
      /([A-Za-z_$][\w$]*)\s*:\s*(?:os\.Getenv|process\.env)[^\n]*,?\s*$/.exec(
        expression,
      );
    if (field) names.push(field[1] as string);
  }
  const assignment =
    /^\s*([A-Za-z_$][\w$]*)\s*=\s*(?:os\.Getenv|process\.env)/.exec(expression);
  if (assignment) names.push(assignment[1] as string);
  return [...new Set(names)];
}

/** Whether a line contains a word, without matching it inside another word. */
function containsWord(content: string, word: string): boolean {
  if (word.length < 3) return false;
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`).test(content);
}

/**
 * Whether a piece of code names a failure.
 *
 * It is a ranking signal, not a decision: it says a site is worth showing
 * first because it talks about an exit, a throw, or a missing value.
 */
function namesFailure(context: string): boolean {
  return /\b(exit|throw|panic|fatal|missing|required|refuse)\b/i.test(context);
}

/**
 * Whether a line makes a decision about a value.
 *
 * A comparison, a throw, an exit or a log is a decision. Passing a value
 * along is not.
 */
const DECISION =
  /(!=|==|>=|<=|throw|exit|Fatal|panic|console\.|logger\.|\blog\.|Error)/;

/**
 * The block around a line.
 *
 * The default for a variable is often a few lines away from the read: the
 * code reads the variable, checks it, and returns the default three lines
 * later. It is sometimes further away still, in another statement of the
 * same function. The scope is the enclosing function, found by indentation
 * and by the brackets that close it.
 */
function scopeAround(lines: string[], line: number): string {
  const indent = indentationOf(lines[line - 1] ?? "");
  let from = line - 1;
  while (from > 0) {
    const content = lines[from - 1] ?? "";
    if (content.trim() === "") {
      from--;
      continue;
    }
    if (indentationOf(content) >= indent) {
      from--;
      continue;
    }
    break;
  }
  let balance = 0;
  let opened = false;
  let to = from;
  for (; to < lines.length; to++) {
    balance += bracketDelta(lines[to] ?? "");
    if (balance > 0) opened = true;
    if (opened && balance <= 0) break;
  }
  // A function whose braces never balance inside the file still gets the
  // lines around the read.
  if (!opened) {
    from = Math.max(0, line - 11);
    to = Math.min(lines.length, line + 10);
  }
  return lines.slice(from, to).join("\n");
}

/** How far a line is indented. */
function indentationOf(content: string): number {
  return content.length - content.trimStart().length;
}

/** The lines around a line, for evidence. */
function contextAround(lines: string[], line: number): string {
  const from = Math.max(0, line - 3);
  let to = Math.min(lines.length, line + 2);
  // A statement can run past the window. The window stays open until the
  // brackets balance, because a read whose fallback is on the next line is a
  // different fact from a read with no fallback.
  let balance = 0;
  for (let index = line - 1; index < to; index++) {
    balance += bracketDelta(lines[index] ?? "");
  }
  const limit = Math.min(lines.length, to + 12);
  while (to < limit && balance > 0) {
    balance += bracketDelta(lines[to] ?? "");
    to++;
  }
  // A ternary keeps its default after the branch it guards, so the window
  // follows it two lines further.
  const ternary = /\?[^.?]/;
  for (let extra = 0; extra < 2 && to < limit; extra++) {
    if (!ternary.test(lines.slice(from, to).join("\n"))) break;
    balance += bracketDelta(lines[to] ?? "");
    to++;
  }
  return lines.slice(from, to).join("\n");
}

/** How many brackets a line opens more than it closes. */
function bracketDelta(line: string): number {
  let delta = 0;
  for (const character of line) {
    if (character === "(" || character === "[" || character === "{") delta++;
    else if (character === ")" || character === "]" || character === "}") {
      delta--;
    }
  }
  return delta;
}

const AGENT_ENTRY_NAMES = [
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".cursorrules",
];
const ROOT_DOC_NAMES = [
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  "README.md",
  "CONTRIBUTING.md",
  ".cursorrules",
];

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function isTestPath(relative: string): boolean {
  return TEST_PATH_PATTERN.test(relative);
}

/** Build the repository model. Purely a read of the filesystem. */
export function buildModel(root: string): RepoModel {
  // Normalise once: every comparison below compares absolute paths.
  const repoRoot = path.resolve(root);
  const files = walkFiles(repoRoot);
  const relative = (file: string) =>
    path.relative(repoRoot, file).split(path.sep).join("/");

  const basenameIndex = new Map<string, string[]>();
  for (const file of files) {
    const base = path.basename(file);
    const list = basenameIndex.get(base);
    if (list) list.push(file);
    else basenameIndex.set(base, [file]);
  }

  const docs: DocFile[] = [];
  const surfaces: Surface[] = [];
  const services: Service[] = [];
  const commands: CommandTarget[] = [];
  const configVars: ConfigVar[] = [];
  const scriptNames = new Set<string>();
  const rootScripts = new Set<string>();
  const packageScripts = new Map<string, Set<string>>();
  let rootPackageName: string | null = null;
  const makeTargets = new Set<string>();
  const justTargets = new Set<string>();
  const turboTasks = new Set<string>();
  const dependencyBins = new Set<string>();
  const composeServices = new Set<string>();
  const envExampleFiles: string[] = [];
  const envExampleVars = new Set<string>();
  const agentEntries: string[] = [];
  const rootEntries: string[] = [];

  for (const file of files) {
    const rel = relative(file);
    const base = path.basename(file);
    const dir = path.dirname(file);

    if (
      /\.mdx?$/.test(base) &&
      !VENDORED_DOC_PREFIXES.some((p) => rel.startsWith(p)) &&
      !FIXTURE_PATH.test(rel)
    ) {
      const text = readText(file) ?? "";
      docs.push({
        absolute: file,
        relative: rel,
        lines: text.split("\n").length,
        bytes: Buffer.byteLength(text),
        text,
        archive: ARCHIVE_DOC_PATTERN.test(rel),
      });
    }

    if (base === "package.json") {
      const text = readText(file);
      if (text) {
        try {
          const pkg = JSON.parse(text) as {
            scripts?: Record<string, string>;
            dependencies?: Record<string, string>;
            devDependencies?: Record<string, string>;
            peerDependencies?: Record<string, string>;
          };
          const packageName =
            typeof (pkg as { name?: unknown }).name === "string"
              ? (pkg as { name: string }).name
              : null;
          const scripts = new Set<string>();
          for (const name of Object.keys(pkg.scripts ?? {})) {
            scriptNames.add(name);
            scripts.add(name);
            commands.push({ kind: "script", name, source: rel });
            if (dir === repoRoot) rootScripts.add(name);
          }
          if (packageName) packageScripts.set(packageName, scripts);
          if (dir === repoRoot && packageName) rootPackageName = packageName;
          for (const group of [
            pkg.dependencies,
            pkg.devDependencies,
            pkg.peerDependencies,
          ]) {
            for (const name of Object.keys(group ?? {}))
              dependencyBins.add(name);
          }
        } catch {
          // A package.json that does not parse is not a script surface.
        }
      }
      // A package inside a fixture directory is test data, not a shipped
      // surface. Its README is deliberately absent in some fixtures. A
      // directory holding two manifests is one surface, whichever the walk
      // met first, so the non-package manifest branch below dedupes against
      // this list and this branch dedupes against it in return.
      if (
        dir !== repoRoot &&
        !FIXTURE_PATH.test(rel.replace(/\/package\.json$/, "")) &&
        !surfaces.some((entry) => entry.absolute === dir)
      ) {
        surfaces.push({
          relative: rel.replace(/\/package\.json$/, ""),
          absolute: dir,
          manifest: rel,
          hasReadme: fs.existsSync(path.join(dir, "README.md")),
        });
      }
    }

    // A surface is a unit that builds or runs on its own. A Go module, a
    // Rust crate, a Python package and a Helm chart are surfaces too, and a
    // repository that ships only those is invisible to a package.json-only
    // model.
    if (SURFACE_MANIFESTS.has(base) && dir !== repoRoot) {
      const relative = rel.replace(/\/[^/]+$/, "");
      if (
        !FIXTURE_PATH.test(relative) &&
        !surfaces.some((entry) => entry.absolute === dir)
      ) {
        surfaces.push({
          relative,
          absolute: dir,
          manifest: rel,
          hasReadme: fs.existsSync(path.join(dir, "README.md")),
        });
      }
    }

    if (base === "Makefile" || base === "makefile" || base === "GNUmakefile") {
      const text = readText(file) ?? "";
      for (const match of text.matchAll(
        /^([A-Za-z0-9][A-Za-z0-9_.-]*)\s*:(?!=)/gm,
      )) {
        const name = match[1] as string;
        makeTargets.add(name);
        commands.push({ kind: "make", name, source: rel });
      }
    }

    if (base === "justfile" || base === "Justfile") {
      const text = readText(file) ?? "";
      for (const match of text.matchAll(
        /^([a-zA-Z0-9][a-zA-Z0-9_-]*)\s*(?:\s|$)/gm,
      )) {
        const name = match[1] as string;
        justTargets.add(name);
        commands.push({ kind: "just", name, source: rel });
      }
    }

    if (
      base === "turbo.json" ||
      base === "nx.json" ||
      base === "Taskfile.yml" ||
      base === "Taskfile.yaml"
    ) {
      const text = readText(file) ?? "";
      if (base.endsWith(".json")) {
        try {
          const parsed = JSON.parse(text) as {
            tasks?: Record<string, unknown>;
            pipeline?: Record<string, unknown>;
          };
          for (const name of Object.keys(
            parsed.tasks ?? parsed.pipeline ?? {},
          )) {
            turboTasks.add(name);
            commands.push({ kind: "turbo", name, source: rel });
          }
        } catch {
          // Not a task definition we can read.
        }
      } else {
        for (const match of text.matchAll(
          /^  ([a-zA-Z0-9][a-zA-Z0-9_-]*):/gm,
        )) {
          const name = match[1] as string;
          turboTasks.add(name);
          commands.push({ kind: "turbo", name, source: rel });
        }
      }
    }

    if (
      /^docker-compose(\.\w+)?\.ya?ml$/.test(base) ||
      /^compose(\.\w+)?\.ya?ml$/.test(base)
    ) {
      const text = readText(file) ?? "";
      let inServices = false;
      for (const line of text.split("\n")) {
        if (/^services:\s*$/.test(line)) {
          inServices = true;
          continue;
        }
        if (inServices && /^\S/.test(line)) inServices = false;
        if (!inServices) continue;
        const match = line.match(/^  ([A-Za-z0-9][A-Za-z0-9_.-]*):\s*$/);
        if (!match) continue;
        const name = match[1] as string;
        composeServices.add(name);
        services.push({ kind: "compose", name, absolute: file });
      }
    }

    if (/^Dockerfile(\..*)?$/.test(base)) {
      services.push({ kind: "dockerfile", name: rel, absolute: file });
    }

    if (
      base === ".env.example" ||
      base === ".env.sample" ||
      base === ".env.template"
    ) {
      envExampleFiles.push(file);
      const text = readText(file) ?? "";
      for (const match of text.matchAll(
        /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/gm,
      )) {
        envExampleVars.add(match[1] as string);
      }
    }

    if (dir === repoRoot && AGENT_ENTRY_NAMES.includes(base))
      agentEntries.push(file);
    if (dir === repoRoot && ROOT_DOC_NAMES.includes(base))
      rootEntries.push(file);
  }

  // One entry per variable, not one per read.
  //
  // A variable read in a test and in production code is one variable. Keeping
  // a separate entry for each read meant a variable whose first read sat in a
  // test file was dropped as test code, and the production read went with it.
  const byVarName = new Map<string, ConfigVar>();
  /** The sites that carry a variable onward under a local name. */
  const carriedSites = new WeakSet<ConfigVarSite>();
  /** The local names a variable is carried onward under, by file. */
  const derivedByFile = new Map<
    string,
    { variable: string; local: string }[]
  >();
  /** The constants the repository declares, for resolving a fallback. */
  const constants = collectConstants(files, relative);

  for (const file of files) {
    const extension = path.extname(file);
    if (!CODE_EXTENSIONS.has(extension)) continue;
    const text = readText(file);
    if (!text) continue;
    const rel = relative(file);
    const testOnly = isTestPath(rel);
    // A heredoc body is data the shell writes and never runs, so a read in
    // one is not a read by the repository. The lines stay, so a finding
    // still points at the line the read is on.
    const scanned = isShellScript(extension) ? stripShellHeredocs(text) : text;
    const lines = scanned.split("\n");
    // A project that passes the environment around reads it through the
    // parameter it was given, and the read looks like `env.NAME` rather than
    // `process.env.NAME`. One repository in the calibration set had 827 such
    // reads, and the scanner saw none of them.
    const aliases = environmentAliases(scanned);
    const patterns = [
      ...ENV_READ_PATTERNS,
      ...aliases.map(
        (alias) =>
          new RegExp(`(?<!process\\.)\\b${alias}\\.([A-Z][A-Z0-9_]*)`, "g"),
      ),
    ];
    for (const pattern of patterns) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(scanned)) !== null) {
        const name = match[1] as string;
        if (AMBIENT_ENV_VARS.has(name)) continue;
        if (/^npm_/.test(name)) continue;
        const line = scanned.slice(0, match.index).split("\n").length;
        const expression = (lines[line - 1] ?? "").trim();
        // A comment that shows the idiom is not a read. The tool found this on
        // its own source, where a comment carried `getenv("PORT", "8080")`.
        if (isCommentLine(expression)) continue;
        const site: ConfigVarSite = {
          file: rel,
          line,
          expression,
          context: contextAround(lines, line),
          scope: scopeAround(lines, line),
          testOnly,
          isRead: true,
        };
        const existing = byVarName.get(name);
        if (existing) {
          if (
            existing.sites.some(
              (site) => site.file === rel && site.line === line,
            )
          ) {
            continue;
          }
          existing.sites.push(site);
          existing.testOnly = existing.testOnly && testOnly;
        } else {
          byVarName.set(name, {
            name,
            source: rel,
            testOnly,
            sites: [site],
            fallbacks: [],
            defaultConstant: null,
          });
        }
        // The value the code falls back to when the variable is not set.
        const token = fallbackToken(site.context, name);
        if (token) {
          const constant = constants.get(token);
          const literal = literalValue(token);
          const resolved =
            literal !== null ? literal : constant ? constant.value : null;
          const variable = byVarName.get(name);
          if (variable) {
            const fallback: ConfigFallback = {
              token,
              value: resolved,
              file: constant && !literal ? constant.file : rel,
              line: constant && !literal ? constant.line : line,
            };
            if (
              !variable.fallbacks.some(
                (entry) =>
                  entry.token === fallback.token &&
                  entry.file === fallback.file &&
                  entry.line === fallback.line,
              )
            ) {
              variable.fallbacks.push(fallback);
            }
          }
        }
        for (const local of derivedNames(expression)) {
          const group = derivedByFile.get(rel);
          const entry = { variable: name, local };
          if (group) group.push(entry);
          else derivedByFile.set(rel, [entry]);
        }
      }
    }

    // A variable read through a local helper that takes its name.
    for (const helper of helperReads(text, aliases)) {
      if (AMBIENT_ENV_VARS.has(helper.name)) continue;
      if (/^npm_/.test(helper.name)) continue;
      const line = text.slice(0, helper.at).split("\n").length;
      const expression = (lines[line - 1] ?? "").trim();
      if (isCommentLine(expression)) continue;
      const site: ConfigVarSite = {
        file: rel,
        line,
        expression,
        context: contextAround(lines, line),
        scope: scopeAround(lines, line),
        testOnly,
        isRead: true,
      };
      const existing = byVarName.get(helper.name);
      if (existing) {
        if (existing.sites.some((s) => s.file === rel && s.line === line))
          continue;
        existing.sites.push(site);
        existing.testOnly = existing.testOnly && testOnly;
      } else {
        byVarName.set(helper.name, {
          name: helper.name,
          source: rel,
          testOnly,
          sites: [site],
          fallbacks: [],
          defaultConstant: null,
        });
      }
      // The fallback follows the call: `read("NAME") ?? DEFAULT`.
      const token = helperFallbackToken(expression, helper.name);
      if (!token) continue;
      const constant = constants.get(token);
      const literal = literalValue(token);
      const value =
        literal !== null ? literal : constant ? constant.value : null;
      const variable = byVarName.get(helper.name);
      if (!variable) continue;
      const fallback: ConfigFallback = {
        token,
        value,
        file: constant && literal === null ? constant.file : rel,
        line: constant && literal === null ? constant.line : line,
      };
      if (
        !variable.fallbacks.some(
          (entry) =>
            entry.token === fallback.token &&
            entry.file === fallback.file &&
            entry.line === fallback.line,
        )
      ) {
        variable.fallbacks.push(fallback);
      }
    }

    // A variable assigned inside a template the code writes as a shell
    // script. The generated script is what reads the variable, and this
    // file is where the assignment is written, so the assignment is a read
    // site here and its right-hand side is the fallback, exactly as a
    // `process.env` read's fallback is. A right-hand side that interpolates
    // a constant resolves through the constants the repository declares,
    // as any other fallback token does.
    for (const generated of generatedScriptAssignments(text, extension)) {
      if (AMBIENT_ENV_VARS.has(generated.name)) continue;
      if (/^npm_/.test(generated.name)) continue;
      const line = text.slice(0, generated.at).split("\n").length;
      const expression = (lines[line - 1] ?? "").trim();
      if (isCommentLine(expression)) continue;
      const site: ConfigVarSite = {
        file: rel,
        line,
        expression,
        context: contextAround(lines, line),
        scope: scopeAround(lines, line),
        testOnly,
        isRead: true,
      };
      const existing = byVarName.get(generated.name);
      if (existing) {
        if (existing.sites.some((s) => s.file === rel && s.line === line))
          continue;
        existing.sites.push(site);
        existing.testOnly = existing.testOnly && testOnly;
      } else {
        byVarName.set(generated.name, {
          name: generated.name,
          source: rel,
          testOnly,
          sites: [site],
          fallbacks: [],
          defaultConstant: null,
        });
      }
      let value = generated.value;
      let fallbackFile = rel;
      let fallbackLine = line;
      if (value === null) {
        const constant = constants.get(generated.token);
        if (constant) {
          value = constant.value;
          fallbackFile = constant.file;
          fallbackLine = constant.line;
        }
      }
      const variable = byVarName.get(generated.name);
      if (!variable) continue;
      const fallback: ConfigFallback = {
        token: generated.token,
        value,
        file: fallbackFile,
        line: fallbackLine,
      };
      if (
        !variable.fallbacks.some(
          (entry) =>
            entry.token === fallback.token &&
            entry.file === fallback.file &&
            entry.line === fallback.line,
        )
      ) {
        variable.fallbacks.push(fallback);
      }
    }
  }

  // The guard against a missing variable often lives in a different file from
  // the read, and it reads a struct field rather than the variable. Every
  // line that mentions the variable is evidence too, and without it the
  // decision sees a read with no refusal and cannot tell a required variable
  // from an optional one.
  //
  // The index is built in one pass over the repository, because a variable
  // may be mentioned anywhere.
  const identifier = /\b[A-Z][A-Z0-9_]{2,}\b/g;
  for (const file of files) {
    if (!CODE_EXTENSIONS.has(path.extname(file))) continue;
    const text = readText(file);
    if (!text) continue;
    const rel = relative(file);
    const lines = text.split("\n");
    const derived = derivedByFile.get(rel) ?? [];
    for (let index = 0; index < lines.length; index++) {
      identifier.lastIndex = 0;
      let match: RegExpExecArray | null;
      const line = index + 1;
      const content = lines[index] ?? "";
      while ((match = identifier.exec(content)) !== null) {
        const name = match[0];
        const variable = byVarName.get(name);
        if (!variable) continue;
        if (
          variable.sites.some((site) => site.file === rel && site.line === line)
        ) {
          continue;
        }
        const site: ConfigVarSite = {
          file: rel,
          line,
          expression: content.trim(),
          context: contextAround(lines, line),
          scope: scopeAround(lines, line),
          testOnly: isTestPath(rel),
          isRead: false,
        };
        variable.sites.push(site);
      }

      // The guard that refuses to continue often reads a local name rather
      // than the variable: `cfg.WebhookSecret` in Go, `SERVICE_TOKEN` in
      // TypeScript. Those lines never mention the variable, so the scan above
      // cannot see them.
      //
      // Only a decision about the value counts. A line that merely passes the
      // value along says nothing about whether it is required, and a local
      // name like `bucket` appears in type declarations too.
      for (const entry of derived) {
        const variable = byVarName.get(entry.variable);
        if (!variable) continue;
        if (!containsWord(content, entry.local)) continue;
        if (!DECISION.test(content)) continue;
        if (
          variable.sites.some((site) => site.file === rel && site.line === line)
        ) {
          continue;
        }
        const site: ConfigVarSite = {
          file: rel,
          line,
          expression: content.trim(),
          context: contextAround(lines, line),
          scope: scopeAround(lines, line),
          testOnly: isTestPath(rel),
          isRead: false,
        };
        variable.sites.push(site);
        carriedSites.add(site);
      }
    }
  }

  // The constant the repository names after a variable holds that
  // variable's default. The convention is `DEFAULT_NAME` or `NAME_DEFAULT`,
  // and the prefix a project puts on its variables is dropped from the
  // constant's name.
  for (const variable of byVarName.values()) {
    for (const candidate of constantNamesFor(variable.name)) {
      const constant = constants.get(candidate);
      if (!constant) continue;
      variable.defaultConstant = constant;
      break;
    }
  }

  for (const variable of byVarName.values()) {
    const reads = variable.sites.filter((site) => site.isRead);
    const mentions = variable.sites.filter(
      (site) => !site.isRead && !carriedSites.has(site),
    );
    const carried = variable.sites.filter(
      (site) => !site.isRead && carriedSites.has(site),
    );
    const live = (list: ConfigVarSite[]) => list.filter((s) => !s.testOnly);
    const tests = (list: ConfigVarSite[]) => list.filter((s) => s.testOnly);
    // A carried site that names the failure comes before the rest, because it
    // is the site that answers the question.
    const carriedFirst = [...carried].sort(
      (a, b) =>
        Number(namesFailure(b.context)) - Number(namesFailure(a.context)),
    );
    variable.sites = [
      ...live(reads),
      ...live(carriedFirst),
      ...live(mentions),
      ...tests(reads),
      ...tests(carriedFirst),
      ...tests(mentions),
    ].slice(0, 20);
  }
  configVars.push(...byVarName.values());

  const docText = docs.map((d) => d.text).join("\n");

  return {
    root: repoRoot,
    name: path.basename(repoRoot),
    files,
    docs,
    surfaces,
    services,
    commands,
    configVars,
    constants,
    scriptNames,
    rootScripts,
    packageScripts,
    rootPackageName,
    makeTargets,
    justTargets,
    turboTasks,
    dependencyBins,
    composeServices,
    envExampleFiles,
    envExampleVars,
    agentEntries,
    rootEntries,
    basenameIndex,
    docText,
    counts: {
      files: files.length,
      docs: docs.length,
      links: 0,
      anchors: 0,
      pathClaims: 0,
      commands: commands.length,
      configVars: new Set(
        configVars.filter((v) => !v.testOnly).map((v) => v.name),
      ).size,
      services: services.length,
      packages: surfaces.length,
    },
  };
}

/**
 * The language and layout class of a repository, derived from its model.
 *
 * The calibration set is stratified by this class: a threshold distribution
 * is reported per class before the classes are pooled, so a pooled percentile
 * never averages away a class the pooled line does not describe. The class is
 * read off the manifests the model already found, never assigned by hand.
 *
 * The rules, in order:
 *
 * - A surface under a hidden directory (`.opencode/package.json`) is tool
 *   configuration, not a shipped package, and does not count.
 * - The ecosystem is scored, not decided by list order: each visible surface
 *   votes for its manifest's ecosystem, and a root manifest votes once
 *   (a root stub beside three packages of another ecosystem loses). The
 *   highest score wins; a tie breaks on code files under the tied
 *   ecosystems' own surfaces, counted by extension, so fixtures, tests,
 *   and hidden directories elsewhere in the tree never vote. A lone root
 *   `package.json` therefore still reads as a single TypeScript package.
 * - No surfaces and no root manifest: a shell script at the root, or more
 *   than one shell script anywhere, makes it `shell`; one stray script in a
 *   corner does not. Anything else is `docs-only`.
 * - Surfaces only under `docs/` with no root manifest are a `docs-site`.
 *   A site whose tooling manifest sits at the root is an ordinary package
 *   of its ecosystem instead.
 * - Otherwise the layout is `monorepo` with a workspace signal at the root
 *   (`pnpm-workspace.yaml`, `go.work`, an npm `workspaces` field, a task
 *   runner file), or at least three surfaces, and `single-package` below
 *   that.
 */
export function classifyRepository(model: RepoModel): string {
  const relative = (file: string) =>
    path.relative(model.root, file).split(path.sep).join("/");
  const rootFiles = new Set(
    model.files.map(relative).filter((name) => !name.includes("/")),
  );
  const visibleSurfaces = model.surfaces.filter(
    (surface) =>
      !surface.relative.split("/").some((segment) => segment.startsWith(".")),
  );

  const ecosystemOf = (manifest: string): string | null => {
    const base = manifest.split("/").pop() ?? "";
    if (base === "package.json") return "typescript";
    if (base === "go.mod") return "go";
    if (base === "Cargo.toml") return "rust";
    if (base === "pyproject.toml" || base === "setup.py") return "python";
    if (base === "requirements.txt") return "python";
    if (
      base === "pom.xml" ||
      base === "build.gradle" ||
      base === "build.gradle.kts"
    )
      return "java";
    if (base === "Chart.yaml") return "helm";
    return null;
  };

  const rootManifests = [
    "package.json",
    "go.mod",
    "Cargo.toml",
    "pyproject.toml",
    "setup.py",
    "requirements.txt",
    "pom.xml",
    "build.gradle",
    "build.gradle.kts",
    "Chart.yaml",
  ];
  const rootEcosystems = new Set(
    rootManifests
      .filter((name) => rootFiles.has(name))
      .map(ecosystemOf)
      .filter((name) => name !== null),
  );

  const shellScripts = model.files
    .map(relative)
    .filter((name) => /\.(sh|bash|zsh)$/.test(name));
  const isShell =
    shellScripts.some((name) => !name.includes("/")) ||
    shellScripts.length >= 2;

  if (rootEcosystems.size === 0 && visibleSurfaces.length === 0) {
    return isShell ? "shell" : "docs-only";
  }

  if (
    rootEcosystems.size === 0 &&
    visibleSurfaces.length > 0 &&
    visibleSurfaces.every(
      (surface) =>
        surface.relative === "docs" || surface.relative.startsWith("docs/"),
    )
  ) {
    return "docs-site";
  }

  // Scored, never by list order: surfaces vote, a root manifest votes once.
  // A tie (a Go server beside two TypeScript packages) breaks on code files
  // under the tied ecosystems' own surfaces, so the class follows where the
  // code is rather than whichever manifest the walk met first, and examples
  // or tests elsewhere in the tree cannot flip it.
  const ecosystemExtensions: Record<string, string[]> = {
    typescript: [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"],
    go: [".go"],
    rust: [".rs"],
    python: [".py"],
    java: [".java", ".kt", ".kts"],
    helm: [".yaml", ".yml", ".tpl"],
  };
  const scores = new Map<string, number>();
  for (const surface of visibleSurfaces) {
    const name = ecosystemOf(surface.manifest);
    if (name) scores.set(name, (scores.get(name) ?? 0) + 1);
  }
  for (const name of rootEcosystems) {
    scores.set(name, (scores.get(name) ?? 0) + 1);
  }
  const surfaceFilesOf = (ecosystem: string): number => {
    const extensions = ecosystemExtensions[ecosystem] ?? [];
    const dirs = visibleSurfaces
      .filter((surface) => ecosystemOf(surface.manifest) === ecosystem)
      .map((surface) => `${surface.relative}/`);
    return model.files.filter((file) => {
      const name = relative(file);
      return (
        extensions.includes(path.extname(name)) &&
        dirs.some((dir) => name.startsWith(dir))
      );
    }).length;
  };
  const ecosystem =
    [...scores.keys()].sort(
      (a, b) =>
        (scores.get(b) ?? 0) - (scores.get(a) ?? 0) ||
        surfaceFilesOf(b) - surfaceFilesOf(a) ||
        a.localeCompare(b),
    )[0] ?? "other";

  const hasNpmWorkspaces = ((): boolean => {
    if (!rootFiles.has("package.json")) return false;
    try {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(model.root, "package.json"), "utf8"),
      ) as { workspaces?: unknown };
      if (Array.isArray(pkg.workspaces)) return pkg.workspaces.length > 0;
      const nested = pkg.workspaces as { packages?: unknown } | undefined;
      return Array.isArray(nested?.packages) && nested.packages.length > 0;
    } catch {
      return false;
    }
  })();

  const isMonorepo =
    rootFiles.has("pnpm-workspace.yaml") ||
    rootFiles.has("go.work") ||
    rootFiles.has("turbo.json") ||
    rootFiles.has("nx.json") ||
    hasNpmWorkspaces ||
    visibleSurfaces.length >= 3;

  return isMonorepo ? `${ecosystem}-monorepo` : `${ecosystem}-single-package`;
}

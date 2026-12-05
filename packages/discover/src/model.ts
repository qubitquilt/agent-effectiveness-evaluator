import fs from "node:fs";
import path from "node:path";
import {
  ARCHIVE_DOC_PATTERN,
  VENDORED_DOC_PREFIXES,
  walkFiles,
} from "./walk.js";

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
  /** True when the read happens in test code. */
  testOnly: boolean;
  /** True when this line is the read itself rather than a mention of it. */
  isRead: boolean;
}

export interface ConfigVar {
  name: string;
  /** Repository-relative file that reads it. */
  source: string;
  /** True when the read happens in test code. */
  testOnly: boolean;
  /** Every place the code reads it. */
  sites: ConfigVarSite[];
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
  /** Every script name across every package.json. */
  scriptNames: Set<string>;
  /** The scripts the root package declares. */
  rootScripts: Set<string>;
  /** The scripts each package declares, keyed by the package name. */
  packageScripts: Map<string, Set<string>>;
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
  /os\.environ\.get\(["']([A-Z][A-Z0-9_]*)["']\)/g,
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
      // surface. Its README is deliberately absent in some fixtures.
      if (
        dir !== repoRoot &&
        !FIXTURE_PATH.test(rel.replace(/\/package\.json$/, ""))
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

  for (const file of files) {
    if (!CODE_EXTENSIONS.has(path.extname(file))) continue;
    const text = readText(file);
    if (!text) continue;
    const rel = relative(file);
    const testOnly = isTestPath(rel);
    const lines = text.split("\n");
    for (const pattern of ENV_READ_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        const name = match[1] as string;
        if (AMBIENT_ENV_VARS.has(name)) continue;
        if (/^npm_/.test(name)) continue;
        const line = text.slice(0, match.index).split("\n").length;
        const expression = (lines[line - 1] ?? "").trim();
        // A comment that shows the idiom is not a read. The tool found this on
        // its own source, where a comment carried `getenv("PORT", "8080")`.
        if (isCommentLine(expression)) continue;
        const site: ConfigVarSite = {
          file: rel,
          line,
          expression,
          context: contextAround(lines, line),
          testOnly,
          isRead: true,
        };
        const existing = byVarName.get(name);
        if (existing) {
          existing.sites.push(site);
          existing.testOnly = existing.testOnly && testOnly;
        } else {
          byVarName.set(name, {
            name,
            source: rel,
            testOnly,
            sites: [site],
          });
        }
        for (const local of derivedNames(expression)) {
          const group = derivedByFile.get(rel);
          const entry = { variable: name, local };
          if (group) group.push(entry);
          else derivedByFile.set(rel, [entry]);
        }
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
          testOnly: isTestPath(rel),
          isRead: false,
        };
        variable.sites.push(site);
        carriedSites.add(site);
      }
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
    scriptNames,
    rootScripts,
    packageScripts,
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

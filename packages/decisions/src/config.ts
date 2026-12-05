import type { ConfigVarSite } from "@aee/discover";

/** One configuration variable, with the evidence a decision is made from. */
export interface ConfigCase {
  /** The variable name. */
  name: string;
  /** Every place the code reads it. */
  sites: ConfigVarSite[];
  /** The evidence given to the decision model. */
  state: string;
}

/** How a variable is read. */
export type ReadKind =
  "guard" | "fallback" | "literal" | "assignment" | "plain";

/** The names a continuous integration system sets. */
const CI_PREFIXES = [
  "GITHUB_",
  "CIRCLE",
  "CI_",
  "PR_",
  "JOB_",
  "RUN_",
  "ACTIONS_",
  "BUILD_",
  "VERCEL_",
  "NETLIFY_",
];

/**
 * Where the continuous integration configuration lives.
 *
 * A name with a continuous integration prefix is only a continuous
 * integration variable when the code that reads it is the continuous
 * integration configuration. The same prefix names application credentials:
 * a GitHub App's own identifier and private key.
 */
const CI_PATH =
  /(^|\/)(\.github\/workflows|\.circleci|\.gitlab|\.buildkite|jenkins|azure-pipelines|\.ci)([\\/]|$)/i;

/**
 * Whether a name is one the continuous integration system sets.
 *
 * This is a hint for the report, not a decision. The prefix alone is not
 * proof: a GitHub App's own identifier and private key carry the prefix and
 * are application credentials.
 */
export function isContinuousIntegrationName(name: string): boolean {
  return CI_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/**
 * How a read uses the variable.
 *
 * The kind decides whether the variable is required. A read that falls back to
 * a default is optional. A read compared against a literal gates a feature
 * flag. An assignment is the code writing the variable, not reading it.
 */
export function readKind(site: ConfigVarSite, name: string): ReadKind {
  const form = readForm(site.expression, name);
  if (!form) return "plain";
  // The Go idiom with a default: `getenv("PORT", "8080")`.
  if (form.kind === "getenv") return "fallback";
  const after = form.after;

  // A guard comes before a fallback, because `if (!process.env.X || ...)` is
  // a guard on X and not a default for it.
  if (/^if\s*\(!/.test(site.expression)) return "guard";
  if (/^(\?\?|\|\|)/.test(after)) return "fallback";
  if (/^(===|!==|==|!=)/.test(after)) return "literal";
  if (/^=[^=]/.test(after)) return "assignment";
  // A fallback whose default is on the next line: `process.env.X ? {...} :
  // undefined`. The read alone does not say so, and the context does.
  if (form.kind === "env" && after === "") {
    const tail = contextAfterRead(site, name);
    if (/\?\s*[[{(]/.test(tail) && /:\s*(undefined|null)/.test(tail)) {
      return "fallback";
    }
  }
  return "plain";
}

/**
 * The text after a read inside its own context.
 *
 * The context starts three lines above the read, so the text is taken from
 * the read itself.
 */
function contextAfterRead(site: ConfigVarSite, name: string): string {
  const at = site.context.indexOf(name);
  if (at < 0) return "";
  return site.context.slice(at + name.length);
}

/**
 * The way a read is written, and what follows it.
 *
 * The forms are the ones the scanner finds: `process.env.X`,
 * `process.env["X"]`, `os.Getenv("X")` and `getenv("X", "default")`.
 */
function readForm(
  expression: string,
  name: string,
): { kind: "env" | "os" | "getenv"; after: string } | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const env = new RegExp(
    `process\\.env(?:\\.${escaped}|\\[['"](?:${escaped})['"]\\])`,
  ).exec(expression);
  if (env) {
    return {
      kind: "env",
      after: expression.slice(env.index + env[0].length).trim(),
    };
  }
  const os = new RegExp(`os\\.Getenv\\("${escaped}"\\)`).exec(expression);
  if (os) {
    return {
      kind: "os",
      after: expression.slice(os.index + os[0].length).trim(),
    };
  }
  const go = new RegExp(`(?<![.\\w])getenv\\("${escaped}"\\s*,`).exec(
    expression,
  );
  if (go) return { kind: "getenv", after: expression.slice(go.index) };
  return null;
}

/**
 * Whether the code refuses to continue without the variable.
 *
 * The forms are the ones a refusal takes in practice: an exit, a throw, a
 * panic, a fatal log. Go writes `os.Exit(1)`, and a rule that only knew the
 * JavaScript spelling ranked the decisive site last, which is how the
 * evidence ended up showing a read with no refusal.
 */
export function refusesWithout(site: ConfigVarSite): boolean {
  return /\b(process\.exit|os\.Exit|exit\s*\(|throw\s+new|throw\s+Error|panic\s*\(|log\.Fatal|logger\.Fatal)/.test(
    site.context,
  );
}

/**
 * Whether the code reports that the work failed.
 *
 * A rejection is a failure the repository owns: the request comes back with
 * an error status, and the work does not happen.
 */
export function rejectsWork(site: ConfigVarSite): boolean {
  return /\b(status\(4|status\(5|,\s*4\d\d\s*[,)]|,\s*5\d\d\s*[,)])/.test(
    site.context,
  );
}

/**
 * Whether the code warns and carries on.
 *
 * This is the shape that separates an optional variable from a required one:
 * the code notices the value is missing, says so, and keeps working.
 */
export function warnsAndCarriesOn(site: ConfigVarSite): boolean {
  if (refusesWithout(site) || rejectsWork(site)) return false;
  return /\b(console\.(warn|error)|log(ger)?\.(warn|error))\b/.test(
    site.context,
  );
}

/** The baseline's answer for one configuration variable. */
export interface ConfigVerdict {
  /** The probability that the variable is required. */
  probability: number;
  /** Why the baseline decided. */
  reason: string;
}

/**
 * The deterministic answer to "is this variable required".
 *
 * This is not a strawman. It reads the same expression the decision model
 * reads, and it is right about the majority of variables: a fallback makes a
 * variable optional, a literal comparison gates a feature flag, and a guard
 * that exits or throws makes it required.
 */
export function baselineConfigRequirement(
  cases: ConfigCase[],
): ConfigVerdict[] {
  return cases.map((entry) => {
    const live = entry.sites.filter((site) => !site.testOnly);
    if (live.length === 0) {
      return { probability: 0.05, reason: "read only in test code" };
    }
    const kinds = live.map((site) => readKind(site, entry.name));
    const reads = live.filter((site) => site.isRead);
    const readKinds =
      reads.length > 0
        ? reads.map((site) => readKind(site, entry.name))
        : kinds;
    if (readKinds.every((kind) => kind === "fallback")) {
      return {
        probability: 0.05,
        reason: "every read falls back to a default",
      };
    }
    if (readKinds.every((kind) => kind === "literal")) {
      return {
        probability: 0.1,
        reason: "every read compares against a literal",
      };
    }
    if (readKinds.every((kind) => kind === "assignment")) {
      return {
        probability: 0.1,
        reason: "the code writes the variable rather than reading it",
      };
    }
    // A name that looks like a continuous integration variable is only one
    // when the code that reads it lives in the continuous integration
    // configuration. The GitHub App's own GITHUB_APP_ID is an application
    // credential that a receiver cannot start without, and the old rule
    // called it optional.
    if (
      CI_PREFIXES.some((prefix) => entry.name.startsWith(prefix)) &&
      live.every((site) => CI_PATH.test(site.file))
    ) {
      return {
        probability: 0.05,
        reason: "set by the continuous integration system",
      };
    }
    const refusal = live.find(
      (site) => refusesWithout(site) && site.context.includes(entry.name),
    );
    if (refusal) {
      return {
        probability: 0.95,
        reason: `the process refuses to continue without it (${refusal.file}:${refusal.line})`,
      };
    }
    const rejection = live.find((site) => rejectsWork(site));
    if (rejection) {
      return {
        probability: 0.9,
        reason: `the work is rejected without it (${rejection.file}:${rejection.line})`,
      };
    }
    const carried = live.find((site) => refusesWithout(site));
    if (carried) {
      return {
        probability: 0.9,
        reason: `the code refuses to continue without it (${carried.file}:${carried.line})`,
      };
    }
    if (readKinds.some((kind) => kind === "guard")) {
      return {
        probability: 0.4,
        reason: "read behind a guard with no visible refusal",
      };
    }
    return {
      probability: 0.5,
      reason: "read without a visible guard or fallback",
    };
  });
}

/**
 * Whether the code names the variable as missing.
 *
 * A site that lists the variable as required, or that reports it as missing,
 * answers the question. It is not a refusal on its own, but it is the site
 * that says the variable was expected.
 */
export function namesRequirement(site: ConfigVarSite): boolean {
  return /\b(required|missing|not set|unset|not configured)\b/i.test(
    site.context,
  );
}

/**
 * The evidence a decision model is given for one configuration variable.
 *
 * Six rules, each of them measured rather than guessed.
 *
 * The test code is left out. The decision is whether the application runs
 * without the variable, and a test that asserts the variable is set says
 * nothing about that.
 *
 * The build output is left out. A committed bundle is the compiled form of a
 * source file that is in the repository anyway, and its single line is
 * thousands of characters long. One repository's evidence was a minified
 * bundle until this rule existed, and the decision could not see the source
 * beside it.
 *
 * The same context is not shown twice. Two sites three lines apart carry the
 * same text, and the second one says nothing the first did not.
 *
 * The site that refuses to continue comes first. A variable read in one place
 * and refused in another is the common shape, and the refusal is the answer.
 *
 * The site that names the variable as required comes next. A route that
 * lists the variables it needs and answers with the missing names is the
 * answer, and it was not shown at all until this rule existed.
 *
 * The first site is not the only site. Taking one site picked whichever read
 * the file walk reached first, which was a test file's assertion rather than
 * the server's startup guard.
 */
export function configEvidence(entry: ConfigCase): string {
  const live = entry.sites.filter((site) => !site.testOnly);
  const sites = live.length > 0 ? live : entry.sites;
  const usable = sites.filter((site) => !isBuildOutput(site));
  const ranked = [...usable].sort((a, b) => evidenceRank(b) - evidenceRank(a));
  const shown: ConfigVarSite[] = [];
  const seen = new Set<string>();
  for (const site of ranked) {
    const key = site.context.replace(/\s+/g, " ").trim();
    if (seen.has(key)) continue;
    seen.add(key);
    shown.push(site);
    if (shown.length === 4) break;
  }
  const lines: string[] = [];
  for (const site of shown) {
    lines.push(`File ${site.file}, line ${site.line}:`);
    lines.push(site.context);
    lines.push("");
  }
  if (ranked.length > shown.length) {
    lines.push(`And ${ranked.length - shown.length} more places it appears.`);
  }
  return lines.join("\n");
}

/**
 * How decisive a site is.
 *
 * A refusal is the answer. A site that names the variable as required or
 * missing is next. Everything else is context.
 */
function evidenceRank(site: ConfigVarSite): number {
  if (refusesWithout(site) || rejectsWork(site)) return 3;
  if (namesRequirement(site)) return 2;
  return 0;
}

/**
 * Whether a site comes from a build output rather than a source file.
 *
 * A minified bundle puts a whole program on one line. The line length says
 * so without needing to know the build tool.
 */
function isBuildOutput(site: ConfigVarSite): boolean {
  return site.expression.length > 300;
}

/**
 * The question a decision model is asked about a configuration variable.
 *
 * The wording is the labelling standard, so the two cannot drift apart. One
 * means the work does not happen without the variable: the code throws,
 * exits, rejects the request, or reports that the work failed. Zero means the
 * work still happens: the code falls back to a default, it warns, or the
 * variable only changes an optional behaviour.
 */
export const CONFIG_REQUIREMENT_QUESTION = {
  type: "noul" as const,
  instructions:
    "Is this environment variable required for the work the repository does to succeed? Answer true when, without it, the work fails or does not happen. Answer false when the work still happens without it.",
  criteria: {
    true: "Without it the work does not happen: the code throws or exits, the request is rejected, or the code reports that the operation failed",
    false:
      "Without it the work still happens: the code falls back to a default, it warns and keeps working, or the variable only changes an optional behaviour",
  },
};

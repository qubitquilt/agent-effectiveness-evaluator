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
 * How a read uses the variable.
 *
 * The kind decides whether the variable is required. A read that falls back to
 * a default is optional. A read compared against a literal gates a feature
 * flag. An assignment is the code writing the variable, not reading it.
 */
export function readKind(site: ConfigVarSite, name: string): ReadKind {
  const expression = site.expression;
  const reference = new RegExp(
    `process\\.env(?:\\.${name}|\\[['"](?:${name})['"]\\])`,
  );
  const match = reference.exec(expression);
  if (!match) return "plain";
  const after = expression.slice(match.index + match[0].length).trim();

  if (/^(\?\?|\|\|)/.test(after)) return "fallback";
  if (/^(===|!==|==|!=)/.test(after)) return "literal";
  if (/^=[^=]/.test(after)) return "assignment";
  if (/^if\s*\(!/.test(expression)) return "guard";
  return "plain";
}

/** Whether the code refuses to continue without the variable. */
function refusesWithout(site: ConfigVarSite): boolean {
  return /\b(process\.exit|throw\s+new|throw\s+Error|exit\s*\()/.test(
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
    if (kinds.every((kind) => kind === "fallback")) {
      return {
        probability: 0.05,
        reason: "every read falls back to a default",
      };
    }
    if (kinds.every((kind) => kind === "literal")) {
      return {
        probability: 0.1,
        reason: "every read compares against a literal",
      };
    }
    if (kinds.every((kind) => kind === "assignment")) {
      return {
        probability: 0.1,
        reason: "the code writes the variable rather than reading it",
      };
    }
    if (CI_PREFIXES.some((prefix) => entry.name.startsWith(prefix))) {
      return {
        probability: 0.05,
        reason: "set by the continuous integration system",
      };
    }
    const guard = live.find(
      (site, index) => kinds[index] === "guard" && refusesWithout(site),
    );
    if (guard) {
      return {
        probability: 0.95,
        reason: `the process refuses to continue without it (${guard.file}:${guard.line})`,
      };
    }
    if (live.some((site, index) => kinds[index] === "guard")) {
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
 * The evidence a decision model is given for one configuration variable.
 *
 * Three rules, each of them measured rather than guessed.
 *
 * The test code is left out. The decision is whether the application runs
 * without the variable, and a test that asserts the variable is set says
 * nothing about that.
 *
 * The site that refuses to continue comes first. A variable read in one place
 * and refused in another is the common shape, and the refusal is the answer.
 *
 * The first site is not the only site. Taking one site picked whichever read
 * the file walk reached first, which was a test file's assertion rather than
 * the server's startup guard.
 */
export function configEvidence(entry: ConfigCase): string {
  const live = entry.sites.filter((site) => !site.testOnly);
  const sites = live.length > 0 ? live : entry.sites;
  const ranked = [...sites].sort(
    (a, b) => Number(refusesWithout(b)) - Number(refusesWithout(a)),
  );
  const shown = ranked.slice(0, 4);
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

/** The question a decision model is asked about a configuration variable. */
export const CONFIG_REQUIREMENT_QUESTION = {
  type: "noul" as const,
  instructions:
    "Is this environment variable unconditionally required for the application to run? Answer true only when the application cannot start at all without it.",
  criteria: {
    true: "The application cannot start at all without this variable; it exits or throws before it serves anything",
    false:
      "The application starts without it, falls back to a default, the variable only changes optional behaviour, or it is required on some paths and not others",
  },
};

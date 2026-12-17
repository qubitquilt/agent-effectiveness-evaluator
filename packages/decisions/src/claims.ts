import type {
  ConfigFallback,
  ConfigVarSite,
  ConstantValue,
} from "@aee/discover";
import {
  baselineConfigRequirement,
  rejectsWork,
  refusesWithout,
} from "./config.js";

/**
 * The claim truth decision.
 *
 * A document says something about the code, and the question is whether the
 * code agrees. The static tier checks the claims it can verify by reading the
 * tree. This one is for the claims the code answers with a value rather than
 * with a name: the documentation says the default is `2`, and the code says
 * `2` or does not.
 *
 * Two kinds of claim are checked. A default claim says what a variable is
 * when it is unset. An optional claim says the variable may be left unset, and
 * the config-requirement decision already answers whether the code can run
 * without it, so the two tiers check each other and no new question is asked.
 */
export type ClaimKind = "env-default" | "env-optional";

/** One claim, with the code that is about to be checked against it. */
export interface ClaimCase {
  /** The identifier of the claim. */
  id: string;
  kind: ClaimKind;
  /** The configuration variable the claim is about. */
  variable: string;
  /** The value the document says the variable defaults to. */
  value: string;
  /** The sentence the claim is in. */
  text: string;
  /** The document the claim is in. */
  file: string;
  /** The line the claim is on. */
  line: number;
  /** Every place the code reads the variable. */
  sites: ConfigVarSite[];
  /** The values the code falls back to. */
  fallbacks: ConfigFallback[];
  /** The constants the repository declares. */
  constants: Map<string, ConstantValue>;
  /** The constant the repository names after this variable. */
  defaultConstant: ConstantValue | null;
}

/** The baseline's answer for one claim. */
export interface ClaimVerdict {
  /** The probability that the claim is true. */
  probability: number;
  /** Why the baseline decided. */
  reason: string;
}

/**
 * The question a decision model is asked about a claim.
 *
 * The wording is the labelling standard, so the two cannot drift apart.
 */
export const CLAIM_TRUTH_QUESTION = {
  type: "noul" as const,
  instructions:
    "Does the code agree with this documentation claim? Answer true when the code supports the claim as written, and false when the code says something different.",
  criteria: {
    true: "The code supports the claim: the value the code uses when the variable is not set is the value the document names, or the code treats the variable as set unless it is 0 or false and the document names the set value",
    false:
      "The code contradicts the claim: it uses a different value, it has no such default, or it does not read the variable at all",
  },
};

/**
 * Whether two values are the same value.
 *
 * The comparison is exact after normalising the case and the quotes. A
 * document that says `1` and code that says `true` are the same value to a
 * reader and the same fact to a person setting the variable, so the
 * comparison knows about that pair. It does not guess further: `2` and `two`
 * are not the same value.
 */
function sameValue(left: string, right: string, variable: string): boolean {
  const a = left
    .trim()
    .toLowerCase()
    .replace(/^["']|["']$/g, "");
  const b = right
    .trim()
    .toLowerCase()
    .replace(/^["']|["']$/g, "");
  if (a === b) return true;

  const numbers = compareNumbers(a, b, variable);
  if (numbers !== null) return numbers;

  const truthy = new Set(["1", "true", "yes", "on", "enabled"]);
  const falsy = new Set(["0", "false", "no", "off", "disabled"]);
  if (truthy.has(a) && truthy.has(b)) return true;
  if (falsy.has(a) && falsy.has(b)) return true;
  return false;
}

/** The unit a variable's name says the code uses. */
function codeUnit(variable: string): string | null {
  if (/_MS$/.test(variable)) return "ms";
  if (/_(SECONDS|SEC|S)$/.test(variable)) return "s";
  if (/_(MINUTES|MIN|M)$/.test(variable)) return "min";
  if (/_(HOURS|HR|H)$/.test(variable)) return "h";
  return null;
}

/** The unit a variable's name declares, in words. */
function declaredUnit(variable: string): string | null {
  const unit = codeUnit(variable);
  if (unit === "ms") return "milliseconds";
  if (unit === "s") return "seconds";
  if (unit === "min") return "minutes";
  if (unit === "h") return "hours";
  return null;
}

/** The resolved fallback a site carries, when the claim holds one. */
function fallbackAt(
  site: { file: string; line: number },
  entry: ClaimCase,
): string | null {
  const fallback = entry.fallbacks.find(
    (candidate) => candidate.file === site.file && candidate.line === site.line,
  );
  return fallback?.value ?? null;
}

/** The milliseconds in a unit. */
const UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  min: 60_000,
  h: 3_600_000,
};

/**
 * Compare two numbers, converting a unit when the variable's name says one.
 *
 * Returns null when either side is not a number, so the caller can try the
 * other rules.
 */
function compareNumbers(
  left: string,
  right: string,
  variable: string,
): boolean | null {
  const a = parseNumber(left);
  const b = parseNumber(right);
  if (a === null || b === null) return null;
  if (a.value === b.value) return true;

  // A byte unit converts against the raw number the code holds, because the
  // code holds bytes.
  const aBytes = a.unit ? UNIT_BYTES[a.unit] : undefined;
  const bBytes = b.unit ? UNIT_BYTES[b.unit] : undefined;
  if (aBytes !== undefined) return a.value * aBytes === b.value;
  if (bBytes !== undefined) return a.value === b.value * bBytes;

  const unit = codeUnit(variable);
  if (!unit) return false;
  const from = a.unit ? (UNIT_MS[a.unit] ?? null) : null;
  const to = b.unit ? (UNIT_MS[b.unit] ?? null) : null;
  // A number with no unit is in the unit the variable's name declares.
  if (from !== null && to !== null) {
    return (a.value * from) / to === b.value;
  }
  if (from !== null && to === null) {
    return a.value * from === b.value;
  }
  if (from === null && to !== null) {
    return a.value === b.value * to;
  }
  return false;
}

/** A number and the unit it was written with. */
function parseNumber(
  text: string,
): { value: number; unit: string | null } | null {
  const match =
    /^([0-9]+(?:\.[0-9]+)?)(?:\s*(mib|gib|kib|mb|gb|kb|milliseconds?|msecs?|ms|seconds?|secs?|minutes?|mins?|min|hours?|hrs?|hr|h|m|k))?$/.exec(
      text,
    );
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  return { value, unit: normaliseUnit(match[2]) };
}

/**
 * The unit a word names.
 *
 * The case matters: `M` is a megabyte and `m` is a minute. A document that
 * says "default 100 MiB" and code that says `100 * 1024 * 1024` state the
 * same value, and reading the unit as minutes made the two look different.
 */
function normaliseUnit(word: string | undefined): string | null {
  if (!word) return null;
  const unit = word.toLowerCase();
  if (unit.startsWith("ms") || unit.startsWith("milli")) return "ms";
  // The byte units are three letters. `min` starts with `mi` and is a minute,
  // and reading it as a mebibyte made a fifteen minute timeout look like a
  // fifteen megabyte one.
  if (unit === "mib" || unit === "gib" || unit === "kib") {
    return unit === "mib" ? "MiB" : unit === "gib" ? "GiB" : "KiB";
  }
  if (unit === "mb" || unit === "gb" || unit === "kb") {
    return unit.toUpperCase();
  }
  if (unit === "m") return word === word.toUpperCase() ? "MB" : "min";
  if (unit.startsWith("min")) return "min";
  if (unit.startsWith("s")) return "s";
  if (unit.startsWith("h")) return "h";
  if (unit === "k") return "KB";
  return null;
}

/** How many bytes a byte unit holds. */
const UNIT_BYTES: Record<string, number> = {
  KB: 1024,
  MB: 1024 * 1024,
  GB: 1024 * 1024 * 1024,
  KiB: 1024,
  MiB: 1024 * 1024,
  GiB: 1024 * 1024 * 1024,
};

/** One value the code resolves for a variable, and where it is written. */
export interface ResolvedCodeValue {
  value: string;
  file: string;
  line: number;
}

/** Every resolved value for a claim: its fallbacks, plus its default constant. */
function resolvedValues(
  entry: ClaimCase,
): (ResolvedCodeValue & { token: string })[] {
  return [
    ...entry.fallbacks
      .filter((fallback) => fallback.value !== null)
      .map((fallback) => ({
        token: fallback.token,
        value: fallback.value as string,
        file: fallback.file,
        line: fallback.line,
      })),
    ...(entry.defaultConstant
      ? [
          {
            token: entry.defaultConstant.name,
            value: entry.defaultConstant.value,
            file: entry.defaultConstant.file,
            line: entry.defaultConstant.line,
          },
        ]
      : []),
  ];
}

/**
 * The code's answer to an optional claim, from the config-requirement
 * decision's own baseline.
 *
 * This is not a second rule written for claims. The document says the
 * variable is optional, and the decision that already answers whether the
 * code can run without it says whether that is true. The two tiers check each
 * other with no new model question.
 */
export interface ClaimedRequirement {
  /** The probability that the code cannot run without the variable. */
  probability: number;
  /** Whether that probability is decisive. Exactly one half is unsettled. */
  settled: boolean;
  /** Whether the code is required, when the answer is settled. */
  required: boolean;
  /** Why the baseline decided. */
  reason: string;
  /** The site the answer rests on. */
  file: string | null;
  line: number | null;
}

/** The site the requirement answer rests on. */
function requirementSite(
  entry: ClaimCase,
  required: boolean,
): ConfigVarSite | null {
  const live = entry.sites.filter((site) => !site.testOnly);
  if (live.length === 0) return null;
  if (!required) return live[0] ?? null;
  return (
    live.find(
      (site) => refusesWithout(site) && site.context.includes(entry.variable),
    ) ??
    live.find((site) => rejectsWork(site)) ??
    live.find((site) => refusesWithout(site)) ??
    live[0] ??
    null
  );
}

/** The requirement verdict for an optional claim. */
export function requirementForClaim(entry: ClaimCase): ClaimedRequirement {
  const verdict = baselineConfigRequirement([
    { name: entry.variable, sites: entry.sites, state: "" },
  ])[0] ?? { probability: 0.5, reason: "" };
  const settled = verdict.probability !== 0.5;
  const required = verdict.probability > 0.5;
  const site = settled ? requirementSite(entry, required) : null;
  return {
    probability: verdict.probability,
    settled,
    required,
    reason: verdict.reason,
    file: site?.file ?? null,
    line: site?.line ?? null,
  };
}

/**
 * The one code value a claim verdict is about, and where it is written.
 *
 * The selection is the baseline's, so the value an artifact publishes can
 * never disagree with the verdict beside it. A resolved value that matches
 * the documented value wins, wherever it sits among the fallbacks. Failing
 * that, a single distinct resolved value is the code value. Anything else
 * has no single code value: no live read, no resolved value, or several
 * distinct values, which is the unsettled case the baseline answers 0.5.
 * Presenting the first fallback there would name a value the verdict does
 * not stand behind.
 *
 * An optional claim is answered by the requirement baseline instead: the
 * code value is `required` or `optional`, at the site the answer rests on,
 * and null when the requirement is unsettled.
 */
export function codeValueForClaim(entry: ClaimCase): ResolvedCodeValue | null {
  if (entry.kind === "env-optional") {
    const requirement = requirementForClaim(entry);
    if (
      !requirement.settled ||
      requirement.file === null ||
      requirement.line === null
    ) {
      return null;
    }
    return {
      value: requirement.required ? "required" : "optional",
      file: requirement.file,
      line: requirement.line,
    };
  }
  const live = entry.sites.filter((site) => !site.testOnly);
  if (live.length === 0) return null;
  const resolved = resolvedValues(entry);
  const match = resolved.find((fallback) =>
    sameValue(fallback.value, entry.value, entry.variable),
  );
  if (match) {
    return { value: match.value, file: match.file, line: match.line };
  }
  const distinct = [...new Set(resolved.map((fallback) => fallback.value))];
  if (distinct.length !== 1) return null;
  const only = resolved.find(
    (fallback) => fallback.value === distinct[0],
  ) as ResolvedCodeValue;
  return { value: only.value, file: only.file, line: only.line };
}

/**
 * The deterministic answer to "does the code agree with this claim".
 *
 * It is not a strawman. It reads the same fallbacks the decision model reads,
 * and it resolves the constants, so it knows that the default of
 * `BOOP_META_REVIEW_PASSES` is the number `2` even though the read site
 * names a constant and the constant is in another file.
 *
 * It cannot tell which default a document refers to when the code has more
 * than one, and it cannot tell that a comparison against a literal is an
 * effective default. Those are the cases the decision model is for.
 */
export function baselineClaimTruth(cases: ClaimCase[]): ClaimVerdict[] {
  return cases.map((entry) => {
    if (entry.kind === "env-optional") {
      const requirement = requirementForClaim(entry);
      // The claim is "optional", so the probability that the claim is true is
      // the complement of the probability that the code requires it. An
      // unsettled requirement stays unsettled: it is not evidence either way.
      if (!requirement.settled) {
        return {
          probability: 0.5,
          reason: `the code's requirement is unsettled: ${requirement.reason}`,
        };
      }
      return {
        probability: Number((1 - requirement.probability).toFixed(2)),
        reason: requirement.required
          ? `the code cannot run without it: ${requirement.reason}`
          : `the code runs without it: ${requirement.reason}`,
      };
    }
    const live = entry.sites.filter((site) => !site.testOnly);
    if (live.length === 0) {
      return {
        probability: 0.05,
        reason: "the code does not read the variable",
      };
    }
    const resolved = resolvedValues(entry);
    if (resolved.length === 0) {
      return {
        probability: 0.5,
        reason: "the code has no visible default for the variable",
      };
    }
    const match = resolved.find((fallback) =>
      sameValue(fallback.value as string, entry.value, entry.variable),
    );
    if (match) {
      return {
        probability: 0.95,
        reason: `the code falls back to ${match.value} (${match.file}:${match.line})`,
      };
    }
    const distinct = [...new Set(resolved.map((fallback) => fallback.value))];
    if (distinct.length > 1) {
      return {
        probability: 0.5,
        reason: `the code has more than one default (${distinct.join(", ")})`,
      };
    }
    return {
      probability: 0.05,
      reason: `the code falls back to ${distinct[0]}`,
    };
  });
}

/**
 * The evidence a decision model is given for one claim.
 *
 * The claim comes first, because the question is about the claim. Then the
 * code that reads the variable, then the values the code falls back to, and
 * then the constants the code names near the variable.
 *
 * The constants matter because a default is often applied in another file.
 * `BOOP_DECISION_MODEL` is read with a `null` fallback in the configuration
 * and the real default lives in a constant in the decisions module, and the
 * only line that connects them names the constant.
 */
export function claimEvidence(entry: ClaimCase): string {
  const lines: string[] = [];
  lines.push(`The documentation says:`);
  lines.push(`${entry.file}, line ${entry.line}:`);
  lines.push(entry.text);
  lines.push("");

  const live = entry.sites.filter((site) => !site.testOnly);
  const sites = live.length > 0 ? live : entry.sites;

  // The resolved defaults come first. A claim is a value, and the values the
  // code uses are the answer's ingredients. The sites follow, so the model
  // can see where each one came from.
  const resolved = entry.fallbacks.filter(
    (fallback) => fallback.value !== null,
  );
  const counts = new Map<string, number>();
  for (const fallback of resolved) {
    const value = fallback.value as string;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  if (counts.size > 0) {
    lines.push(`The code falls back to:`);
    for (const [value, count] of [...counts].sort((a, b) => b[1] - a[1])) {
      lines.push(`${value} (${count} ${count === 1 ? "place" : "places"})`);
    }
    lines.push("");
  } else {
    lines.push(
      `The code has no default the scanner could resolve for ${entry.variable}.`,
    );
    lines.push("");
  }

  // The site whose fallback the code uses most often comes first. A variable
  // with two defaults in a repository has more than one place that matters,
  // and the one that appears most often is the effective default.
  const ranked = [...sites].sort(
    (a, b) =>
      (counts.get(fallbackAt(b, entry) ?? "") ?? 0) -
      (counts.get(fallbackAt(a, entry) ?? "") ?? 0),
  );
  lines.push(`The code reads ${entry.variable} here:`);
  for (const site of ranked.slice(0, 5)) {
    lines.push(`${site.file}, line ${site.line}:`);
    lines.push(site.scope);
    lines.push("");
  }

  const unit = declaredUnit(entry.variable);
  if (unit) {
    lines.push(
      `The name ${entry.variable} says the code holds this value in ${unit}.`,
    );
    lines.push("");
  }

  const named = entry.fallbacks
    .filter((fallback) => fallback.value !== null)
    .slice(0, 6);
  if (named.length > 0) {
    lines.push(`Where those defaults are written:`);
    for (const fallback of named) {
      lines.push(
        `${fallback.value} (written as ${fallback.token}, at ${fallback.file}:${fallback.line})`,
      );
    }
    lines.push("");
  }

  if (entry.defaultConstant) {
    lines.push(
      `The code declares ${entry.defaultConstant.name} = ${entry.defaultConstant.value} (at ${entry.defaultConstant.file}:${entry.defaultConstant.line}), and that is the name it gives the default of ${entry.variable}.`,
    );
    lines.push("");
  }

  const constants = constantsNear(entry);
  if (constants.length > 0) {
    lines.push(`The code names these constants near ${entry.variable}:`);
    for (const constant of constants.slice(0, 6)) {
      lines.push(
        `${constant.name} = ${constant.value} (at ${constant.file}:${constant.line})`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

/**
 * The constants the code names near the variable, with their values.
 *
 * A constant that the code names next to the variable is often the default
 * the variable falls back to, and it is often in another file from the read.
 */
function constantsNear(
  entry: ClaimCase,
): { name: string; value: string; file: string; line: number }[] {
  const found = new Map<string, ConstantValue>();
  for (const site of entry.sites.slice(0, 6)) {
    for (const name of site.scope.match(/\b[A-Z][A-Z0-9_]{2,}\b/g) ?? []) {
      if (name === entry.variable) continue;
      const constant = entry.constants.get(name);
      if (!constant) continue;
      found.set(name, constant);
    }
  }
  return [...found.entries()].map(([name, constant]) => ({
    name,
    value: constant.value,
    file: constant.file,
    line: constant.line,
  }));
}

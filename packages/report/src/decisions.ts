import type { CheckResult, Finding } from "@aee/core";
import type { RepoModel } from "@aee/discover";

/** The shape a decision report carries that the scorecard needs. */
export interface DecisionReportLike {
  schema: string;
  repo: string;
  decision: string;
  model: string;
  answeredBy: "model" | "baseline";
  routedBy: "labelled set" | "default";
  variables: number;
  cost: number;
  verdicts: {
    name: string;
    probability: number;
    required: boolean;
    reason: string;
    files: string[];
    baselineProbability: number;
    baselineReason: string;
  }[];
}

export interface DecisionEvidence {
  checks: CheckResult[];
  /** Who answered, and how that was decided. */
  answeredBy: "model" | "baseline";
  routedBy: "labelled set" | "default";
  model: string;
  /** The variables the code cannot run without. */
  required: number;
  /** The ones of those that are documented. */
  documented: number;
  /** The cost of the decision, in dollars. */
  cost: number;
  /**
   * Every variable's answer, so the claim tier can check a documented
   * optional against the same decision instead of asking again.
   */
  requirements: {
    name: string;
    required: boolean;
    probability: number;
    reason: string;
  }[];
}

/**
 * Turn a decision report into the check that says which configuration the
 * documentation has to cover.
 *
 * The static tier counts the configuration variables and says how many are
 * undocumented. The decision tier says which of them the code cannot run
 * without, and this check is the difference between the two numbers. A
 * repository whose optional variables are undocumented has a documentation
 * gap; a repository whose required variables are undocumented has a gap that
 * stops the work.
 *
 * The pass condition is absolute, the same rule the static check uses: every
 * required variable is named in the documentation or in the environment
 * example. No threshold is invented here. The calibration set produced the
 * thresholds for the ratios, and this check does not carry a ratio.
 */
export function decisionChecksFromReport(
  report: DecisionReportLike,
  repo: RepoModel,
): DecisionEvidence {
  // A report of another kind is refused by name. A pilot or claim artifact
  // carries no verdicts, and merging it anyway would fail on a missing field
  // instead of saying what was expected.
  if (report?.schema !== "aee-decisions/v1") {
    throw new Error(
      `expected a decision report with schema "aee-decisions/v1", got "${report?.schema}"`,
    );
  }

  // A report about another repository is refused. Merging it would measure a
  // different repository, and the rule is the same as the one the probe tier
  // follows: a measurement that ran in the wrong repository is not a finding.
  if (report.repo !== repo.name) {
    throw new Error(
      `the decision report is about ${report.repo}, and this repository is ${repo.name}`,
    );
  }

  const required = report.verdicts.filter((verdict) => verdict.required);
  const undocumented = required.filter(
    (verdict) =>
      !repo.envExampleVars.has(verdict.name) &&
      !new RegExp(`\\b${verdict.name}\\b`).test(repo.docText),
  );

  const findings: Finding[] = undocumented.map((verdict) => ({
    check: "env-required-documented",
    severity: "blocker",
    file: verdict.files[0] ?? null,
    line: null,
    detail: `${verdict.name} is required (${verdict.probability.toFixed(2)}) and is named in no document`,
    evidence: verdict.reason,
    band: "repo",
  }));

  const check: CheckResult = {
    id: "env-required-documented" as CheckResult["id"],
    pillar: "accuracy",
    title:
      "Every configuration variable the code cannot run without is documented",
    band: "repo",
    applicable: true,
    pass: undocumented.length === 0,
    detail:
      undocumented.length === 0
        ? `every one of the ${required.length} required configuration variables is documented`
        : `${undocumented.length} of the ${required.length} required configuration variables undocumented: ${undocumented.map((verdict) => verdict.name).join(", ")}`,
    findings,
  };

  return {
    checks: [check],
    answeredBy: report.answeredBy,
    routedBy: report.routedBy,
    model: report.model,
    required: required.length,
    documented: required.length - undocumented.length,
    cost: report.cost,
    requirements: report.verdicts.map((verdict) => ({
      name: verdict.name,
      required: verdict.required,
      probability: verdict.probability,
      reason: verdict.reason,
    })),
  };
}

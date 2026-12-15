import type { CheckResult, Finding } from "@aee/core";
import type { RepoModel } from "@aee/discover";

/** The shape a claim report carries that the scorecard needs. */
export interface ClaimReportLike {
  schema: string;
  repo: string;
  decision: string;
  model: string;
  answeredBy: "model" | "baseline";
  routedBy: "labelled set" | "default";
  claims: number;
  cost: number;
  verdicts: {
    id: string;
    variable: string;
    documentedValue: string;
    codeValue: string | null;
    contradicted: boolean;
    probability: number;
    reason: string;
    file: string;
    line: number;
    codeFile: string | null;
    codeLine: number | null;
    baselineProbability: number;
    baselineReason: string;
  }[];
}

export interface ClaimEvidence {
  checks: CheckResult[];
  /** Who answered, and how that was decided. */
  answeredBy: "model" | "baseline";
  routedBy: "labelled set" | "default";
  model: string;
  /** The documented defaults the claim tier checked. */
  claims: number;
  /** The ones of those the code contradicts. */
  contradicted: number;
  /** The cost of the decision, in dollars. */
  cost: number;
}

/**
 * Turn a claim report into the check that says whether the documented
 * defaults are true.
 *
 * The static tier checks the claims it can verify by reading the tree: the
 * paths resolve, the commands exist. A documented default is a claim the
 * code answers with a value rather than a name, and this check is where that
 * answer reaches the scorecard. The claim tier writes the verdicts, one per
 * documented default, and this merge turns the contradicted ones into
 * findings.
 *
 * The pass condition is absolute, the same rule the static checks use: every
 * documented default the code contradicts is a defect, one or twenty. No
 * ratio, so no threshold is invented here. A verdict the answerer could not
 * settle, where the code shows no default or more than one, is not a
 * contradiction and does not fail the check: a defect has to be a claim the
 * code proves wrong, not a claim nobody could answer.
 *
 * A verdict about a variable the code does not read is not a finding. The
 * claim grammar binds a value only to a variable the code reads, because a
 * capitalised word in backticks is as often a keyword as a configuration
 * variable. The merge holds an artifact to the same rule, so an over-eager
 * artifact cannot manufacture a finding about a variable this repository
 * does not read.
 */
export function claimChecksFromReport(
  report: ClaimReportLike,
  repo: RepoModel,
): ClaimEvidence {
  // A report of another kind is refused by name. A config-requirement report
  // carries verdicts about which variables are required, not about what any
  // document claims a variable defaults to, and merging it anyway would read
  // the wrong fields, or fail on a missing one, instead of saying what was
  // expected.
  if (report?.schema !== "aee-claims/v1") {
    throw new Error(
      `expected a claim report with schema "aee-claims/v1", got "${report?.schema}"`,
    );
  }

  // A report about another repository is refused, for the same reason the
  // decision check refuses one: a measurement that ran in the wrong
  // repository is not a finding.
  if (report.repo !== repo.name) {
    throw new Error(
      `the claim report is about ${report.repo}, and this repository is ${repo.name}`,
    );
  }

  const read = new Set(
    repo.configVars
      .filter((variable) => !variable.testOnly)
      .map((variable) => variable.name),
  );
  const considered = report.verdicts.filter((verdict) =>
    read.has(verdict.variable),
  );
  const contradicted = considered.filter((verdict) => verdict.contradicted);

  const findings: Finding[] = contradicted.map((verdict) => ({
    check: "env-defaults-accurate",
    severity: "degrade",
    file: verdict.file,
    line: verdict.line,
    detail:
      verdict.codeValue !== null &&
      verdict.codeFile !== null &&
      verdict.codeLine !== null
        ? `${verdict.variable} is documented as ${verdict.documentedValue} but the code uses ${verdict.codeValue} (${verdict.codeFile}:${verdict.codeLine})`
        : `${verdict.variable} is documented as ${verdict.documentedValue} but ${verdict.reason}`,
    evidence: verdict.reason,
    band: "repo",
  }));

  const check: CheckResult = {
    id: "env-defaults-accurate" as CheckResult["id"],
    pillar: "accuracy",
    title: "Every documented default matches the code",
    band: "repo",
    applicable: true,
    pass: contradicted.length === 0,
    detail:
      contradicted.length === 0
        ? `every one of the ${considered.length} documented defaults agrees with the code`
        : `${contradicted.length} of the ${considered.length} documented defaults are contradicted by the code: ${contradicted.map((verdict) => verdict.variable).join(", ")}`,
    findings,
  };

  return {
    checks: [check],
    answeredBy: report.answeredBy,
    routedBy: report.routedBy,
    model: report.model,
    claims: considered.length,
    contradicted: contradicted.length,
    cost: report.cost,
  };
}

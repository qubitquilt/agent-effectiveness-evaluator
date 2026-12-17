import type { CheckResult, Finding } from "@aee/core";
import type { RepoModel } from "@aee/discover";
import type { DecisionEvidence } from "./decisions.js";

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
    /**
     * The claim kind. Absent means a documented default, the only kind the
     * first artifacts carried.
     */
    kind?: "env-default" | "env-optional";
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
  /** The ones of those nobody could settle: no visible default, or several. */
  unsettled: number;
  /** The documented optional variables the claim tier checked. */
  optionalClaims: number;
  /** The ones of those the code cannot run without. */
  optionalContradicted: number;
  /** The ones of those nobody could settle. */
  optionalUnsettled: number;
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
 * code proves wrong, not a claim nobody could answer. The detail says how
 * many were unsettled, because a pass that counted them as agreeing would
 * assert agreement nobody measured. When no verdict survives the read rule
 * below there is nothing to check, so the check is not applicable and is
 * excluded from its pillar rather than scored as a pass.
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
  decision?: DecisionEvidence | null,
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

  // An artifact with the right schema and repository but a broken shape is
  // refused by name, not left to fail on a missing field partway through the
  // merge or the rendering. The schema string alone is not the shape.
  if (!Array.isArray(report.verdicts)) {
    throw new Error("the claim report has no verdicts array");
  }
  if (typeof report.cost !== "number" || !Number.isFinite(report.cost)) {
    throw new Error(
      `the claim report cost must be a number, got ${JSON.stringify(report.cost)}`,
    );
  }
  for (const verdict of report.verdicts) {
    const malformed =
      !verdict ||
      typeof verdict !== "object" ||
      !(
        verdict.kind === undefined ||
        verdict.kind === "env-default" ||
        verdict.kind === "env-optional"
      ) ||
      typeof verdict.variable !== "string" ||
      typeof verdict.documentedValue !== "string" ||
      !(verdict.codeValue === null || typeof verdict.codeValue === "string") ||
      typeof verdict.contradicted !== "boolean" ||
      typeof verdict.probability !== "number" ||
      typeof verdict.reason !== "string" ||
      typeof verdict.file !== "string" ||
      typeof verdict.line !== "number" ||
      !(verdict.codeFile === null || typeof verdict.codeFile === "string") ||
      !(verdict.codeLine === null || typeof verdict.codeLine === "number");
    if (malformed) {
      throw new Error(
        "the claim report carries a malformed verdict: expected variable, documentedValue, codeValue, contradicted, probability, reason, file, line, codeFile and codeLine",
      );
    }
  }

  const read = new Set(
    repo.configVars
      .filter((variable) => !variable.testOnly)
      .map((variable) => variable.name),
  );
  const considered = report.verdicts.filter(
    (verdict) =>
      (verdict.kind ?? "env-default") === "env-default" &&
      read.has(verdict.variable),
  );
  const contradicted = considered.filter((verdict) => verdict.contradicted);
  // Unsettled is the answerer's coin flip: a probability of exactly one
  // half, which the baseline gives when no default is visible or several
  // distinct ones are. Those verdicts neither agree nor contradict.
  const unsettled = considered.filter(
    (verdict) => !verdict.contradicted && verdict.probability === 0.5,
  ).length;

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

  const applicable = considered.length > 0;
  const unsettledNote =
    unsettled > 0 ? `; ${unsettled} could not be settled` : "";
  const check: CheckResult = {
    id: "env-defaults-accurate" as CheckResult["id"],
    pillar: "accuracy",
    title: "Every documented default matches the code",
    band: "repo",
    applicable,
    pass: applicable ? contradicted.length === 0 : true,
    detail: !applicable
      ? "no documented defaults to check against variables the code reads"
      : contradicted.length > 0
        ? `${contradicted.length} of the ${considered.length} documented defaults are contradicted by the code: ${contradicted.map((verdict) => verdict.variable).join(", ")}${unsettledNote}`
        : unsettled > 0
          ? `no documented default is contradicted: ${considered.length - unsettled} agree with the code and ${unsettled} could not be settled, of ${considered.length} checked`
          : `every one of the ${considered.length} documented defaults agrees with the code`,
    findings,
  };

  // The optional claim is the other half of what a document says about a
  // variable: not what it is when unset, but whether it may be unset. Its
  // answer is the config-requirement decision's, not a second question: the
  // decision tier already says which variables the code cannot run without,
  // so the two tiers check each other. That is why the check is not
  // applicable without a decision report: the claim artifact alone says what
  // the documents claim, not whether the code agrees.
  const optional = report.verdicts.filter(
    (verdict) => verdict.kind === "env-optional" && read.has(verdict.variable),
  );
  // One variable can be documented optional on more than one line. The check
  // is about the variable, so it counts and reports it once.
  const byVariable = new Map(
    optional.map((verdict) => [verdict.variable, verdict]),
  );
  const distinct = [...byVariable.values()];
  const answers = new Map(
    (decision?.requirements ?? []).map((entry) => [entry.name, entry]),
  );
  const checked = distinct.filter((verdict) => answers.has(verdict.variable));
  // Exactly one half is the decision's unsettled answer, and the decision
  // artifact writes `required: true` beside it (`probability >= 0.5`). It is
  // not evidence that the code requires the variable, so it is never a
  // finding, whatever the boolean says.
  const wrong = checked.filter((verdict) => {
    const answer = answers.get(verdict.variable);
    return (
      answer !== undefined && answer.probability !== 0.5 && answer.required
    );
  });
  const optionalUnsettled = checked.filter(
    (verdict) => answers.get(verdict.variable)?.probability === 0.5,
  ).length;

  const checks: CheckResult[] = [check];
  if (distinct.length > 0) {
    const unchecked = distinct.length - checked.length;
    const uncheckedNote =
      unchecked > 0 ? `; ${unchecked} had no config-requirement verdict` : "";
    const unsettledNote =
      optionalUnsettled > 0
        ? `; ${optionalUnsettled} could not be settled`
        : "";
    const notApplicable =
      answers.size === 0
        ? `${distinct.length} variables are documented as optional, but no config-requirement decision was merged to check them`
        : `${distinct.length} variables are documented as optional, but the config-requirement decision has no verdict for them`;
    const optionalFindings: Finding[] = wrong.map((verdict) => {
      const answer = answers.get(verdict.variable) as {
        reason: string;
      };
      return {
        check: "env-optional-accurate",
        severity: "degrade",
        file: verdict.file,
        line: verdict.line,
        detail:
          // The claim artifact's code location is the baseline's selection.
          // It is only shown when that selection agrees the code requires
          // the variable; otherwise it points at a site that supports
          // "optional", which is the opposite of the finding.
          verdict.codeValue === "required" &&
          verdict.codeFile !== null &&
          verdict.codeLine !== null
            ? `${verdict.variable} is documented as optional but the code cannot run without it (${verdict.codeFile}:${verdict.codeLine})`
            : `${verdict.variable} is documented as optional but the code cannot run without it: ${answer.reason}`,
        evidence: answer.reason,
        band: "repo",
      };
    });
    checks.push({
      id: "env-optional-accurate",
      pillar: "accuracy",
      title: "Every variable documented as optional is optional",
      band: "repo",
      applicable: checked.length > 0,
      pass: checked.length > 0 ? wrong.length === 0 : true,
      detail:
        checked.length === 0
          ? notApplicable
          : wrong.length > 0
            ? `${wrong.length} of the ${checked.length} documented optional variables are required by the code: ${wrong.map((verdict) => verdict.variable).join(", ")}${uncheckedNote}${unsettledNote}`
            : unsettledNote || uncheckedNote
              ? `no documented optional variable is required: ${checked.length - optionalUnsettled} are optional and ${optionalUnsettled} could not be settled, of ${checked.length} checked${uncheckedNote}`
              : `every one of the ${checked.length} documented optional variables is optional`,
      findings: optionalFindings,
    });
  }

  return {
    checks,
    answeredBy: report.answeredBy,
    routedBy: report.routedBy,
    model: report.model,
    claims: considered.length,
    contradicted: contradicted.length,
    unsettled,
    optionalClaims: checked.length,
    optionalContradicted: wrong.length,
    optionalUnsettled,
    cost: report.cost,
  };
}

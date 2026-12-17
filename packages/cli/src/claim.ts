import fs from "node:fs";
import path from "node:path";
import { buildModel, type RepoModel } from "@aee/discover";
import { extractClaims, type DocClaim } from "@aee/static";
import {
  baselineClaimVerdicts,
  codeValueForClaim,
  decideClaims,
  measure,
  route,
  OpenRouterDecisionClient,
  type ClaimCase,
  type ClaimReport,
  type LabelledCase,
  type Measurement,
} from "@aee/decisions";

export interface ClaimLabels {
  schema: string;
  decision: string;
  note?: string;
  cases: {
    id: string;
    repo: string;
    entity: string;
    value: string;
    label: number;
    note?: string;
    /** The claim kind. Absent means a documented default. */
    kind?: "env-default" | "env-optional";
    /** Which split the case belongs to. The held-out split was not tuned on. */
    split?: "dev" | "holdout" | "fresh";
  }[];
}

/**
 * The claim cases of a repository, with the code that is about to be checked.
 *
 * A claim is the pair of a variable and the value the document names, and
 * the same pair written in three documents is one claim. The measurement
 * asks the same question three times otherwise, and the third answer is the
 * first one again.
 */
export function claimCases(repo: RepoModel): ClaimCase[] {
  const claims = extractClaims(repo);
  const variables = new Map(
    repo.configVars
      .filter((variable) => !variable.testOnly)
      .map((variable) => [variable.name, variable]),
  );
  const seen = new Set<string>();
  const cases: ClaimCase[] = [];
  for (const claim of claims) {
    const key = `${claim.variable}|${claim.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const variable = variables.get(claim.variable);
    cases.push({
      id: claim.id,
      kind: claim.kind,
      variable: claim.variable,
      value: claim.value,
      text: claim.text,
      file: claim.file,
      line: claim.line,
      sites: variable?.sites ?? [],
      fallbacks: variable?.fallbacks ?? [],
      constants: repo.constants,
      defaultConstant: variable?.defaultConstant ?? null,
    });
  }
  return cases;
}

/** Every claim a repository's documents make, one per distinct fact. */
export function repositoryClaims(repo: RepoModel): ClaimCase[] {
  return claimCases(repo);
}

/**
 * The claim artifact for a repository, answered by the deterministic
 * baseline.
 *
 * The claim truth decision was measured and the model lost it
 * (`docs/claim-truth.md`), so the baseline answers and the repository costs
 * nothing: no model is asked, and the artifact says so. `model` is empty
 * because no model was asked, and `routedBy` is "default" because no router
 * ran in this invocation. A claim is contradicted when the probability that
 * the code agrees falls below one half, which is the baseline's answer for
 * a value the code uses instead of the documented one. The published code
 * value is the baseline's own selection (`codeValueForClaim`): the matching
 * resolved value, or the single distinct one, and null when the verdict is
 * unsettled, so `codeValue` can never contradict `contradicted`.
 */
export function claimReport(repo: RepoModel, cases: ClaimCase[]): ClaimReport {
  const baselines = baselineClaimVerdicts(cases);
  return {
    schema: "aee-claims/v1",
    repo: repo.name,
    decision: "claim-truth",
    model: "",
    answeredBy: "baseline",
    routedBy: "default",
    claims: cases.length,
    cost: 0,
    verdicts: cases.map((claim, index) => {
      const baseline = baselines[index] ?? { probability: 0.5, reason: "" };
      const code = codeValueForClaim(claim);
      return {
        id: claim.id,
        // Absent means a documented default, so a first-generation artifact
        // keeps its exact shape and only the new kind names itself.
        ...(claim.kind === "env-default" ? {} : { kind: claim.kind }),
        variable: claim.variable,
        documentedValue: claim.value,
        codeValue: code?.value ?? null,
        contradicted: baseline.probability < 0.5,
        probability: baseline.probability,
        reason: baseline.reason,
        file: claim.file,
        line: claim.line,
        codeFile: code?.file ?? null,
        codeLine: code?.line ?? null,
        baselineProbability: baseline.probability,
        baselineReason: baseline.reason,
      };
    }),
  };
}

/**
 * Measure the decision model against the deterministic baseline on claims.
 *
 * The gate is the same one every decision uses: the model answers only when
 * it measurably beats the baseline, and the report says which one answered.
 */
export async function evaluateClaims(options: {
  labelsFile: string;
  repos: Map<string, string>;
  apiKey: string;
  model: string;
  margin: number;
  split?: "dev" | "holdout" | "fresh" | "all";
}): Promise<{
  model: Measurement;
  baseline: Measurement;
  use: "model" | "baseline";
  reason: string;
  cases: LabelledCase[];
  modelProbabilities: number[];
  baselineProbabilities: number[];
  split: string;
}> {
  const labels = JSON.parse(
    fs.readFileSync(options.labelsFile, "utf8"),
  ) as ClaimLabels;
  const models = new Map<string, RepoModel>();
  for (const [name, repoPath] of options.repos) {
    models.set(name, buildModel(path.resolve(repoPath)));
  }

  const cases: LabelledCase[] = [];
  const claimCasesById = new Map<string, ClaimCase>();
  for (const entry of labels.cases) {
    if (options.split && entry.split !== options.split) continue;
    const repo = models.get(entry.repo);
    if (!repo)
      throw new Error(
        `the labelled case ${entry.id} names an unknown repository ${entry.repo}`,
      );
    const found = claimCases(repo).find(
      (candidate) =>
        candidate.variable === entry.entity && candidate.value === entry.value,
    );
    if (!found)
      throw new Error(
        `the labelled case ${entry.id} names a claim the repository's documents do not make`,
      );
    // The optional claim has no claim truth model question: the
    // config-requirement decision already answers whether the code can run
    // without the variable. Measuring it here would ask the model a second,
    // slightly different question.
    if (found.kind === "env-optional") {
      throw new Error(
        `the labelled case ${entry.id} is a documented optional claim, which the config-requirement decision answers, not the claim truth model`,
      );
    }
    claimCasesById.set(entry.id, found);
    cases.push({
      id: entry.id,
      decision: labels.decision,
      entity: entry.entity,
      evidence: "",
      label: entry.label,
    });
  }

  const subject = cases.map(
    (entry) => claimCasesById.get(entry.id) as ClaimCase,
  );
  const baselineProbabilities = baselineClaimVerdicts(subject).map(
    (verdict) => verdict.probability,
  );

  const client = new OpenRouterDecisionClient({
    model: options.model,
    apiKey: options.apiKey,
  });
  const { verdicts, cost: modelCost } = await decideClaims(client, subject);
  const byId = new Map(
    verdicts.map((verdict) => [verdict.id, verdict.probability]),
  );
  const modelProbabilities = cases.map((entry) => {
    const found = claimCasesById.get(entry.id);
    return (found && byId.get(found.id)) ?? 0.5;
  });

  const baseline = measure(cases, baselineProbabilities);
  const model = measure(cases, modelProbabilities, modelCost);
  const decision = route(labels.decision, model, baseline, options.margin);
  return {
    model,
    baseline,
    use: decision.use,
    reason: decision.reason,
    cases,
    modelProbabilities,
    baselineProbabilities,
    split: options.split ?? "all",
  };
}

/** Write the claim evaluation as a report a person can read. */
export function renderClaimEvaluation(
  result: Awaited<ReturnType<typeof evaluateClaims>>,
  labels: ClaimLabels,
): string {
  const lines: string[] = [];
  lines.push("# The claim truth decision against the deterministic baseline\n");
  const splitName =
    result.split === "all"
      ? "the whole labelled set"
      : `the ${result.split} split`;
  lines.push(`${result.cases.length} labelled claims, from ${splitName}.\n`);
  if (labels.note) lines.push(`> ${labels.note}\n`);
  lines.push("| | Decision model | Baseline |");
  lines.push("| --- | --- | --- |");
  lines.push(
    `| Accuracy | ${result.model.accuracy} | ${result.baseline.accuracy} |`,
  );
  lines.push(
    `| Balanced accuracy | ${result.model.balancedAccuracy} | ${result.baseline.balancedAccuracy} |`,
  );
  lines.push(
    `| Brier score | ${result.model.brier} | ${result.baseline.brier} |`,
  );
  lines.push(
    `| Calibration error | ${result.model.calibrationError} | ${result.baseline.calibrationError} |`,
  );
  lines.push(`| Cost | $${result.model.cost} | $0 |`);
  lines.push(`| Cost per case | $${result.model.costPerCase} | $0 |`);
  lines.push(
    `\nPositive rate of the labelled set: ${result.model.positiveRate}.\n`,
  );
  lines.push(
    `**${result.use === "model" ? "The decision model answers" : "The baseline answers"}**.\n`,
  );
  lines.push(`${result.reason}\n`);

  const modelWrong = result.cases.filter(
    (entry, index) =>
      ((result.modelProbabilities[index] ?? 0.5) >= 0.5 ? 1 : 0) !==
      entry.label,
  );
  const baselineWrong = result.cases.filter(
    (entry, index) =>
      ((result.baselineProbabilities[index] ?? 0.5) >= 0.5 ? 1 : 0) !==
      entry.label,
  );
  lines.push(
    `\nThe decision model was wrong on ${modelWrong.length} of ${result.cases.length} cases, the baseline on ${baselineWrong.length}.\n`,
  );
  if (modelWrong.length > 0) {
    lines.push("### The cases the decision model got wrong\n");
    for (const entry of modelWrong) {
      const index = result.cases.indexOf(entry);
      lines.push(
        `- \`${entry.id}\`, labelled ${entry.label}, answered ${result.modelProbabilities[index]?.toFixed(2)}`,
      );
    }
    lines.push("");
  }
  lines.push("\n## Every case\n");
  lines.push("| Case | Label | Model | Baseline |");
  lines.push("| --- | --- | --- | --- |");
  result.cases.forEach((entry, index) => {
    lines.push(
      `| ${entry.id} | ${entry.label} | ${result.modelProbabilities[index]?.toFixed(2)} | ${result.baselineProbabilities[index]?.toFixed(2)} |`,
    );
  });
  lines.push("");
  return lines.join("\n");
}

/** The claims a repository's documents make, with the code that answers them. */
export function renderRepositoryClaims(
  repo: RepoModel,
  cases: ClaimCase[],
): string {
  const lines: string[] = [];
  lines.push(
    `# ${repo.name}: the claims the documents make and what the code says\n`,
  );
  lines.push(`${cases.length} distinct claims.\n`);

  const defaults = cases.filter((claim) => claim.kind === "env-default");
  if (defaults.length > 0) {
    lines.push(`## Documented defaults (${defaults.length})\n`);
    lines.push("| Variable | Documented | The code | Agrees |");
    lines.push("| --- | --- | --- | --- |");
    for (const claim of defaults) {
      const answer = codeValueForClaim(claim);
      const code = answer
        ? `${answer.value} (${answer.file}:${answer.line})`
        : "no single visible default";
      lines.push(
        `| \`${claim.variable}\` | ${claim.value} | ${code} | ${claim.file}:${claim.line} |`,
      );
    }
    lines.push("");
  }

  const optional = cases.filter((claim) => claim.kind === "env-optional");
  if (optional.length > 0) {
    lines.push(`## Documented as optional (${optional.length})\n`);
    lines.push("| Variable | Documented | The code | Agrees |");
    lines.push("| --- | --- | --- | --- |");
    for (const claim of optional) {
      const answer = codeValueForClaim(claim);
      const code = answer
        ? `${answer.value} (${answer.file}:${answer.line})`
        : "the requirement is not decisive";
      lines.push(
        `| \`${claim.variable}\` | optional | ${code} | ${claim.file}:${claim.line} |`,
      );
    }
    lines.push("");
  }

  return lines.join("\n");
}

/** Every claim in a repository, including the ones that repeat. */
export function allDocumentClaims(repo: RepoModel): DocClaim[] {
  return extractClaims(repo);
}

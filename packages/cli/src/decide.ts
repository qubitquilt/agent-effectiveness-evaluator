import fs from "node:fs";
import path from "node:path";
import { buildModel, type RepoModel } from "@aee/discover";
import {
  baselineConfigVerdicts,
  configEvidence,
  refusesWithout,
  rejectsWork,
  warnsAndCarriesOn,
  decideConfigRequirements,
  measure,
  route,
  OpenRouterDecisionClient,
  type ConfigVariable,
  type DecisionReport,
  type LabelledCase,
  type Measurement,
} from "@aee/decisions";

export interface DecisionLabels {
  schema: string;
  decision: string;
  note?: string;
  cases: {
    id: string;
    repo: string;
    entity: string;
    label: number;
    note?: string;
    /** Which split the case belongs to. The held-out split was not tuned on. */
    split?: "dev" | "holdout" | "fresh";
    /** The label was changed after the decision model had answered the case. */
    relabelled?: boolean;
  }[];
}

/** The configuration variables of a repository, with every read site. */
export function configVariables(repo: RepoModel): ConfigVariable[] {
  const byName = new Map<string, ConfigVariable>();
  for (const variable of repo.configVars) {
    if (variable.testOnly) continue;
    const entry = byName.get(variable.name);
    if (entry) entry.sites.push(...variable.sites);
    else
      byName.set(variable.name, {
        name: variable.name,
        sites: [...variable.sites],
      });
  }
  return [...byName.values()];
}

/** Parse the `name=path` pairs that say which repository is which. */
export function parseRepoMappings(values: string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const value of values) {
    const index = value.indexOf("=");
    if (index < 0) continue;
    map.set(value.slice(0, index), value.slice(index + 1));
  }
  return map;
}

/**
 * Measure the decision model against the deterministic baseline.
 *
 * The gate is the one this project has used everywhere else: the decision
 * model is used only when it is measurably better than the baseline and never
 * worse. When it loses, the baseline answers and the report says so.
 */
export async function evaluateDecisions(options: {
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
  /** The labelled cases that say required but whose evidence shows no refusal. */
  missingRefusal: string[];
  /** The cases whose label changed after the model had answered them. */
  relabelled: string[];
  /** The split that was measured. */
  split: string;
}> {
  const labels = JSON.parse(
    fs.readFileSync(options.labelsFile, "utf8"),
  ) as DecisionLabels;
  const models = new Map<string, RepoModel>();
  for (const [name, repoPath] of options.repos) {
    models.set(name, buildModel(path.resolve(repoPath)));
  }

  const cases: LabelledCase[] = [];
  const evidenceByCase = new Map<string, { evidence: string; name: string }>();
  const variablesByCase = new Map<string, ConfigVariable>();

  for (const entry of labels.cases) {
    if (options.split && entry.split !== options.split) continue;
    const repo = models.get(entry.repo);
    if (!repo)
      throw new Error(
        `the labelled case ${entry.id} names an unknown repository ${entry.repo}`,
      );
    const variables = configVariables(repo);
    const variable = variables.find(
      (candidate) => candidate.name === entry.entity,
    );
    if (!variable)
      throw new Error(
        `the labelled case ${entry.id} names a variable the repository does not read`,
      );
    // The measurement has to ask the question the same way the product does.
    // The evidence below is the evidence composer, not a second copy of it.
    const evidence = configEvidence({
      name: entry.entity,
      sites: variable.sites,
      state: "",
    });
    cases.push({
      id: entry.id,
      decision: labels.decision,
      entity: entry.entity,
      evidence,
      label: entry.label,
    });
    evidenceByCase.set(entry.id, { evidence, name: entry.entity });
    variablesByCase.set(entry.id, variable);
  }

  const baselineProbabilities = baselineConfigVerdicts(
    cases.map((entry) => variablesByCase.get(entry.id) as ConfigVariable),
  ).map((verdict) => verdict.probability);

  const client = new OpenRouterDecisionClient({
    model: options.model,
    apiKey: options.apiKey,
  });
  const { verdicts, cost: modelCost } = await decideConfigRequirements(
    client,
    cases.map((entry) => variablesByCase.get(entry.id) as ConfigVariable),
  );
  const byName = new Map(
    verdicts.map((verdict) => [verdict.name, verdict.probability]),
  );
  const modelProbabilities = cases.map(
    (entry) => byName.get(entry.entity) ?? 0.5,
  );

  // A label of one whose evidence shows the code warning and carrying on is a
  // labelling error, not a model error. Two labels were wrong this way before
  // the check existed: the server only warns about the missing credentials,
  // and the label said required.
  const missingRefusal = cases.filter((entry) => {
    if (entry.label !== 1) return false;
    const variable = variablesByCase.get(entry.id);
    const sites = (variable?.sites ?? []).filter((site) => !site.testOnly);
    if (sites.length === 0) return true;
    const fails = sites.some(
      (site) => refusesWithout(site) || rejectsWork(site),
    );
    if (fails) return false;
    return sites.some((site) => warnsAndCarriesOn(site));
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
    missingRefusal: missingRefusal.map((entry) => entry.id),
    relabelled: labels.cases
      .filter(
        (entry) => entry.relabelled && entry.split === (options.split ?? "all"),
      )
      .map((entry) => entry.id),
    split: options.split ?? "all",
  };
}

/** Write the evaluation result as a report a person can read. */
export function renderEvaluation(
  result: Awaited<ReturnType<typeof evaluateDecisions>>,
  labels: DecisionLabels,
): string {
  const lines: string[] = [];
  lines.push("# The decision tier against the deterministic baseline\n");
  const splitName =
    result.split === "all"
      ? "the whole labelled set"
      : `the ${result.split} split`;
  lines.push(`${result.cases.length} labelled cases, from ${splitName}.\n`);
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
  if (result.missingRefusal.length > 0) {
    lines.push(
      `\n${result.missingRefusal.length} labelled case(s) say required but the evidence shows a warning and no refusal. Those labels are suspect: ${result.missingRefusal.join(", ")}.\n`,
    );
  }
  if (result.relabelled.length > 0) {
    lines.push(
      `\n${result.relabelled.length} case(s) had their label changed after the model had already answered them: ${result.relabelled.join(", ")}.\n`,
    );
  }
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

/**
 * Decide which of a repository's configuration variables are required.
 *
 * The answerer is a parameter, not an assumption. When the labelled set says
 * the decision model does not beat the deterministic baseline, the baseline
 * answers and the repository costs nothing.
 */
export async function decideRepository(options: {
  repoPath: string;
  apiKey: string;
  model: string;
  limit?: number;
  /** Who answers. The router decides this from the labelled set. */
  answeredBy?: "model" | "baseline";
  /** How the answerer was chosen. */
  routedBy?: "labelled set" | "default";
}): Promise<DecisionReport> {
  const repo = buildModel(path.resolve(options.repoPath));
  const variables = configVariables(repo);
  const baselines = baselineConfigVerdicts(variables);
  const baselineByName = new Map(
    variables.map((variable, index) => [
      variable.name,
      baselines[index] as { probability: number; reason: string },
    ]),
  );
  const subset = options.limit ? variables.slice(0, options.limit) : variables;
  const answeredBy = options.answeredBy ?? "model";

  if (answeredBy === "baseline") {
    return {
      schema: "aee-decisions/v1",
      repo: repo.name,
      decision: "config-requirement",
      model: options.model,
      answeredBy,
      routedBy: options.routedBy ?? "default",
      variables: subset.length,
      cost: 0,
      verdicts: subset
        .map((variable) => {
          const baseline = baselineByName.get(variable.name);
          const probability = baseline?.probability ?? 0.5;
          return {
            name: variable.name,
            probability,
            required: probability >= 0.5,
            reason: baseline?.reason ?? "",
            files: variable.sites.map((site) => site.file),
            baselineProbability: probability,
            baselineReason: baseline?.reason ?? "",
          };
        })
        .sort((a, b) => b.probability - a.probability),
    };
  }

  const client = new OpenRouterDecisionClient({
    model: options.model,
    apiKey: options.apiKey,
  });
  const { verdicts, cost } = await decideConfigRequirements(client, subset);

  return {
    schema: "aee-decisions/v1",
    repo: repo.name,
    decision: "config-requirement",
    model: options.model,
    answeredBy,
    routedBy: options.routedBy ?? "default",
    variables: subset.length,
    cost,
    verdicts: verdicts
      .map((verdict) => {
        const baseline = baselineByName.get(verdict.name);
        return {
          name: verdict.name,
          probability: verdict.probability,
          required: verdict.probability >= 0.5,
          reason:
            verdict.probability >= 0.5
              ? "the work that uses it does not happen without it"
              : "the work that uses it happens without it",
          files: verdict.files,
          baselineProbability: baseline?.probability ?? 0.5,
          baselineReason: baseline?.reason ?? "",
        };
      })
      .sort((a, b) => b.probability - a.probability),
  };
}

import type { ConfigVarSite } from "@aee/discover";
import {
  CONFIG_REQUIREMENT_QUESTION,
  baselineConfigRequirement,
  configEvidence,
  type ConfigCase,
  type ConfigVerdict,
  type DecisionClient,
  type DecisionQuestion,
} from "./index.js";

/** One configuration variable, with the file it is read in. */
export interface ConfigVariable {
  name: string;
  /** Every place the code reads it. */
  sites: ConfigVarSite[];
}

/** The decision model's answer for one configuration variable. */
export interface ModelVerdict {
  name: string;
  /** The probability that the variable is required. */
  probability: number;
  /** The files the question was asked in. */
  files: string[];
}

/**
 * Ask the decision model about a set of configuration variables.
 *
 * The questions are asked one file at a time. The endpoint takes one state
 * for the whole call, and the state of a file is the file's own reads, so
 * batching by file gives the model more context for the same price.
 */
export async function decideConfigRequirements(
  client: DecisionClient,
  variables: ConfigVariable[],
): Promise<{ verdicts: ModelVerdict[]; cost: number }> {
  const byFile = new Map<string, ConfigVariable[]>();
  for (const variable of variables) {
    const file = variable.sites[0]?.file ?? "";
    const group = byFile.get(file);
    if (group) group.push(variable);
    else byFile.set(file, [variable]);
  }

  const verdicts = new Map<string, ModelVerdict>();
  let cost = 0;
  for (const group of byFile.values()) {
    const file = group[0]?.sites[0]?.file ?? "the repository";
    // The state is the whole file's reads, so the model can see the sibling
    // variables. One question goes in each call: a state holding fourteen
    // questions was measured answering about the wrong variable.
    const context = [
      `The file ${file} reads these environment variables:`,
      "",
      ...group.flatMap((variable) => [
        `Environment variable ${variable.name}:`,
        configEvidence({
          name: variable.name,
          sites: variable.sites,
          state: "",
        }),
        "",
      ]),
    ].join("\n");

    for (const variable of group) {
      const question: DecisionQuestion = {
        id: variable.name,
        ...CONFIG_REQUIREMENT_QUESTION,
        instructions: `Is the environment variable ${variable.name} required for the application to run, or is it optional and the code falls back when it is missing?`,
      };
      const result = await client.decide({
        state: context,
        questions: [question],
      });
      cost += result.usage.cost;
      const answer = result.answers[variable.name];
      verdicts.set(variable.name, {
        name: variable.name,
        probability: answer?.noul ?? 0.5,
        files: [...new Set(variable.sites.map((site) => site.file))],
      });
    }
  }
  return { verdicts: [...verdicts.values()], cost };
}

/** The baseline's answers for a set of configuration variables. */
export function baselineConfigVerdicts(
  variables: ConfigVariable[],
): ConfigVerdict[] {
  const cases: ConfigCase[] = variables.map((variable) => ({
    name: variable.name,
    sites: variable.sites,
    state: "",
  }));
  return baselineConfigRequirement(cases);
}

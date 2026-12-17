import type { ConfigVarSite } from "@aee/discover";
import {
  CLAIM_TRUTH_QUESTION,
  CONFIG_REQUIREMENT_QUESTION,
  baselineClaimTruth,
  baselineConfigRequirement,
  claimEvidence,
  configEvidence,
  type ClaimCase,
  type ClaimVerdict,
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
 * One question goes in each call, and the state is that variable's own
 * evidence. A state holding the whole file's reads was measured answering
 * about a neighbour: the same variable scored 0.97 with its own evidence and
 * 0.18 with the file's other thirteen reads beside it.
 */
export async function decideConfigRequirements(
  client: DecisionClient,
  variables: ConfigVariable[],
): Promise<{ verdicts: ModelVerdict[]; cost: number }> {
  const verdicts = new Map<string, ModelVerdict>();
  let cost = 0;
  for (const variable of variables) {
    const question: DecisionQuestion = {
      id: variable.name,
      ...CONFIG_REQUIREMENT_QUESTION,
      instructions: `Is the environment variable ${variable.name} required for the application to run, or is it optional and the code falls back when it is missing?`,
    };
    const result = await client.decide({
      state: configEvidence({
        name: variable.name,
        sites: variable.sites,
        state: "",
      }),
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

/** The decision model's answer for one claim. */
export interface ClaimModelVerdict {
  id: string;
  /** The probability that the claim is true. */
  probability: number;
}

/**
 * Ask the decision model about a set of claims.
 *
 * One question per call, and the state is that claim's own evidence: the
 * sentence the document writes, the code that reads the variable, and the
 * values the code falls back to.
 */
export async function decideClaims(
  client: DecisionClient,
  cases: ClaimCase[],
): Promise<{ verdicts: ClaimModelVerdict[]; cost: number }> {
  // The question is about a documented default. An optional claim has no
  // model question: the config-requirement decision already answers whether
  // the code can run without the variable. Refused here, where the question
  // is built, so a future caller cannot ask "defaults to optional".
  for (const entry of cases) {
    if (entry.kind !== "env-default") {
      throw new Error(
        `decideClaims answers documented defaults; ${entry.id} is a documented optional claim, which the config-requirement decision answers`,
      );
    }
  }
  const verdicts: ClaimModelVerdict[] = [];
  let cost = 0;
  for (const entry of cases) {
    const question: DecisionQuestion = {
      id: entry.id,
      ...CLAIM_TRUTH_QUESTION,
      instructions: `The documentation claims that ${entry.variable} defaults to ${entry.value}. Does the code agree?`,
    };
    const result = await client.decide({
      state: claimEvidence(entry),
      questions: [question],
    });
    cost += result.usage.cost;
    const answer = result.answers[entry.id];
    verdicts.push({
      id: entry.id,
      probability: answer?.noul ?? 0.5,
    });
  }
  return { verdicts, cost };
}

/** The baseline's answers for a set of claims. */
export function baselineClaimVerdicts(cases: ClaimCase[]): ClaimVerdict[] {
  return baselineClaimTruth(cases);
}

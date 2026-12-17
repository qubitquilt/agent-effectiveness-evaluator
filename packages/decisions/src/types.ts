/** The three question kinds a decision model answers. */
export type DecisionKind = "noul" | "choice" | "score";

/**
 * The decision kinds AEE asks for.
 *
 * A name rather than a question kind, because the same question kind serves
 * more than one decision, and the router decides per decision.
 */
export type DecisionName =
  "config-requirement" | "claim-truth" | "finding-severity" | "trip-root-cause";

export interface DecisionQuestion {
  id: string;
  type: DecisionKind;
  instructions: string;
  /** The true and false criteria for a noul, the options for a choice. */
  criteria: Record<string, string> | string[];
}

export interface DecisionAnswer {
  id: string;
  type: DecisionKind;
  /** The probability that the answer is yes. */
  noul?: number;
  /** The winning option of a choice. */
  choice?: string;
  /** The level of a score. */
  score?: number;
  /** The probability of every option or level. */
  probabilities?: Record<string, number>;
  /** The legend of a score. */
  legend?: Record<string, string>;
  /** The model's confidence, when it reports one. */
  confidence?: number;
}

export interface DecisionUsage {
  inputTokens: number;
  outputTokens: number;
  cost: number;
}

export interface DecisionResult {
  model: string;
  answers: Record<string, DecisionAnswer>;
  usage: DecisionUsage;
}

export interface DecisionRequest {
  /** The evidence the decision is made from. */
  state: string;
  questions: DecisionQuestion[];
}

export interface DecisionClient {
  readonly name: string;
  readonly model: string;
  decide(request: DecisionRequest): Promise<DecisionResult>;
}

/**
 * The artifact the decision tier writes and the scorecard reads.
 *
 * It carries the verdicts and the answerer, because a verdict without the
 * answerer is not a measurement: the reader has to know whether the decision
 * model or the deterministic baseline made the call.
 */
export interface DecisionReport {
  schema: "aee-decisions/v1";
  /** The repository the verdicts are about. */
  repo: string;
  /** Which decision was made. */
  decision: DecisionName;
  /** The model that was asked. */
  model: string;
  /** Who answered. */
  answeredBy: "model" | "baseline";
  /** How the answerer was chosen. */
  routedBy: "labelled set" | "default";
  /** The number of variables the decision was made about. */
  variables: number;
  /** The cost of the decision, in dollars. */
  cost: number;
  verdicts: DecisionVerdict[];
}

/**
 * The artifact the claim tier writes and the scorecard reads.
 *
 * It is not a {@link DecisionReport} in another wrapper. A config-requirement
 * verdict says whether a variable is required, with a probability and the
 * files that read it. A claim verdict says what a document claims a variable
 * defaults to, what the code uses instead, and where each of those is
 * written. Merging the two shapes under one flag would make `scan` dispatch
 * on the artifact it was handed, and would let a config-requirement report
 * be read as claim verdicts by accident.
 */
export interface ClaimReport {
  schema: "aee-claims/v1";
  /** The repository the verdicts are about. */
  repo: string;
  /** Which decision was made. */
  decision: "claim-truth";
  /** The model that was asked, or "" when no model was asked. */
  model: string;
  /** Who answered. */
  answeredBy: "model" | "baseline";
  /** How the answerer was chosen. */
  routedBy: "labelled set" | "default";
  /** The number of documented claims the decision was made about. */
  claims: number;
  /** The cost of the decision, in dollars. */
  cost: number;
  verdicts: ClaimReportVerdict[];
}

/** One claim verdict, with the deterministic baseline's answer beside it. */
export interface ClaimReportVerdict {
  /** The identifier of the claim, stable across runs. */
  id: string;
  /**
   * The claim kind. Absent means a documented default, the only kind the
   * first artifacts carried.
   */
  kind?: "env-default" | "env-optional";
  /** The configuration variable the claim is about. */
  variable: string;
  /** The value the document names: a default, or `optional`. */
  documentedValue: string;
  /** The value the code uses, or null when no value could be resolved. */
  codeValue: string | null;
  /** Whether the code contradicts the documented value. */
  contradicted: boolean;
  /** The probability that the claim is true. */
  probability: number;
  /** Why the answerer decided. */
  reason: string;
  /** The document the claim is in. */
  file: string;
  /** The line the claim is on. */
  line: number;
  /** The file that writes the value the code uses, or null. */
  codeFile: string | null;
  /** The line that writes the value the code uses, or null. */
  codeLine: number | null;
  /** The deterministic baseline's probability that the claim is true. */
  baselineProbability: number;
  /** Why the baseline decided. */
  baselineReason: string;
}

/** One verdict, with the deterministic baseline's answer beside it. */
export interface DecisionVerdict {
  /** The thing the decision was about. */
  name: string;
  /** The probability that it is required. */
  probability: number;
  /** Whether the answer is yes. */
  required: boolean;
  /** The files that read it. */
  files: string[];
  /** Why the answerer decided. */
  reason: string;
  /** The deterministic baseline's probability. */
  baselineProbability: number;
  /** Why the baseline decided. */
  baselineReason: string;
}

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

import type { Measurement } from "./evaluate.js";

/** Which answer the tool used, and why. */
export interface RouterDecision {
  decision: string;
  /** Whether the decision model or the deterministic baseline answered. */
  use: "model" | "baseline";
  reason: string;
  model: Measurement;
  baseline: Measurement;
  /** How much better the model had to be to be used. */
  margin: number;
}

/**
 * Choose between the decision model and the deterministic baseline.
 *
 * The rule is the one this project has used everywhere else: a decision model
 * earns its seat or loses it. It is used only when it is measurably better
 * and never worse, and when it loses, the report says that the baseline
 * answered.
 */
export function route(
  decision: string,
  model: Measurement,
  baseline: Measurement,
  margin = 0.02,
): RouterDecision {
  if (model.cases === 0) {
    return {
      decision,
      use: "baseline",
      reason:
        "there was no labelled case to measure the decision model against",
      model,
      baseline,
      margin,
    };
  }
  if (baseline.cases === 0) {
    return {
      decision,
      use: "model",
      reason: "the baseline cannot answer this decision at all",
      model,
      baseline,
      margin,
    };
  }
  const better = baseline.brier - model.brier;
  const notWorse = model.accuracy >= baseline.accuracy;
  if (better >= margin && notWorse) {
    return {
      decision,
      use: "model",
      reason: `the decision model has a Brier score of ${model.brier} against the baseline's ${baseline.brier}, and its accuracy is not worse`,
      model,
      baseline,
      margin,
    };
  }
  const reason = notWorse
    ? `the decision model's Brier score of ${model.brier} is not better than the baseline's ${baseline.brier} by the margin of ${margin}`
    : `the decision model's accuracy of ${model.accuracy} is worse than the baseline's ${baseline.accuracy}`;
  return { decision, use: "baseline", reason, model, baseline, margin };
}

/** One labelled case. The label is the truth the decision is measured against. */
export interface LabelledCase {
  id: string;
  /** The decision the case belongs to. */
  decision: string;
  /** The entity the decision is about. */
  entity: string;
  /** The evidence given to the decision model. */
  evidence: string;
  /** One for required, zero for not required. */
  label: number;
}

/** One prediction, with the label it is measured against. */
export interface Prediction {
  id: string;
  probability: number;
  label: number;
  /** Whether the probability fell on the right side of one half. */
  correct: boolean;
}

export interface Measurement {
  cases: number;
  accuracy: number;
  /**
   * The mean of the recall of each class.
   *
   * Plain accuracy rewards a set that says "optional" every time when most
   * variables are optional. Balanced accuracy does not.
   */
  balancedAccuracy: number;
  /** The share of cases whose label is one. */
  positiveRate: number;
  /** The mean squared error of the probability. */
  brier: number;
  /** The expected gap between the stated confidence and the observed rate. */
  calibrationError: number;
  cost: number;
  costPerCase: number;
  predictions: Prediction[];
}

/**
 * The accuracy, the Brier score and the calibration error of a set of
 * probabilities.
 *
 * The Brier score is the number that matters. Accuracy alone rewards a model
 * that is confidently wrong as much as one that is confidently right, and a
 * decision model that says "yes" to everything scores well on accuracy and
 * badly on the Brier score. The calibration error says whether a probability
 * of 0.8 happens eighty percent of the time.
 */
export function measure(
  cases: LabelledCase[],
  probabilities: number[],
  cost = 0,
): Measurement {
  const predictions: Prediction[] = cases.map((entry, index) => {
    const probability = probabilities[index] ?? 0.5;
    return {
      id: entry.id,
      probability,
      label: entry.label,
      correct: (probability >= 0.5 ? 1 : 0) === entry.label,
    };
  });
  const count = predictions.length;
  if (count === 0) {
    return {
      cases: 0,
      accuracy: 0,
      balancedAccuracy: 0,
      positiveRate: 0,
      brier: 0,
      calibrationError: 0,
      cost,
      costPerCase: 0,
      predictions: [],
    };
  }
  const accuracy = predictions.filter((p) => p.correct).length / count;
  const positives = predictions.filter((p) => p.label === 1);
  const negatives = predictions.filter((p) => p.label === 0);
  const recallOf = (group: Prediction[]): number =>
    group.length === 0
      ? 0
      : group.filter((p) => p.correct).length / group.length;
  const balancedAccuracy =
    positives.length === 0 && negatives.length === 0
      ? 0
      : (recallOf(positives) + recallOf(negatives)) / 2;
  const brier =
    predictions.reduce((sum, p) => sum + (p.probability - p.label) ** 2, 0) /
    count;
  return {
    cases: count,
    accuracy: Number(accuracy.toFixed(4)),
    balancedAccuracy: Number(balancedAccuracy.toFixed(4)),
    positiveRate: Number((positives.length / count).toFixed(4)),
    brier: Number(brier.toFixed(4)),
    calibrationError: Number(calibrationError(predictions).toFixed(4)),
    cost: Number(cost.toFixed(6)),
    costPerCase: Number((cost / count).toFixed(6)),
    predictions,
  };
}

/**
 * The expected calibration error.
 *
 * The predictions are put into ten bins by their probability. Each bin is
 * compared with the rate at which the labels agreed, and the gaps are
 * averaged over the cases.
 */
export function calibrationError(predictions: Prediction[], bins = 10): number {
  if (predictions.length === 0) return 0;
  const buckets: Prediction[][] = Array.from({ length: bins }, () => []);
  for (const prediction of predictions) {
    const index = Math.min(bins - 1, Math.floor(prediction.probability * bins));
    buckets[index]?.push(prediction);
  }
  let total = 0;
  for (const bucket of buckets) {
    if (bucket.length === 0) continue;
    const mean =
      bucket.reduce((sum, p) => sum + p.probability, 0) / bucket.length;
    // The observed rate is how often the positive label held in this bin, not
    // how often the prediction was right. A prediction of 0.8 that is right
    // eight times out of ten has a positive rate of one in ten.
    const observed = bucket.filter((p) => p.label === 1).length / bucket.length;
    total += Math.abs(mean - observed) * (bucket.length / predictions.length);
  }
  return total;
}

/** The macro F1 of a set of predicted classes against the labels. */
export function macroF1(
  cases: LabelledCase[],
  predicted: string[],
  labels: string[],
): number {
  const classes = new Set([...labels, ...predicted]);
  let total = 0;
  for (const name of classes) {
    let truePositive = 0;
    let falsePositive = 0;
    let falseNegative = 0;
    for (let index = 0; index < cases.length; index++) {
      const actual = labels[index] === name;
      const guess = predicted[index] === name;
      if (actual && guess) truePositive++;
      else if (!actual && guess) falsePositive++;
      else if (actual && !guess) falseNegative++;
    }
    const precision =
      truePositive + falsePositive === 0
        ? 0
        : truePositive / (truePositive + falsePositive);
    const recall =
      truePositive + falseNegative === 0
        ? 0
        : truePositive / (truePositive + falseNegative);
    const f1 =
      precision + recall === 0
        ? 0
        : (2 * precision * recall) / (precision + recall);
    total += f1;
  }
  return classes.size === 0 ? 0 : total / classes.size;
}

import type { CheckId, PillarId, Scorecard } from "@aee/core";

/**
 * The evidence a scan was built from, as a baseline records it.
 *
 * A score is a statement about a measurement, not only about a repository:
 * the same repository scores differently with and without the probe,
 * decision and claim tiers merged in. Recording what produced the number is
 * what lets a later `diff` tell a repository change from a measurement
 * change.
 *
 * Only the identity of each artifact is recorded, not its results. The probe
 * results (success rate, coverage) and the decision verdicts are the
 * measurement itself, so they are free to differ between a baseline and the
 * scan diffed against it. The model and the repeat count are not results:
 * they decide what the measurement was.
 */
export interface BaselineEvidence {
  probe: {
    /** The models the probe evidence came from, sorted. */
    models: string[];
    repeats: number;
  } | null;
  decisions: {
    model: string;
    answeredBy: "model" | "baseline";
    routedBy: "labelled set" | "default";
  } | null;
  /**
   * The claim evidence, when recorded. Optional because baselines written
   * before the claim tier merged carry no field for it and read back as
   * built with none.
   */
  claims?: {
    model: string;
    answeredBy: "model" | "baseline";
    routedBy: "labelled set" | "default";
  } | null;
}

export interface Baseline {
  schema: "aee-baseline/v1";
  repo: string;
  inputDigest: string;
  score: number;
  level: number;
  blockers: CheckId[];
  pillars: { id: PillarId; score: number | null }[];
  evidence: BaselineEvidence;
}

/** A baseline file as it may be read back: `evidence` arrived after `v1`. */
export type BaselineFile = Omit<Baseline, "evidence"> & {
  evidence?: BaselineEvidence;
};

/** The parts of a scorecard a baseline and a diff are built from. */
export interface ScorecardForBaseline {
  repo: { name: string };
  inputDigest: string;
  score: number;
  level: number;
  blockers: CheckId[];
  pillars: { id: PillarId; score: number | null }[];
  calibration: Scorecard["calibration"];
}

/** The evidence a scorecard was built from, or `null` per tier it did not use. */
export function evidenceOf(
  calibration: Scorecard["calibration"],
): BaselineEvidence {
  const probe = calibration.probeEvidence;
  const decisions = calibration.decisionEvidence;
  const claims = calibration.claimEvidence;
  return {
    probe: probe
      ? { models: [...probe.models].sort(), repeats: probe.repeats }
      : null,
    decisions: decisions
      ? {
          model: decisions.model,
          answeredBy: decisions.answeredBy,
          routedBy: decisions.routedBy,
        }
      : null,
    claims: claims
      ? {
          model: claims.model,
          answeredBy: claims.answeredBy,
          routedBy: claims.routedBy,
        }
      : null,
  };
}

/**
 * Read recorded evidence back, tolerating baselines written before evidence
 * was recorded.
 *
 * `aee-baseline/v1` gained the `evidence` field without a schema change, so
 * a file with no field is read as built with no probe, decision or claim
 * evidence, which is how every pre-existing baseline was diffed. Regenerating
 * such a baseline records the evidence it was built from.
 */
export function normalizeEvidence(
  evidence: BaselineEvidence | undefined | null,
): BaselineEvidence {
  if (!evidence) return { probe: null, decisions: null, claims: null };
  return {
    probe: evidence.probe
      ? {
          models: [...evidence.probe.models].sort(),
          repeats: evidence.probe.repeats,
        }
      : null,
    decisions: evidence.decisions ? { ...evidence.decisions } : null,
    claims: evidence.claims ? { ...evidence.claims } : null,
  };
}

function probeDescription(probe: BaselineEvidence["probe"]): string {
  if (!probe) return "no probe report";
  return `a probe report (models: ${probe.models.join(", ")}; repeats: ${probe.repeats})`;
}

function decisionsDescription(
  decisions: BaselineEvidence["decisions"],
): string {
  if (!decisions) return "no decision report";
  return `a decision report (model: ${decisions.model}; answered by: ${decisions.answeredBy}; routed by: ${decisions.routedBy})`;
}

function claimsDescription(claims: BaselineEvidence["claims"]): string {
  if (!claims) return "no claim report";
  return claims.model
    ? `a claim report (model: ${claims.model}; answered by: ${claims.answeredBy}; routed by: ${claims.routedBy})`
    : `a claim report (answered by: ${claims.answeredBy}; routed by: ${claims.routedBy})`;
}

/**
 * What differs between the evidence a baseline was built from and the
 * evidence a current scan was built from. Empty when the two scans measured
 * the repository the same way, so their scores are comparable.
 *
 * Each difference names the artifacts on both sides and how to fix it, so a
 * refusal reads as an instruction rather than a score fall.
 */
export function evidenceDifferences(
  baseline: BaselineEvidence,
  current: BaselineEvidence,
): string[] {
  const differences: string[] = [];

  if (baseline.probe && !current.probe) {
    differences.push(
      `probe evidence differs: the baseline was built with ${probeDescription(baseline.probe)} but this scan has none; pass the same --probe <file> to diff, or regenerate the baseline`,
    );
  } else if (!baseline.probe && current.probe) {
    differences.push(
      `probe evidence differs: the baseline was built with no probe report but this scan has ${probeDescription(current.probe)}; drop --probe, or regenerate the baseline`,
    );
  } else if (baseline.probe && current.probe) {
    const baselineModels = [...baseline.probe.models].sort().join(", ");
    const currentModels = [...current.probe.models].sort().join(", ");
    if (baselineModels !== currentModels) {
      differences.push(
        `probe evidence differs: the baseline was built with model(s) ${baselineModels} but this scan used ${currentModels}; the probe model is part of the measurement`,
      );
    }
    if (baseline.probe.repeats !== current.probe.repeats) {
      differences.push(
        `probe evidence differs: the baseline was built with ${baseline.probe.repeats} repeat(s) but this scan used ${current.probe.repeats}`,
      );
    }
  }

  if (baseline.decisions && !current.decisions) {
    differences.push(
      `decision evidence differs: the baseline was built with ${decisionsDescription(baseline.decisions)} but this scan has none; pass the same --decisions <file> to diff, or regenerate the baseline`,
    );
  } else if (!baseline.decisions && current.decisions) {
    differences.push(
      `decision evidence differs: the baseline was built with no decision report but this scan has ${decisionsDescription(current.decisions)}; drop --decisions, or regenerate the baseline`,
    );
  } else if (baseline.decisions && current.decisions) {
    if (baseline.decisions.model !== current.decisions.model) {
      differences.push(
        `decision evidence differs: the baseline was built with model ${baseline.decisions.model} but this scan used ${current.decisions.model}; the decision model is part of the measurement`,
      );
    }
    if (baseline.decisions.answeredBy !== current.decisions.answeredBy) {
      differences.push(
        `decision evidence differs: the baseline was answered by the ${baseline.decisions.answeredBy} but this scan was answered by the ${current.decisions.answeredBy}`,
      );
    }
    if (baseline.decisions.routedBy !== current.decisions.routedBy) {
      differences.push(
        `decision evidence differs: the baseline answerer was routed by the ${baseline.decisions.routedBy} but this scan's was routed by the ${current.decisions.routedBy}`,
      );
    }
  }

  const baselineClaims = baseline.claims ?? null;
  const currentClaims = current.claims ?? null;
  if (baselineClaims && !currentClaims) {
    differences.push(
      `claim evidence differs: the baseline was built with ${claimsDescription(baselineClaims)} but this scan has none; pass the same --claims <file> to diff, or regenerate the baseline`,
    );
  } else if (!baselineClaims && currentClaims) {
    differences.push(
      `claim evidence differs: the baseline was built with no claim report but this scan has ${claimsDescription(currentClaims)}; drop --claims, or regenerate the baseline`,
    );
  } else if (baselineClaims && currentClaims) {
    if (baselineClaims.model !== currentClaims.model) {
      differences.push(
        `claim evidence differs: the baseline was built with model ${baselineClaims.model || "(none)"} but this scan used ${currentClaims.model || "(none)"}; the claim model is part of the measurement`,
      );
    }
    if (baselineClaims.answeredBy !== currentClaims.answeredBy) {
      differences.push(
        `claim evidence differs: the baseline was answered by the ${baselineClaims.answeredBy} but this scan was answered by the ${currentClaims.answeredBy}`,
      );
    }
    if (baselineClaims.routedBy !== currentClaims.routedBy) {
      differences.push(
        `claim evidence differs: the baseline answerer was routed by the ${baselineClaims.routedBy} but this scan's was routed by the ${currentClaims.routedBy}`,
      );
    }
  }

  return differences;
}

export interface PillarDelta {
  id: PillarId;
  previousScore: number;
  currentScore: number;
  delta: number;
}

export interface NotComparablePillar {
  id: PillarId;
  previousScore: number | null;
  currentScore: number | null;
  reason: string;
}

/**
 * Compare pillars by id, never by position in the array.
 *
 * A pillar measured on one side only has no counterpart to subtract from:
 * treating the missing score as 0 manufactures a delta out of a change in
 * evidence. Such a pillar is reported as not comparable instead. A pillar
 * measured on neither side is omitted, as it was before: no delta, and
 * nothing to report.
 */
export function comparePillars(
  previous: { id: PillarId; score: number | null }[],
  current: { id: PillarId; score: number | null }[],
): {
  pillarDeltas: PillarDelta[];
  notComparablePillars: NotComparablePillar[];
} {
  const previousById = new Map(previous.map((p) => [p.id, p.score]));
  const currentById = new Map(current.map((p) => [p.id, p.score]));
  const ids = [
    ...currentById.keys(),
    ...[...previousById.keys()].filter((id) => !currentById.has(id)),
  ];

  const pillarDeltas: PillarDelta[] = [];
  const notComparablePillars: NotComparablePillar[] = [];
  for (const id of ids) {
    const previousScore = previousById.get(id) ?? null;
    const currentScore = currentById.get(id) ?? null;
    if (previousScore !== null && currentScore !== null) {
      const delta = currentScore - previousScore;
      if (delta !== 0) {
        pillarDeltas.push({ id, previousScore, currentScore, delta });
      }
    } else if (previousScore !== null) {
      notComparablePillars.push({
        id,
        previousScore,
        currentScore,
        reason: "measured in the baseline only",
      });
    } else if (currentScore !== null) {
      notComparablePillars.push({
        id,
        previousScore,
        currentScore,
        reason: "measured in the current scan only",
      });
    }
  }
  return { pillarDeltas, notComparablePillars };
}

export interface DiffReport {
  repo: string;
  /** False when the evidence sets differ, so no delta below means anything. */
  comparable: boolean;
  evidenceDifferences: string[];
  baselineEvidence: BaselineEvidence;
  currentEvidence: BaselineEvidence;
  previousScore: number;
  score: number;
  /**
   * Null when not comparable, or while any pillar is: an incomparable diff
   * reports no score fall, and neither does a composite renormalized over
   * different measured pillar sets on the two sides.
   */
  delta: number | null;
  level: { previous: number; current: number };
  pillarDeltas: PillarDelta[];
  notComparablePillars: NotComparablePillar[];
  newBlockers: CheckId[];
}

/**
 * Compare a current scan against a baseline.
 *
 * When the evidence sets differ the comparison is refused: `comparable` is
 * false, `delta` is null, and `evidenceDifferences` names each difference.
 * When they match, pillar deltas compare by id and a new blocker is listed
 * even when the score holds, because a blocker is a regression the composite
 * score can hide by moving another pillar the other way. The composite
 * `delta` is null while any pillar is not comparable: both composites are
 * renormalized over their own measured pillars, so subtracting them would
 * report the change in measured set as a score change.
 */
export function buildDiff(
  previous: BaselineFile,
  current: ScorecardForBaseline,
): DiffReport {
  const baselineEvidence = normalizeEvidence(previous.evidence);
  const currentEvidence = evidenceOf(current.calibration);
  const differences = evidenceDifferences(baselineEvidence, currentEvidence);
  const comparable = differences.length === 0;

  const base = {
    repo: current.repo.name,
    comparable,
    evidenceDifferences: differences,
    baselineEvidence,
    currentEvidence,
    previousScore: previous.score,
    score: current.score,
    level: { previous: previous.level, current: current.level },
  };
  if (!comparable) {
    return {
      ...base,
      delta: null,
      pillarDeltas: [],
      notComparablePillars: [],
      newBlockers: [],
    };
  }

  const { pillarDeltas, notComparablePillars } = comparePillars(
    previous.pillars,
    current.pillars,
  );
  return {
    ...base,
    delta:
      notComparablePillars.length > 0 ? null : current.score - previous.score,
    pillarDeltas,
    notComparablePillars,
    newBlockers: current.blockers.filter((b) => !previous.blockers.includes(b)),
  };
}

/**
 * A diff fails on incomparable evidence, a score fall, or a new blocker.
 *
 * While the composite delta is null because a pillar is not comparable, a
 * fall in a pillar measured on both sides still fails the diff: the
 * renormalized composite cannot speak for those pillars, but their own
 * like-for-like deltas can.
 */
export function diffFailed(report: DiffReport): boolean {
  return (
    !report.comparable ||
    (report.delta !== null && report.delta < 0) ||
    (report.delta === null &&
      report.comparable &&
      report.pillarDeltas.some((p) => p.delta < 0)) ||
    report.newBlockers.length > 0
  );
}

/** The baseline file for a scorecard, evidence included. */
export function baselineOf(scorecard: ScorecardForBaseline): Baseline {
  return {
    schema: "aee-baseline/v1",
    repo: scorecard.repo.name,
    inputDigest: scorecard.inputDigest,
    score: scorecard.score,
    level: scorecard.level,
    blockers: scorecard.blockers,
    pillars: scorecard.pillars.map((p) => ({ id: p.id, score: p.score })),
    evidence: evidenceOf(scorecard.calibration),
  };
}

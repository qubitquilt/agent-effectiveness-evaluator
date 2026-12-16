import {
  DEFAULT_THRESHOLD_PROVENANCE,
  DEFAULT_THRESHOLD_STABILITY,
  DEFAULT_THRESHOLD_VALUES,
} from "./threshold-defaults.js";
import type {
  Band,
  BandWeightBasis,
  CalibrationInfo,
  CheckId,
  CheckResult,
  PillarId,
  PillarScore,
  ReadinessLevel,
  ReadinessLevelDefinition,
  ThresholdSet,
} from "./types.js";

/**
 * Exposure weight per band.
 *
 * These are policy values, not measurements. A band weight is exposure: the
 * probability that a task loads a document in the band, so a defect in it can
 * reach the agent. It is not severity (the harm when a defect is encountered)
 * and not ablation contribution (what removing the document changes in a pilot
 * arm). Those are three different quantities, and only exposure is set here.
 *
 * `always` and `repo` are 1.0 because an agent session loads those
 * unconditionally. `surface` and `active` are policy estimates of how often a
 * task reaches them; `archive` is set near zero because historical documents
 * are rarely needed for current work, even though they account for roughly a
 * third of raw defect counts. `BAND_WEIGHT_REASONS` holds the reason for each.
 */
export const BAND_WEIGHTS: Record<Band, number> = {
  always: 1.0,
  repo: 1.0,
  surface: 0.4,
  active: 0.25,
  archive: 0.05,
};

/**
 * Why each band weight is what it is.
 *
 * Every weight is a policy value, so each one carries the reason for the
 * policy rather than a pointer to an experiment. The pilot's arms are not the
 * experiment that could replace them: an arm measures the effect of removing
 * documentation, conditional on the model, while a weight is a load
 * probability.
 */
export const BAND_WEIGHT_REASONS: Record<Band, string> = {
  always:
    "a root agent guide and the root README are loaded at session start; exposure is 1 because every task carries them",
  repo: "repository-wide facts are consulted whenever a task needs them and must be looked up in the repository; 1 treats that lookup as certain so a repository-wide defect is never discounted",
  surface:
    "a surface README is loaded by a task that touches its surface; 0.4 reads as roughly two in five tasks touching any given surface, a policy estimate rather than a count",
  active:
    "other current documentation is read on demand, less often than a surface README; 0.25 reads as roughly one in four tasks loading any given active document",
  archive:
    "plans, ADRs, retros and audits describe decisions the code already absorbed and are opened only when a task routes through them; 0.05 reads as roughly one in twenty tasks, near zero but not zero because one can hold the only surviving record",
};

/**
 * The estimator that would measure load probability, replacing the policy.
 *
 * Load probability is P(document loaded | band, task kind, surface touched).
 * Recorded trajectories carry the files read per turn (#44), so the estimator
 * counts over existing recordings with bootstrap intervals, and new runs only
 * fill gaps. It is not the pilot's ablation arms, which measure contribution.
 */
export const BAND_WEIGHT_ESTIMATOR =
  "P(document loaded | band, task kind, surface touched), counted over the files read per turn in recorded trajectories, with bootstrap intervals";

/** Policy weights per pillar. `comprehension` needs Tier 2 and is excluded until then. */
export const PILLAR_WEIGHTS: Record<PillarId, number> = {
  orientation: 0.2,
  accuracy: 0.35,
  actionability: 0.2,
  coverage: 0.15,
  comprehension: 0.1,
};

/**
 * Readiness levels are gated: a level is only granted when it and every level
 * below it clear. This names the next thing to fix, which a score band cannot.
 */
export const READINESS_LEVELS: ReadinessLevelDefinition[] = [
  {
    level: 1,
    name: "Oriented",
    requires: ["entry-present"],
  },
  {
    level: 2,
    name: "Navigable",
    requires: ["entry-present", "link-integrity-always", "path-missing-always"],
  },
  {
    level: 3,
    name: "Actionable",
    requires: [
      "entry-present",
      "link-integrity-always",
      "path-missing-always",
      "command-claim-always",
      "setup-commands-resolve",
      "build-test-targets",
    ],
  },
  {
    level: 4,
    name: "Complete",
    requires: [
      "entry-present",
      "link-integrity-always",
      "path-missing-always",
      "command-claim-always",
      "setup-commands-resolve",
      "build-test-targets",
      "service-documented",
      "surface-documented",
      "entry-reachability",
    ],
  },
  {
    level: 5,
    name: "Trustworthy",
    requires: [
      "entry-present",
      "link-integrity-always",
      "path-missing-always",
      "command-claim-always",
      "setup-commands-resolve",
      "build-test-targets",
      "service-documented",
      "surface-documented",
      "entry-reachability",
      "link-anchor-always",
      "env-documented",
      "probe-coverage",
      "probe-success",
      "trip-rate",
    ],
  },
];

/** Checks whose failure makes a repository unfit for agentic work as it stands. */
const BLOCKER_CHECKS: CheckId[] = ["entry-present", "setup-commands-resolve"];

export interface PillarComputation {
  pillars: PillarScore[];
  score: number;
  /** Pillars excluded from the composite because they were not measured. */
  excluded: PillarId[];
}

/**
 * Score the measured pillars and renormalize over them.
 *
 * A pillar that was not measured is excluded from the composite entirely
 * rather than counted as zero. The report states the exclusion, so a score is
 * never quietly lower than the evidence supports.
 */
export function computeScore(checks: CheckResult[]): PillarComputation {
  const pillarIds = Object.keys(PILLAR_WEIGHTS) as PillarId[];
  const pillars: PillarScore[] = [];
  const excluded: PillarId[] = [];

  for (const id of pillarIds) {
    const own = checks.filter((c) => c.pillar === id);
    const applicable = own.filter((c) => c.applicable);
    if (applicable.length === 0) {
      excluded.push(id);
      pillars.push({
        id,
        score: null,
        weight: PILLAR_WEIGHTS[id],
        checks: 0,
        passed: 0,
        note: own.length === 0 ? "no checks defined" : "no applicable checks",
      });
      continue;
    }
    let weighted = 0;
    let total = 0;
    for (const check of applicable) {
      const w = BAND_WEIGHTS[check.band];
      total += w;
      if (check.pass) weighted += w;
    }
    pillars.push({
      id,
      score: Math.round((100 * weighted) / total),
      weight: PILLAR_WEIGHTS[id],
      checks: applicable.length,
      passed: applicable.filter((c) => c.pass).length,
    });
  }

  const measured = pillars.filter((p) => p.score !== null);
  const weightSum = measured.reduce((a, p) => a + p.weight, 0);
  const score =
    weightSum === 0
      ? 0
      : Math.round(
          measured.reduce((a, p) => a + p.weight * (p.score as number), 0) /
            weightSum,
        );

  return { pillars, score, excluded };
}

export interface LevelComputation {
  level: ReadinessLevel;
  name: string;
  /** Checks that stand between this repository and the next level. */
  blockingNextLevel: CheckId[];
  blockers: CheckId[];
}

/**
 * Grant the highest gated level that fully clears, and report what blocks the
 * next one. A blocker caps the level at the point where it was introduced.
 */
export function computeLevel(
  checks: CheckResult[],
  blockers: CheckId[],
): LevelComputation {
  const byId = new Map(checks.map((c) => [c.id, c]));
  let granted: ReadinessLevel | 0 = 0;
  let name = "Not oriented";
  let blockingNextLevel: CheckId[] = [];

  for (const def of READINESS_LEVELS) {
    const unmet = def.requires.filter((id) => {
      const check = byId.get(id);
      // A gate that was never evaluated cannot grant the level. A gate that
      // does not apply to this repository cannot block it.
      if (!check) return true;
      if (!check.applicable) return false;
      return !check.pass;
    });
    if (unmet.length === 0) {
      granted = def.level;
      name = def.name;
      continue;
    }
    blockingNextLevel = unmet;
    break;
  }

  const effective: ReadinessLevel = granted === 0 ? 1 : granted;
  const next = READINESS_LEVELS.find((d) => d.level === effective + 1);
  const nextBlocking =
    next === undefined
      ? []
      : next.requires.filter((id) => {
          const check = byId.get(id);
          if (!check) return true;
          if (!check.applicable) return false;
          return !check.pass;
        });

  return {
    level: effective,
    name,
    blockingNextLevel:
      nextBlocking.length > 0 ? nextBlocking : blockingNextLevel,
    blockers,
  };
}

/**
 * Which checks count as blockers.
 *
 * A failed check is a blocker when it is registered as one, or when the
 * `env-documented` check reports that most of the configuration surface is
 * undocumented, which makes setup impossible to complete.
 */
export function computeBlockers(
  checks: CheckResult[],
  envBlockerPercent: number,
): CheckId[] {
  const blockers = new Set<CheckId>();
  for (const check of checks) {
    if (check.applicable && check.pass) continue;
    if (BLOCKER_CHECKS.includes(check.id)) blockers.add(check.id);
    if (check.id === "env-documented") {
      const match = /\((\d+)%\)/.exec(check.detail);
      if (match && Number(match[1]) >= envBlockerPercent)
        blockers.add(check.id);
    }
  }
  return [...blockers];
}

/**
 * Max score change when any single pillar weight moves by plus or minus 20%.
 *
 * Reported in every scorecard so a reader knows whether the ranking depends on
 * the weight choices.
 */
export function weightSensitivity(checks: CheckResult[]): number {
  const base = computeScore(checks).score;
  let maxDelta = 0;
  for (const id of Object.keys(PILLAR_WEIGHTS) as PillarId[]) {
    for (const factor of [0.8, 1.2]) {
      const scaled: Record<PillarId, number> = { ...PILLAR_WEIGHTS };
      scaled[id] = PILLAR_WEIGHTS[id] * factor;
      const total = Object.values(scaled).reduce((a, b) => a + b, 0);
      for (const key of Object.keys(scaled) as PillarId[])
        scaled[key] = scaled[key] / total;
      const delta = Math.abs(computeScoreWithWeights(checks, scaled) - base);
      if (delta > maxDelta) maxDelta = delta;
    }
  }
  return maxDelta;
}

export function computeScoreWithWeights(
  checks: CheckResult[],
  weights: Record<PillarId, number>,
): number {
  const pillarIds = Object.keys(weights) as PillarId[];
  const scores: { id: PillarId; score: number; weight: number }[] = [];
  for (const id of pillarIds) {
    const applicable = checks.filter((c) => c.pillar === id && c.applicable);
    if (applicable.length === 0) continue;
    let weighted = 0;
    let total = 0;
    for (const check of applicable) {
      const w = BAND_WEIGHTS[check.band];
      total += w;
      if (check.pass) weighted += w;
    }
    scores.push({ id, score: (100 * weighted) / total, weight: weights[id] });
  }
  const weightSum = scores.reduce((a, p) => a + p.weight, 0);
  if (weightSum === 0) return 0;
  return Math.round(
    scores.reduce((a, p) => a + p.weight * p.score, 0) / weightSum,
  );
}

/** Build the calibration block that ships in every report. */
export function buildCalibration(
  calibrationSet: string,
  calibrationSize: number,
): CalibrationInfo {
  const bandWeights: BandWeightBasis[] = (
    Object.keys(BAND_WEIGHTS) as Band[]
  ).map((band) => ({
    band,
    value: BAND_WEIGHTS[band],
    basis: "policy",
    reason: BAND_WEIGHT_REASONS[band],
  }));
  const bandWeightEstimator = bandWeights.some(
    (weight) => weight.basis === "policy",
  )
    ? BAND_WEIGHT_ESTIMATOR
    : undefined;
  return {
    calibrationSet,
    calibrationSize,
    bandWeights,
    bandWeightEstimator,
    weightSensitivityPoints: 0,
  };
}

/**
 * The thresholds a scan falls back to when the calibration file is missing.
 *
 * The numbers come from `threshold-defaults.ts`, which the calibration writes
 * from the same measurement as `evals/thresholds.json`, so the fallback and
 * the shipped file are one calibration output in two places, not two
 * calibrations. A test asserts they agree, provenance strings included.
 */
export function defaultThresholds(
  provenance?: Record<string, string>,
): ThresholdSet {
  return {
    pathMissingPer1k: DEFAULT_THRESHOLD_VALUES.pathMissingPer1k,
    pathAmbiguousPer1k: DEFAULT_THRESHOLD_VALUES.pathAmbiguousPer1k,
    entryMinLines: DEFAULT_THRESHOLD_VALUES.entryMinLines,
    entryMaxLines: DEFAULT_THRESHOLD_VALUES.entryMaxLines,
    entryDuplicateRatio: DEFAULT_THRESHOLD_VALUES.entryDuplicateRatio,
    envBlockerPercent: DEFAULT_THRESHOLD_VALUES.envBlockerPercent,
    probeCoverageMin: DEFAULT_THRESHOLD_VALUES.probeCoverageMin,
    probeSuccessMin: DEFAULT_THRESHOLD_VALUES.probeSuccessMin,
    probeTripMax: DEFAULT_THRESHOLD_VALUES.probeTripMax,
    calibrationSet: DEFAULT_THRESHOLD_VALUES.calibrationSet,
    calibrationSize: DEFAULT_THRESHOLD_VALUES.calibrationSize,
    stability: Object.fromEntries(
      Object.entries(DEFAULT_THRESHOLD_STABILITY).map(([key, value]) => [
        key,
        { ...value },
      ]),
    ),
    provenance:
      provenance && Object.keys(provenance).length > 0
        ? provenance
        : { ...DEFAULT_THRESHOLD_PROVENANCE },
  };
}

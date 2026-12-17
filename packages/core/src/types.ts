/**
 * Core vocabulary for AEE.
 *
 * The unit of measurement is a *check result*: one boolean per check, with the
 * band it examined attached. Bands carry the exposure weight, so the same
 * defect class costs more when it sits in a document an agent always loads.
 */

/** How badly a defect hurts an agent that hits it. */
export type Severity = "blocker" | "degrade" | "cosmetic";

/**
 * How likely an agent is to load the document a defect lives in.
 *
 * - `always`  root agent entry files (AGENTS.md, CLAUDE.md, GEMINI.md, README.md)
 * - `repo`    repo-wide facts: env vars, services, packages
 * - `surface` a surface README, loaded for tasks touching that surface
 * - `active`  other current documentation, loaded on demand
 * - `archive` plans, ADRs, retros, audits: historical, rarely needed
 */
export type Band = "always" | "repo" | "surface" | "active" | "archive";

export type PillarId =
  "orientation" | "accuracy" | "actionability" | "coverage" | "comprehension";

/** Every check AEE evaluates. A check is a defect class observed in one band. */
export type CheckId =
  | "entry-present"
  | "agent-entry-file"
  | "entry-size"
  | "entry-duplication"
  | "entry-reachability"
  | "link-integrity-always"
  | "link-anchor-always"
  | "path-missing-always"
  | "command-claim-always"
  | "path-missing-rate"
  | "path-ambiguous-rate"
  | "env-documented"
  | "env-required-documented"
  | "env-defaults-accurate"
  | "env-optional-accurate"
  | "setup-commands-resolve"
  | "build-test-targets"
  | "lint-command-declared"
  | "service-documented"
  | "surface-documented"
  | "assumption-register"
  | "probe-coverage"
  | "probe-success"
  | "trip-rate";

/** A single defect, located and classified. */
export interface Finding {
  check: CheckId;
  severity: Severity;
  /** Repository-relative path, or null for a repo-wide finding. */
  file: string | null;
  line: number | null;
  detail: string;
  /** The literal text that triggered the finding. */
  evidence: string | null;
  band: Band;
}

/** The outcome of evaluating one check against one repository. */
export interface CheckResult {
  id: CheckId;
  pillar: PillarId;
  title: string;
  /** False when the check could not run (the repo has no skills, no services). */
  applicable: boolean;
  pass: boolean;
  detail: string;
  band: Band;
  /** Findings that caused a failure. Empty when the check passed. */
  findings: Finding[];
}

/** A pillar's score. `score` is null when the pillar was not measured. */
export interface PillarScore {
  id: PillarId;
  score: number | null;
  weight: number;
  /** Number of applicable checks. */
  checks: number;
  /** Number of applicable checks that passed. */
  passed: number;
  /** Why the pillar was not measured, when it was not. */
  note?: string;
}

/** Readiness level. Gated: a level requires every level below it to clear. */
export type ReadinessLevel = 1 | 2 | 3 | 4 | 5;

export interface ReadinessLevelDefinition {
  level: ReadinessLevel;
  name: string;
  /** Every check that must pass for this level, including the levels below. */
  requires: CheckId[];
}

/** A scorecard is the complete output of one scan. */
export interface Scorecard {
  schema: "aee-report/v1";
  repo: RepoSummary;
  /** Hash of the evaluated inputs. Identical input must yield an identical score. */
  inputDigest: string;
  score: number;
  level: ReadinessLevel;
  levelName: string;
  /** Checks that block the next level up. */
  blockingNextLevel: CheckId[];
  blockers: CheckId[];
  pillars: PillarScore[];
  checks: CheckResult[];
  findings: Finding[];
  /** Pillars and checks that were not measured, and why. */
  notMeasured: { pillar?: PillarId; check?: CheckId; reason: string }[];
  /** Counters that describe how much of the repo was actually examined. */
  coverage: CoverageStats;
  /** The thresholds in force, and where they came from. */
  thresholds: ThresholdSet;
  calibration: CalibrationInfo;
}

export interface RepoSummary {
  root: string;
  name: string;
  files: number;
  docs: number;
  surfaces: number;
  services: number;
  commands: number;
  configVars: number;
}

export interface CoverageStats {
  files: number;
  docs: number;
  links: number;
  anchors: number;
  pathClaims: number;
  commands: number;
  configVars: number;
  services: number;
  packages: number;
  checksApplicable: number;
  checksTotal: number;
  /** Findings per band. */
  findingsByBand: Record<Band, number>;
}

/** Percentile stability ranges for one derived threshold. */
export interface ThresholdStability {
  /** Smallest derived threshold over every leave-one-out set. */
  leaveOneOutMin: number;
  /** Largest derived threshold over every leave-one-out set. */
  leaveOneOutMax: number;
  /** Lower bound of the bootstrap interval. */
  bootstrapLow: number;
  /** Upper bound of the bootstrap interval. */
  bootstrapHigh: number;
}

export interface ThresholdSet {
  /** Max missing-path rate per 1000 path claims before the check fails. */
  pathMissingPer1k: number;
  /** Max ambiguous-path rate per 1000 path claims before the check fails. */
  pathAmbiguousPer1k: number;
  /** Entry file size bounds, in lines. */
  entryMinLines: number;
  entryMaxLines: number;
  /** Jaccard similarity above which two entry files count as duplicates. */
  entryDuplicateRatio: number;
  /** Percentage of config vars undocumented above which env-documented is a blocker. */
  envBlockerPercent: number;
  /** The share of the probed areas the agent must handle at least once. */
  probeCoverageMin: number;
  /** The share of probes the agent must answer correctly. */
  probeSuccessMin: number;
  /** The trips per probe the agent may make. */
  probeTripMax: number;
  /** Where each threshold came from. */
  provenance: Record<string, string>;
  /** The calibration set these thresholds were derived from. */
  calibrationSet: string;
  /** How many repositories the calibration set holds. */
  calibrationSize: number;
  /**
   * How far a single repository can move each percentile threshold.
   *
   * `leaveOneOutMin`/`leaveOneOutMax` bound the derived threshold when one
   * repository at a time is removed. `bootstrapLow`/`bootstrapHigh` bound it
   * over resamples of the set. Published beside the thresholds so a reader
   * can tell a stable line from one that a single repository decides. Part of
   * the calibration output: the built-in defaults carry the same ranges, so a
   * fallback scan loses none of them.
   */
  stability?: Record<string, ThresholdStability>;
  /**
   * Where this set came from at scan time.
   *
   * `"calibration-file"` is the shipped `evals/thresholds.json`.
   * `"built-in-defaults"` means the file was missing and the scan fell back
   * to the defaults shipped in `packages/core`. The scorecard names the
   * fallback whenever this is set, so a fallback scan never reads as a
   * calibrated one.
   */
  thresholdSource?: "calibration-file" | "built-in-defaults";
}

/**
 * How one band weight was set.
 *
 * A weight is either a stated policy with the reason for it, or a measurement
 * with the provenance that produced it. The two are kept apart so a policy
 * value is never read as a measurement.
 */
export interface BandWeightBasis {
  band: Band;
  value: number;
  /** `policy` is a stated choice; `measured` is an estimate with provenance. */
  basis: "policy" | "measured";
  /**
   * Why the value is what it is: the reason for a policy, or the estimator and
   * interval that produced a measurement.
   */
  reason: string;
}

/** Declares which parameters are measured and which are stated policy. */
export interface CalibrationInfo {
  calibrationSet: string;
  calibrationSize: number;
  /**
   * The basis of every band weight. A weight is either a policy value with a
   * reason or a measured value with provenance, never an unexplained estimate.
   */
  bandWeights: BandWeightBasis[];
  /**
   * The estimator that would measure load probability, when a band weight is
   * still policy. It names the measurement that could replace the policy, not
   * an experiment that cannot.
   */
  bandWeightEstimator?: string;
  /** Max score change when any single pillar weight moves by +/-20%. */
  weightSensitivityPoints: number;
  /** What the probe tier measured, when it was merged into the score. */
  probeEvidence?: {
    models: string[];
    repeats: number;
    successRate: number;
    surfaceCoverage: number;
    documentationContribution: number | null;
  };
  /** What the decision tier measured, when it was merged into the score. */
  decisionEvidence?: {
    /** The model that was asked. */
    model: string;
    /** Who answered. */
    answeredBy: "model" | "baseline";
    /** How the answerer was chosen. */
    routedBy: "labelled set" | "default";
    /** The configuration variables the code cannot run without. */
    required: number;
    /** The ones of those that are documented. */
    documented: number;
    /** The cost of the decision, in dollars. */
    cost: number;
  };
  /** What the claim tier measured, when it was merged into the score. */
  claimEvidence?: {
    /** The model that was asked, or "" when no model was asked. */
    model: string;
    /** Who answered. */
    answeredBy: "model" | "baseline";
    /** How the answerer was chosen. */
    routedBy: "labelled set" | "default";
    /** The documented defaults the claim tier checked. */
    claims: number;
    /** The ones of those the code contradicts. */
    contradicted: number;
    /** The ones of those nobody could settle. */
    unsettled: number;
    /** The documented optional variables the claim tier checked. */
    optionalClaims?: number;
    /** The ones of those the code cannot run without. */
    optionalContradicted?: number;
    /** The ones of those nobody could settle. */
    optionalUnsettled?: number;
    /** The cost of the decision, in dollars. */
    cost: number;
  };
}

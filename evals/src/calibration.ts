import fs from "node:fs";
import path from "node:path";
import { buildModel, classifyRepository } from "@aee/discover";
import { runStaticAnalysis } from "@aee/static";

/**
 * The calibration set.
 *
 * Twenty-four repositories from four organisations, stratified by the
 * language and layout class `classifyRepository` reads off each model. The
 * set grew past the original eighteen `qubitquilt` repositories because a
 * percentile over one organisation's house style describes that style and
 * nothing else. Every scan carries the tag below and the size in its
 * calibration block, so a report always names the set its thresholds came
 * from.
 *
 * `path` is the directory under the calibration root (`~/code` by default),
 * which is not always `<organisation>/<repo>`: a repository cloned straight
 * into the root keeps its bare directory name here, and its organisation is
 * recorded separately.
 */
export interface CalibrationEntry {
  /** Directory under the calibration root, for example `qubitquilt/boop`. */
  path: string;
  /** The organisation that owns the repository. */
  organisation: string;
  /** The repository name, as it appears in the score table. */
  repo: string;
}

export const CALIBRATION_SET: CalibrationEntry[] = [
  // qubitquilt: the original eighteen.
  {
    path: "qubitquilt/ai-investment-calculator",
    organisation: "qubitquilt",
    repo: "ai-investment-calculator",
  },
  { path: "qubitquilt/boop", organisation: "qubitquilt", repo: "boop" },
  {
    path: "qubitquilt/booppr-web",
    organisation: "qubitquilt",
    repo: "booppr-web",
  },
  {
    path: "qubitquilt/career-canvas",
    organisation: "qubitquilt",
    repo: "career-canvas",
  },
  {
    path: "qubitquilt/chore-tracker",
    organisation: "qubitquilt",
    repo: "chore-tracker",
  },
  {
    path: "qubitquilt/dayone-monorepo",
    organisation: "qubitquilt",
    repo: "dayone-monorepo",
  },
  { path: "qubitquilt/GitLucky", organisation: "qubitquilt", repo: "GitLucky" },
  {
    path: "qubitquilt/mindful-mosaic",
    organisation: "qubitquilt",
    repo: "mindful-mosaic",
  },
  {
    path: "qubitquilt/nvr-backup",
    organisation: "qubitquilt",
    repo: "nvr-backup",
  },
  {
    path: "qubitquilt/openchamber-booppr",
    organisation: "qubitquilt",
    repo: "openchamber-booppr",
  },
  {
    path: "qubitquilt/openchamber-kaneo",
    organisation: "qubitquilt",
    repo: "openchamber-kaneo",
  },
  {
    path: "qubitquilt/pixel-quest",
    organisation: "qubitquilt",
    repo: "pixel-quest",
  },
  {
    path: "qubitquilt/pr-viewer",
    organisation: "qubitquilt",
    repo: "pr-viewer",
  },
  {
    path: "qubitquilt/qubit-quillt-web",
    organisation: "qubitquilt",
    repo: "qubit-quillt-web",
  },
  { path: "qubitquilt/runpacks", organisation: "qubitquilt", repo: "runpacks" },
  {
    path: "qubitquilt/simple-scavenger-hunt",
    organisation: "qubitquilt",
    repo: "simple-scavenger-hunt",
  },
  {
    path: "qubitquilt/SupaControl",
    organisation: "qubitquilt",
    repo: "SupaControl",
  },
  {
    path: "qubitquilt/wave-1-finding-identity",
    organisation: "qubitquilt",
    repo: "wave-1-finding-identity",
  },
  // michaelruelas: a second organisation, in other shapes than the first.
  {
    path: "michaelruelas/openchamber",
    organisation: "michaelruelas",
    repo: "openchamber",
  },
  {
    path: "michaelruelas/palletsmith",
    organisation: "michaelruelas",
    repo: "palletsmith",
  },
  {
    path: "michaelruelas/dotfiles",
    organisation: "michaelruelas",
    repo: "dotfiles",
  },
  {
    path: "michaelruelas/i-have-adhd",
    organisation: "michaelruelas",
    repo: "i-have-adhd",
  },
  // Two further organisations, cloned at the calibration root.
  {
    path: "kubernetes-skill",
    organisation: "LukasNiessen",
    repo: "kubernetes-skill",
  },
  {
    path: "project-nomad",
    organisation: "Crosstalk-Solutions",
    repo: "project-nomad",
  },
];

/** The tag every scorecard carries, sized from the set itself. */
export const CALIBRATION_SET_NAME = `multi-org-${CALIBRATION_SET.length}`;

export interface CalibrationRow {
  repo: string;
  path: string;
  organisation: string;
  /** Language and layout class, read off the repository model. */
  layoutClass: string;
  pathClaims: number;
  pathMissingPer1k: number;
  pathAmbiguousPer1k: number;
}

export interface ClassSummary {
  layoutClass: string;
  size: number;
  pathMissingPer1k: number;
  pathAmbiguousPer1k: number;
}

/** How far one repository can move a derived percentile threshold. */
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

export interface CalibrationMeasurement {
  rows: CalibrationRow[];
  /** The 75th percentile of the measured distribution of missing paths. */
  pathMissingPer1k: number;
  /** The 75th percentile of the measured distribution of ambiguous paths. */
  pathAmbiguousPer1k: number;
  /** The pooled distribution split by language and layout class. */
  byClass: ClassSummary[];
  /** How many repositories each organisation contributes. */
  byOrganisation: { organisation: string; size: number }[];
  /** Percentile stability for each derived rate threshold. */
  stability: {
    pathMissingPer1k: ThresholdStability;
    pathAmbiguousPer1k: ThresholdStability;
  };
  /**
   * Root agent entry sizes across the set, in lines.
   *
   * The entry bounds are not percentiles, so they are not re-derived by rank:
   * the measured sizes are reported beside the retained bounds, and the bound
   * is never chased up to the largest file, which would exempt every
   * repository in the set by construction.
   */
  entryLines: {
    /** Agent entry files measured. */
    files: number;
    median: number;
    largest: number;
  };
}

/**
 * The 75th percentile of a measured distribution.
 *
 * The rank is `floor(p/100 * n)`, one-based, so the value is always one that
 * was measured. With eighteen observations the rank is the thirteenth, and
 * the threshold is the thirteenth smallest value in the set. The rule is the
 * one the shipped thresholds were derived with, so re-deriving them after a
 * change to the tool compares like with like.
 */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) throw new Error("a percentile needs observations");
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.floor((p / 100) * sorted.length));
  return sorted[rank - 1] as number;
}

/** A small deterministic PRNG, so a bootstrap range re-derives identically. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The range of a percentile threshold when each repository leaves in turn.
 *
 * A threshold that one repository can move carries that range beside it, so
 * the reader can see which lines a single repository decides.
 */
export function leaveOneOutRange(
  values: number[],
  p: number,
): { min: number; max: number } {
  if (values.length < 2)
    throw new Error("a leave-one-out range needs at least two observations");
  const derived = values.map((_, index) =>
    percentile(
      values.filter((__, other) => other !== index),
      p,
    ),
  );
  return {
    min: Math.min(...derived),
    max: Math.max(...derived),
  };
}

/**
 * The bootstrap interval of a percentile threshold.
 *
 * Resamples the distribution with replacement and takes the 2.5th and 97.5th
 * percentile of the derived thresholds. The seed is fixed, so the range is a
 * repeatable measurement of the same set, not a fresh draw on every run. The
 * iteration count is high enough that the interval bounds sit at the true
 * bootstrap percentiles rather than one Monte Carlo step away from them.
 */
export function bootstrapRange(
  values: number[],
  p: number,
  iterations = 20_000,
  seed = 0x5eed,
): { low: number; high: number } {
  if (values.length === 0) throw new Error("a bootstrap needs observations");
  const random = mulberry32(seed);
  const derived: number[] = [];
  for (let run = 0; run < iterations; run++) {
    const sample = values.map(
      () => values[Math.floor(random() * values.length)] as number,
    );
    derived.push(percentile(sample, p));
  }
  return { low: percentile(derived, 2.5), high: percentile(derived, 97.5) };
}

/** The conventional median: the middle value, or the mean of the middle two. */
function medianOf(values: number[]): number {
  if (values.length === 0) throw new Error("a median needs observations");
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

/** Both stability ranges for one derived threshold. */
export function percentileStability(
  values: number[],
  p: number,
): ThresholdStability {
  const leaveOneOut = leaveOneOutRange(values, p);
  const bootstrap = bootstrapRange(values, p);
  return {
    leaveOneOutMin: leaveOneOut.min,
    leaveOneOutMax: leaveOneOut.max,
    bootstrapLow: bootstrap.low,
    bootstrapHigh: bootstrap.high,
  };
}

/**
 * Measure the calibration set.
 *
 * The measurement is the same scan the report runs, so a threshold is
 * derived from the distribution the tool actually produces and never from a
 * number written down by hand. Each row also carries the repository's class,
 * so the pooled percentile is reported beside the per-class percentiles it
 * averages over.
 */
export function measureCalibrationSet(
  root: string,
  thresholds: Parameters<typeof runStaticAnalysis>[1],
): CalibrationMeasurement {
  const rows: CalibrationRow[] = [];
  const entryLineCounts: number[] = [];
  for (const entry of CALIBRATION_SET) {
    const repoPath = path.join(root, entry.path);
    if (!fs.existsSync(repoPath)) {
      throw new Error(
        `the calibration repository ${entry.path} is not at ${repoPath}`,
      );
    }
    const model = buildModel(repoPath);
    const analysis = runStaticAnalysis(model, thresholds);
    for (const doc of model.docs) {
      if (model.agentEntries.includes(doc.absolute)) {
        entryLineCounts.push(doc.lines);
      }
    }
    rows.push({
      repo: entry.repo,
      path: entry.path,
      organisation: entry.organisation,
      layoutClass: classifyRepository(model),
      pathClaims: analysis.coverage.pathClaims,
      pathMissingPer1k: analysis.coverage.pathMissingPer1k,
      pathAmbiguousPer1k: analysis.coverage.pathAmbiguousPer1k,
    });
  }

  const classes = new Map<string, CalibrationRow[]>();
  for (const row of rows) {
    const group = classes.get(row.layoutClass) ?? [];
    group.push(row);
    classes.set(row.layoutClass, group);
  }
  const byClass = [...classes.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([layoutClass, group]) => ({
      layoutClass,
      size: group.length,
      pathMissingPer1k: percentile(
        group.map((row) => row.pathMissingPer1k),
        75,
      ),
      pathAmbiguousPer1k: percentile(
        group.map((row) => row.pathAmbiguousPer1k),
        75,
      ),
    }));

  const organisations = new Map<string, number>();
  for (const row of rows) {
    organisations.set(
      row.organisation,
      (organisations.get(row.organisation) ?? 0) + 1,
    );
  }
  const byOrganisation = [...organisations.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([organisation, size]) => ({ organisation, size }));

  const missing = rows.map((row) => row.pathMissingPer1k);
  const ambiguous = rows.map((row) => row.pathAmbiguousPer1k);

  return {
    rows,
    pathMissingPer1k: percentile(missing, 75),
    pathAmbiguousPer1k: percentile(ambiguous, 75),
    byClass,
    byOrganisation,
    stability: {
      pathMissingPer1k: percentileStability(missing, 75),
      pathAmbiguousPer1k: percentileStability(ambiguous, 75),
    },
    entryLines: {
      files: entryLineCounts.length,
      median: medianOf(entryLineCounts),
      largest: Math.max(...entryLineCounts),
    },
  };
}

/** One full-arm probe measurement, from a pilot report or a probe report. */
export interface ProbeObservation {
  /** The repository the probe suite ran against. */
  repo: string;
  /** The model the agent behind the run used, when the report names one. */
  model: string | null;
  /** Where the observation came from: a pilot arm or a single probe run. */
  source: "pilot" | "probe";
  successRate: number;
  /** The share of probed surfaces answered at least once. */
  coverage: number;
  tripRate: number;
}

/** One committed file that contributed no observation, and why. */
export interface ProbeExclusion {
  file: string;
  reason: string;
}

export interface ProbeThresholdMeasurement {
  observations: ProbeObservation[];
  /** Files excluded from the derivation, counted and named. */
  excluded: ProbeExclusion[];
  /** The 75th percentile of the measured surface coverage. */
  probeCoverageMin: number;
  /** The 75th percentile of the measured full-arm success rate. */
  probeSuccessMin: number;
  /** The maximum trip rate observed. */
  probeTripMax: number;
  /** The repositories the observations span. */
  repositories: string[];
}

/**
 * The share of surfaces a run handled, counted the way the probe checks
 * count it: a surface counts when at least one probe about it succeeded.
 */
function surfaceCoverageOf(
  outcomes: { surface: string; success: boolean }[],
): number {
  const bySurface = new Map<string, boolean>();
  for (const outcome of outcomes) {
    bySurface.set(
      outcome.surface,
      (bySurface.get(outcome.surface) ?? false) || outcome.success,
    );
  }
  if (bySurface.size === 0) return 0;
  return [...bySurface.values()].filter(Boolean).length / bySurface.size;
}

interface ReportLike {
  schema?: unknown;
  repo?: unknown;
  model?: unknown;
  arms?: {
    arm?: unknown;
    metrics?: {
      successRate?: unknown;
      coverage?: unknown;
      tripRate?: unknown;
      unverified?: unknown;
    };
    outcomes?: { surface: string; success: boolean }[];
  }[];
  metrics?: {
    successRate?: unknown;
    coverage?: unknown;
    tripRate?: unknown;
    unverified?: unknown;
  };
  outcomes?: { surface: string; success: boolean }[];
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Read every probe observation committed under the given directories.
 *
 * Reports are discriminated on the schema field every writer stamps, not on
 * shape-sniffing: `aee-pilot-report/v1` contributes its full arm (the arm
 * that measures the repository as it is), `aee-probe-report/v1` contributes
 * its single run, and any other JSON (a suite file written beside its
 * report, say) is excluded by name. Every exclusion is counted and carried
 * with its reason: a measurement run in the wrong repository must never
 * vanish from the pool silently, and neither must a corrupt file.
 *
 * A run with unverified outcomes is excluded whole. The suite metrics count
 * success, coverage, and trips over verified outcomes only, while coverage
 * here is recomputed from the outcomes; with an unverified outcome present
 * the two disagree, and the recomputed figure would credit surfaces the
 * verified metrics never counted.
 */
export function readProbeObservations(dirs: string[]): {
  observations: ProbeObservation[];
  excluded: ProbeExclusion[];
} {
  const observations: ProbeObservation[] = [];
  const excluded: ProbeExclusion[] = [];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      excluded.push({ file: dir, reason: "directory not found" });
      continue;
    }
    const files = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .sort();
    for (const file of files) {
      const filePath = path.join(dir, file);
      let parsed: ReportLike;
      try {
        parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as ReportLike;
      } catch {
        excluded.push({ file: filePath, reason: "unreadable JSON" });
        continue;
      }
      const schema = typeof parsed.schema === "string" ? parsed.schema : null;
      const isPilot = schema === "aee-pilot-report/v1";
      const isProbe = schema === "aee-probe-report/v1";
      if (!isPilot && !isProbe) {
        excluded.push({
          file: filePath,
          reason: `unrecognized schema ${schema ?? "(none)"}`,
        });
        continue;
      }
      if (typeof parsed.repo !== "string" || parsed.repo.length === 0) {
        excluded.push({
          file: filePath,
          reason: "report names no repository",
        });
        continue;
      }
      const repo = parsed.repo;
      const model = typeof parsed.model === "string" ? parsed.model : null;

      const full = isPilot
        ? parsed.arms?.find((arm) => arm.arm === "full")
        : undefined;
      if (isPilot && !full) {
        excluded.push({
          file: filePath,
          reason: "pilot report has no full arm",
        });
        continue;
      }
      const metrics = isPilot ? full?.metrics : parsed.metrics;
      const outcomes = isPilot ? full?.outcomes : parsed.outcomes;
      const unverified = numberOrNull(metrics?.unverified) ?? 0;
      if (unverified > 0) {
        excluded.push({
          file: filePath,
          reason: `${unverified} unverified outcome(s)`,
        });
        continue;
      }
      const successRate = numberOrNull(metrics?.successRate);
      const tripRate = numberOrNull(metrics?.tripRate);
      if (successRate === null || tripRate === null) {
        excluded.push({
          file: filePath,
          reason: "missing success or trip metrics",
        });
        continue;
      }
      observations.push({
        repo,
        model,
        source: isPilot ? "pilot" : "probe",
        successRate,
        coverage: outcomes
          ? surfaceCoverageOf(outcomes)
          : (numberOrNull(metrics?.coverage) ?? 0),
        tripRate,
      });
    }
  }
  return { observations, excluded };
}

/**
 * Derive the probe thresholds from every committed probe observation.
 *
 * The rule matches the rate thresholds: the 75th percentile of the measured
 * distribution for coverage and success, and the maximum observed trip rate
 * for trips. A threshold derived from three runs on one repository is a
 * perfection bar; deriving it over every repository with a committed run is
 * what keeps it a measurement.
 *
 * The pool is runs, not repositories: a repository with three committed
 * runs weighs three times a repository with one, and re-committing a rerun
 * of the same repository and model weighs it again. The provenance counts
 * runs and repositories separately so the weighting is visible. At small
 * counts the percentile rank absorbs imperfect runs (at five runs the p75
 * is the third value, so two imperfect runs still derive the ceiling);
 * only the trip maximum moves on the first imperfect run.
 */
export function measureProbeThresholds(
  dirs: string[],
): ProbeThresholdMeasurement {
  const { observations, excluded } = readProbeObservations(dirs);
  if (observations.length === 0) {
    throw new Error(
      `no probe observations found (${excluded.length} file(s) excluded): the probe thresholds need a multi-repository pilot run`,
    );
  }
  return {
    observations,
    excluded,
    probeCoverageMin: percentile(
      observations.map((observation) => observation.coverage),
      75,
    ),
    probeSuccessMin: percentile(
      observations.map((observation) => observation.successRate),
      75,
    ),
    probeTripMax: Math.max(
      ...observations.map((observation) => observation.tripRate),
    ),
    repositories: [...new Set(observations.map((o) => o.repo))].sort(),
  };
}

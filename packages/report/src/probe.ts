import type { CheckResult, PillarId } from "@aee/core";

/** The shape a pilot report carries that the scorecard needs. */
export interface ProbeReportLike {
  schema: string;
  repo: string;
  model: string;
  repeats: number;
  arms: {
    arm: string;
    description: string;
    metrics: {
      successRate: number;
      coverage: number;
      tripRate: number;
      t50Median: number | null;
      unverified: number;
      /** The per-probe spread across repeats, when the report ran repeats. */
      variance?: {
        maxSuccessSpread: number;
        maxT50Spread: number | null;
      } | null;
    };
    outcomes: {
      probeId: string;
      surface: string;
      success: boolean;
      trips: unknown[];
    }[];
  }[];
  contribution?: {
    entryFile: number | null;
    otherDocs: number | null;
    allDocs: number | null;
  };
}

export interface ProbeThresholds {
  probeCoverageMin: number;
  probeSuccessMin: number;
  probeTripMax: number;
}

export interface ProbeEvidence {
  checks: CheckResult[];
  /** The models the evidence came from. */
  models: string[];
  repeats: number;
  /** The share of the probed surfaces the agent handled at all, per model. */
  surfaceCoverage: number;
  /** The success rate the scorecard used. */
  successRate: number;
  /** The documentation contribution the pilot measured. */
  contribution: number | null;
}

function check(
  id: string,
  pillar: PillarId,
  title: string,
  pass: boolean,
  detail: string,
): CheckResult {
  return {
    id: id as CheckResult["id"],
    pillar,
    title,
    band: "repo",
    applicable: true,
    pass,
    detail,
    findings: [],
  };
}

/**
 * The share of the surfaces a model handled.
 *
 * A surface counts when the agent answered at least one probe about it
 * correctly. The check asks whether the agent can work in the areas the suite
 * covers, not whether it was right every time.
 */
function surfaceCoverageOf(
  outcomes: ProbeReportLike["arms"][number]["outcomes"],
): number {
  const bySurface = new Map<string, { total: number; passed: number }>();
  for (const outcome of outcomes) {
    const entry = bySurface.get(outcome.surface) ?? { total: 0, passed: 0 };
    entry.total++;
    if (outcome.success) entry.passed++;
    bySurface.set(outcome.surface, entry);
  }
  if (bySurface.size === 0) return 0;
  let handled = 0;
  for (const entry of bySurface.values()) {
    if (entry.passed > 0) handled++;
  }
  return handled / bySurface.size;
}

/**
 * Turn a pilot report into the three checks that fill the comprehension
 * pillar.
 *
 * The score is a statement about the documentation, and the probe tier is the
 * statement about what an agent does with it. This is where the two halves
 * join, so a repository cannot look ready on its documentation alone.
 */
export function probeChecksFromReport(
  report: ProbeReportLike,
  thresholds: ProbeThresholds,
): ProbeEvidence {
  // A report of another kind is refused by name, for the same reason the
  // decision check refuses one: the error must say what was expected, not
  // fail on a missing arm.
  if (report?.schema !== "aee-pilot-report/v1") {
    throw new Error(
      `expected a pilot report with schema "aee-pilot-report/v1", got "${report?.schema}"`,
    );
  }

  const full = report.arms.find((arm) => arm.arm === "full");
  if (!full) {
    throw new Error(
      "the probe report has no full arm, so it cannot measure the repository as it is",
    );
  }

  const surfaceCoverage = surfaceCoverageOf(full.outcomes);
  const successRate = full.metrics.successRate;
  const tripRate = full.metrics.tripRate;
  const repeats = report.repeats;
  const contribution = report.contribution?.allDocs ?? null;
  // The spread is cited beside the success rate, not folded into it: a rate
  // that moved by less than the spread is inside the run-to-run noise.
  const variance = full.metrics.variance;
  const spreadText = variance
    ? `, widest per-probe spread ${variance.maxSuccessSpread} success${
        variance.maxT50Spread !== null
          ? ` and ${variance.maxT50Spread} T50 step(s)`
          : ""
      }`
    : ", the report carries no per-probe spread";

  const checks: CheckResult[] = [
    check(
      "probe-coverage",
      "comprehension",
      "The agent handles every area the probe suite covers",
      surfaceCoverage >= thresholds.probeCoverageMin,
      `${Math.round(surfaceCoverage * 100)}% of the probed areas answered at least once (minimum ${Math.round(thresholds.probeCoverageMin * 100)}%)`,
    ),
    check(
      "probe-success",
      "comprehension",
      "The agent answers the probe suite correctly",
      successRate >= thresholds.probeSuccessMin,
      `${Math.round(successRate * 100)}% correct over ${repeats} repeat(s)${spreadText} (minimum ${Math.round(thresholds.probeSuccessMin * 100)}%)`,
    ),
    check(
      "trip-rate",
      "comprehension",
      "The agent states nothing the repository's code contradicts",
      tripRate <= thresholds.probeTripMax,
      `${tripRate} trip(s) per probe (maximum ${thresholds.probeTripMax})`,
    ),
  ];

  return {
    checks,
    models: [report.model],
    repeats,
    surfaceCoverage,
    successRate,
    contribution,
  };
}

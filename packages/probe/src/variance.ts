import type { ProbeOutcome, ProbeVariance, SuiteVariance } from "./types.js";

/**
 * One run of one probe, reduced to the values a variance study reads.
 *
 * The full outcome carries the whole trajectory, and a study of repeats
 * does not need it: three runs of one probe would hold the repository three
 * times. This is the smallest shape that still says whether the probe
 * succeeded, how many steps it took to reach half the requirements, and how
 * many entities it stated that the code contradicts.
 */
export interface ProbeSample {
  probeId: string;
  success: boolean;
  t50: number | null;
  /** How many forbidden entities the run stated. */
  trips: number;
  /** Whether the run is known to have measured the target repository. */
  rootVerified: boolean;
}

/** Reduce a scored outcome to the sample a variance study keeps. */
export function sampleOf(outcome: ProbeOutcome): ProbeSample {
  return {
    probeId: outcome.probeId,
    success: outcome.success,
    t50: outcome.t50,
    trips: outcome.trips.length,
    rootVerified: outcome.rootVerified,
  };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 0
      ? ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
      : (sorted[middle] as number);
  return Number(value.toFixed(2));
}

/**
 * The run-to-run spread of every probe that ran more than once.
 *
 * A single run has no spread to report: its "variance" would be zero by
 * construction, and zero would read as a stable measurement. Probes with one
 * run are therefore left out, and the caller reports them as unmeasured.
 *
 * A run that could not be shown to have measured the target repository is
 * dropped, the way the suite metrics drop it. A harness fault is not a
 * property of the probe, and letting one into the spread would turn it into
 * noise that looks like model variance.
 */
export function computeProbeVariance(samples: ProbeSample[]): ProbeVariance[] {
  const byProbe = new Map<string, ProbeSample[]>();
  for (const sample of samples) {
    if (!sample.rootVerified) continue;
    const group = byProbe.get(sample.probeId) ?? [];
    group.push(sample);
    byProbe.set(sample.probeId, group);
  }

  const rows: ProbeVariance[] = [];
  for (const probeId of [...byProbe.keys()].sort()) {
    const group = byProbe.get(probeId) as ProbeSample[];
    if (group.length < 2) continue;

    const runs = group.length;
    const successes = group.filter((sample) => sample.success).length;
    const successValues = group.map((sample) => (sample.success ? 1 : 0));
    const t50Values = group
      .map((sample) => sample.t50)
      .filter((value): value is number => value !== null);
    const tripValues = group.map((sample) => sample.trips);

    const t50Spread =
      t50Values.length > 0
        ? Math.max(...t50Values) - Math.min(...t50Values)
        : null;

    rows.push({
      probeId,
      runs,
      successes,
      successRate: Number((successes / runs).toFixed(3)),
      successSpread: Number(
        (Math.max(...successValues) - Math.min(...successValues)).toFixed(3),
      ),
      t50Min: t50Values.length > 0 ? Math.min(...t50Values) : null,
      t50Max: t50Values.length > 0 ? Math.max(...t50Values) : null,
      t50Median: median(t50Values),
      t50Spread,
      tripsMin: Math.min(...tripValues),
      tripsMax: Math.max(...tripValues),
      tripsSpread: Math.max(...tripValues) - Math.min(...tripValues),
    });
  }
  return rows;
}

/**
 * Fold the per-probe rows into the summary the suite metrics carry.
 *
 * The maximum spread is the number to read beside a single run's result: if
 * one probe's success moved by half across repeats, a suite success rate
 * that differs by less than that is inside the noise. Null means no probe
 * ran twice, which is not the same as a measured spread of zero.
 */
export function summarizeVariance(
  perProbe: ProbeVariance[],
): SuiteVariance | null {
  if (perProbe.length === 0) return null;
  const t50Spreads = perProbe
    .map((row) => row.t50Spread)
    .filter((value): value is number => value !== null);
  return {
    probes: perProbe.length,
    runsPerProbeMin: Math.min(...perProbe.map((row) => row.runs)),
    runsPerProbeMax: Math.max(...perProbe.map((row) => row.runs)),
    maxSuccessSpread: Math.max(...perProbe.map((row) => row.successSpread)),
    maxT50Spread: t50Spreads.length > 0 ? Math.max(...t50Spreads) : null,
    maxTripsSpread: Math.max(...perProbe.map((row) => row.tripsSpread)),
    perProbe,
  };
}

import {
  baselineTokens,
  medianTimeToFirstTokenMs,
  observationFromTrajectory,
  timeToUnderstanding,
  tokenBreakdownFromTurns,
  totalTokens,
  trips,
  understandingCurve,
  wastedReads,
} from "@aee/core";
import type { Trajectory } from "@aee/core";
import type { Probe, ProbeOutcome, SuiteMetrics } from "./types.js";
import {
  computeProbeVariance,
  sampleOf,
  summarizeVariance,
} from "./variance.js";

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

/** Score one trajectory against its probe. */
export function scoreTrajectory(
  probe: Probe,
  trajectory: Trajectory,
): ProbeOutcome {
  const curve = understandingCurve(trajectory, probe.gold, "stated");
  const readCurve = understandingCurve(trajectory, probe.gold, "read");
  const final = curve.length > 0 ? (curve[curve.length - 1] as number) : 0;
  const baseline = baselineTokens(trajectory);
  const total = totalTokens(trajectory);
  const docFiles = trajectory.turns
    .flatMap((turn) => turn.filesRead)
    .filter((file) => file.endsWith(".md") || file.endsWith(".mdx"));

  // The driver's observation when it made one; otherwise the breakdown the
  // turns alone imply. A driver that reports neither still gets its tokens
  // counted, but its requests and payload bytes stay at zero, unmeasured
  // rather than invented.
  const observation =
    trajectory.observation ?? observationFromTrajectory(trajectory);
  const breakdown =
    trajectory.observation?.tokens ?? tokenBreakdownFromTurns(trajectory.turns);

  return {
    probeId: probe.id,
    kind: probe.kind,
    surface: probe.surface,
    trajectory,
    curve,
    readCurve,
    t50: timeToUnderstanding(curve, 0.5),
    t90: timeToUnderstanding(curve, 0.9),
    success: final >= 1,
    trips: trips(trajectory, probe.forbiddenEntities),
    wastedReads: wastedReads(trajectory, probe.gold),
    docFilesRead: [...new Set(docFiles)],
    cost: trajectory.cost ?? 0,
    tokens: total,
    baselineTokens: baseline,
    guidanceTokens: Math.max(0, total - baseline),
    durationMs: trajectory.durationMs,
    rootVerified: trajectory.rootVerified,
    ...(trajectory.error ? { error: trajectory.error } : {}),
    tokenBreakdown: breakdown,
    requestCount: observation.requests.length,
    toolCallCount: observation.toolCalls,
    toolErrors: observation.toolErrors,
    retries: observation.retries.length,
    payloadBytes: observation.totalPayloadBytes,
    medianTimeToFirstTokenMs: medianTimeToFirstTokenMs(observation.requests),
    observation,
  };
}

/**
 * Fold the outcomes of a probe suite into the numbers that describe a
 * repository's agentic behaviour.
 *
 * The guidance leverage is the one to watch. A value near zero means the agent
 * read the documentation and got nothing from it.
 */
export function computeSuiteMetrics(outcomes: ProbeOutcome[]): SuiteMetrics {
  // A run that measured the wrong repository is not a low score. It is not a
  // measurement, and counting it would turn a harness fault into a finding.
  const unverified = outcomes.filter((o) => !o.rootVerified).length;
  const measured = outcomes.filter((o) => o.rootVerified);
  const probes = measured.length;
  const variance = summarizeVariance(
    computeProbeVariance(outcomes.map(sampleOf)),
  );
  if (probes === 0) {
    return {
      probes: 0,
      successRate: 0,
      t50Median: null,
      t90Median: null,
      medianGuidanceTokens: null,
      coverage: 0,
      oracleGap: null,
      guidanceLeverage: null,
      tripRate: 0,
      unverified,
      variance,
      sawButDidNotUse: null,
      totalCost: 0,
      totalTokens: 0,
      durationMs: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalReasoningTokens: 0,
      totalCacheReadTokens: 0,
      totalCacheWriteTokens: 0,
      totalRequests: 0,
      totalToolCalls: 0,
      totalToolErrors: 0,
      totalRetries: 0,
      totalPayloadBytes: 0,
      medianTimeToFirstTokenMs: null,
    };
  }

  const successRate =
    outcomes.filter((o) => o.success && o.rootVerified).length / probes;
  const surfaces = new Set(outcomes.map((o) => o.surface));
  const coveredSurfaces = new Set(
    outcomes.filter((o) => o.success && o.rootVerified).map((o) => o.surface),
  );
  const coverage =
    surfaces.size === 0 ? 0 : coveredSurfaces.size / surfaces.size;

  const t50Values = measured
    .map((o) => o.t50)
    .filter((v): v is number => v !== null);
  const t90Values = measured
    .map((o) => o.t90)
    .filter((v): v is number => v !== null);

  // The oracle gap compares the steps taken with the steps the probe requires.
  const gaps = measured
    .map((o) => {
      const required = o.readCurve.length > 0 ? o.readCurve.length : 1;
      return o.curve.length / Math.max(1, required);
    })
    .filter((value) => Number.isFinite(value));

  const leverage = measured
    .map((o) => {
      const final =
        o.curve.length > 0 ? (o.curve[o.curve.length - 1] as number) : 0;
      return final / Math.max(1, o.docFilesRead.length);
    })
    .filter((value) => Number.isFinite(value));

  const sawButDidNotUse = measured.map((o) => {
    const stated =
      o.curve.length > 0 ? (o.curve[o.curve.length - 1] as number) : 0;
    const read =
      o.readCurve.length > 0
        ? (o.readCurve[o.readCurve.length - 1] as number)
        : 0;
    return Math.max(0, read - stated);
  });

  const tripCount = measured.reduce((sum, o) => sum + o.trips.length, 0);

  return {
    probes,
    successRate: Number(successRate.toFixed(3)),
    t50Median: median(t50Values),
    t90Median: median(t90Values),
    medianGuidanceTokens: median(measured.map((o) => o.guidanceTokens)),
    coverage: Number(coverage.toFixed(3)),
    oracleGap:
      gaps.length > 0
        ? Number((gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(2))
        : null,
    guidanceLeverage:
      leverage.length > 0
        ? Number(
            (leverage.reduce((a, b) => a + b, 0) / leverage.length).toFixed(3),
          )
        : null,
    tripRate: Number((tripCount / Math.max(1, probes)).toFixed(3)),
    unverified,
    variance,
    sawButDidNotUse: median(sawButDidNotUse),
    totalCost: Number(measured.reduce((sum, o) => sum + o.cost, 0).toFixed(6)),
    totalTokens: measured.reduce((sum, o) => sum + o.tokens, 0),
    durationMs: measured.reduce((sum, o) => sum + o.durationMs, 0),
    totalInputTokens: measured.reduce(
      (sum, o) => sum + (o.tokenBreakdown?.input ?? 0),
      0,
    ),
    totalOutputTokens: measured.reduce(
      (sum, o) => sum + (o.tokenBreakdown?.output ?? 0),
      0,
    ),
    totalReasoningTokens: measured.reduce(
      (sum, o) => sum + (o.tokenBreakdown?.reasoning ?? 0),
      0,
    ),
    totalCacheReadTokens: measured.reduce(
      (sum, o) => sum + (o.tokenBreakdown?.cacheRead ?? 0),
      0,
    ),
    totalCacheWriteTokens: measured.reduce(
      (sum, o) => sum + (o.tokenBreakdown?.cacheWrite ?? 0),
      0,
    ),
    totalRequests: measured.reduce((sum, o) => sum + (o.requestCount ?? 0), 0),
    totalToolCalls: measured.reduce(
      (sum, o) => sum + (o.toolCallCount ?? 0),
      0,
    ),
    totalToolErrors: measured.reduce((sum, o) => sum + (o.toolErrors ?? 0), 0),
    totalRetries: measured.reduce((sum, o) => sum + (o.retries ?? 0), 0),
    totalPayloadBytes: measured.reduce(
      (sum, o) => sum + (o.payloadBytes ?? 0),
      0,
    ),
    medianTimeToFirstTokenMs: medianTimeToFirstTokenMs(
      measured.flatMap((o) => o.observation?.requests ?? []),
    ),
  };
}

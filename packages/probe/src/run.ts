import {
  emptyTokenBreakdown,
  type AgentDriver,
  type DriverOptions,
} from "@aee/core";
import { computeSuiteMetrics, scoreTrajectory } from "./metrics.js";
import type { Probe, ProbeOutcome, ProbeSuite, SuiteMetrics } from "./types.js";

export interface RunSuiteOptions extends DriverOptions {
  /** Stop the run after this many probes. */
  limit?: number;
  /** Called before each probe, for progress reporting. */
  onStart?: (probe: Probe, index: number) => void;
  /** Called after each probe. */
  onFinish?: (outcome: ProbeOutcome, index: number) => void;
}

export interface SuiteRun {
  outcomes: ProbeOutcome[];
  metrics: SuiteMetrics;
}

/**
 * Run a probe suite against an agent.
 *
 * A probe that fails to run is still an outcome. A driver that crashes or
 * times out produces an outcome with an error and a zero curve, not a hole in
 * the results, because a broken run is itself a finding.
 */
export async function runProbeSuite(
  suite: ProbeSuite,
  driver: AgentDriver,
  options: RunSuiteOptions,
): Promise<SuiteRun> {
  // A limit of zero is a limit. Treating it as absent would run the whole
  // suite, which is the opposite of what the flag says.
  const probes =
    options.limit !== undefined
      ? suite.probes.slice(0, options.limit)
      : suite.probes;
  const outcomes: ProbeOutcome[] = [];

  for (const [index, probe] of probes.entries()) {
    options.onStart?.(probe, index);
    let outcome: ProbeOutcome;
    try {
      const trajectory = await driver.run(probe, options);
      outcome = scoreTrajectory(probe, trajectory);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      outcome = {
        probeId: probe.id,
        kind: probe.kind,
        surface: probe.surface,
        trajectory: {
          taskId: probe.id,
          turns: [],
          finalAnswer: "",
          durationMs: 0,
          rootVerified: false,
          firstWorkdir: null,
          error: message,
        },
        curve: [],
        readCurve: [],
        t50: null,
        t90: null,
        success: false,
        trips: [],
        wastedReads: [],
        docFilesRead: [],
        cost: 0,
        tokens: 0,
        baselineTokens: 0,
        guidanceTokens: 0,
        durationMs: 0,
        rootVerified: false,
        error: message,
        tokenBreakdown: emptyTokenBreakdown(),
        requestCount: 0,
        toolCallCount: 0,
        toolErrors: 0,
        retries: 0,
        payloadBytes: 0,
        medianTimeToFirstTokenMs: null,
      };
    }
    outcomes.push(outcome);
    options.onFinish?.(outcome, index);
  }

  return { outcomes, metrics: computeSuiteMetrics(outcomes) };
}

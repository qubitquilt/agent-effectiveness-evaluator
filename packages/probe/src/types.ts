import type {
  GoldRequirement,
  TokenBreakdown,
  Trajectory,
  TrajectoryObservation,
} from "@aee/core";

export type ProbeKind =
  "navigation" | "entry-point" | "command" | "convention" | "cross-surface";

export interface Probe {
  id: string;
  kind: ProbeKind;
  /** The area of the repository the probe is about. */
  surface: string;
  /** The instruction handed to the agent. */
  prompt: string;
  /** What the agent has to get right. */
  gold: GoldRequirement[];
  /** Entities that mean the agent believed something false. */
  forbiddenEntities: string[];
  /** Files the agent must read. The oracle gap is measured against this. */
  requiredReads: string[];
  maxTurns: number;
  /** Whether a person wrote the probe or the tool derived it. */
  origin: "seeded" | "derived";
}

export interface ProbeSuite {
  schema: "aee-probes/v1";
  /** The repository the suite was written for. */
  repo: string;
  probes: Probe[];
}

/**
 * One repository's answer to a template.
 *
 * `values` fills the `{{slots}}` of the template prompt, and `gold` is that
 * repository's answer. `verifiedIn` names where in the code the answer was
 * checked: a gold read off a document grades the document against itself.
 */
export interface CorpusRepositoryEntry {
  values?: Record<string, string>;
  /** Overrides the template's surface for this repository. */
  surface?: string;
  maxTurns?: number;
  gold: GoldRequirement[];
  forbiddenEntities?: string[];
  requiredReads?: string[];
  verifiedIn: string[];
}

/**
 * One question asked of several repositories, with a gold per repository.
 *
 * The prompt is the same everywhere; only the values and the gold change.
 * That is what separates a template from a suite written per repository.
 */
export interface ProbeTemplate {
  id: string;
  kind: ProbeKind;
  surface: string;
  /** The question, with optional `{{name}}` slots filled per repository. */
  prompt: string;
  maxTurns: number;
  repositories: Record<string, CorpusRepositoryEntry>;
}

/** The shared corpus of template probes. */
export interface ProbeCorpus {
  schema: "aee-probe-corpus/v1";
  templates: ProbeTemplate[];
}

export interface ProbeOutcome {
  probeId: string;
  kind: ProbeKind;
  surface: string;
  trajectory: Trajectory;
  /** The stated curve: the share of requirements met after each step. */
  curve: number[];
  /** The read curve: the share of requirements met by what the agent read. */
  readCurve: number[];
  /** The step at which half the requirements were met, or null. */
  t50: number | null;
  /** The step at which ninety percent were met, or null. */
  t90: number | null;
  /** Whether the agent met every requirement. */
  success: boolean;
  /** Entities the agent stated that gold says are false. */
  trips: { entity: string; turn: number }[];
  /** Files the agent read that produced no new requirement. */
  wastedReads: string[];
  /** Documentation files the agent read. */
  docFilesRead: string[];
  cost: number;
  tokens: number;
  /** The context the agent started with. */
  baselineTokens: number;
  /** The tokens spent after the baseline, which is what the guidance cost. */
  guidanceTokens: number;
  durationMs: number;
  /**
   * Whether the run is known to have measured the target repository.
   *
   * A run that did not is counted as a failure, not as a success and not as
   * a gap: the tool did not measure the thing it claims to have measured.
   */
  rootVerified: boolean;
  error?: string;
  /** Tokens by kind. Cache is reported, never folded into the total. */
  tokenBreakdown?: TokenBreakdown;
  /** Model requests the run made, steps plus compactions. */
  requestCount?: number;
  toolCallCount?: number;
  toolErrors?: number;
  retries?: number;
  /** Bytes of every captured event, serialised. Zero when the driver captured none. */
  payloadBytes?: number;
  /** Median milliseconds to the first token, when the driver reported any. */
  medianTimeToFirstTokenMs?: number | null;
  /** The run's full observation, when the driver produced one. */
  observation?: TrajectoryObservation;
}

/**
 * The run-to-run spread of one probe, over the repeats that measured it.
 *
 * A probe that ran once has no row here. Its spread is unmeasured, and
 * reporting zero would make one run look stable.
 */
export interface ProbeVariance {
  probeId: string;
  runs: number;
  successes: number;
  /** The share of runs that met every requirement. */
  successRate: number;
  /** The largest success rate minus the smallest, across the runs. */
  successSpread: number;
  t50Min: number | null;
  t50Max: number | null;
  t50Median: number | null;
  /** The largest T50 minus the smallest, or null when no run reached T50. */
  t50Spread: number | null;
  tripsMin: number;
  tripsMax: number;
  tripsSpread: number;
}

/**
 * What the repeats say about the noise in a suite's numbers.
 *
 * Null when no probe ran twice: a single run cannot separate a repository
 * effect from the run-to-run variance, and the report says so rather than
 * implying a spread of zero.
 */
export interface SuiteVariance {
  /** Probes that ran more than once. */
  probes: number;
  runsPerProbeMin: number;
  runsPerProbeMax: number;
  /** The widest success spread across the repeated probes, in 0 to 1. */
  maxSuccessSpread: number;
  /** The widest T50 spread, or null when no probe reached T50 twice. */
  maxT50Spread: number | null;
  /** The widest trip-count spread. */
  maxTripsSpread: number;
  /** One row per repeated probe, sorted by probe id. */
  perProbe: ProbeVariance[];
}

export interface SuiteMetrics {
  probes: number;
  /** The share of probes the agent completed correctly. */
  successRate: number;
  /** The median step at which half the requirements were met. */
  t50Median: number | null;
  /** The median step at which ninety percent were met. */
  t90Median: number | null;
  /** The mean tokens spent after the baseline context. */
  medianGuidanceTokens: number | null;
  /** The share of surfaces with at least one successful probe. */
  coverage: number;
  /** The steps taken divided by the steps the oracle needs. */
  oracleGap: number | null;
  /**
   * The share of requirements met per documentation file read.
   *
   * A low value means the agent paid context for guidance that did not help.
   */
  guidanceLeverage: number | null;
  /** Trips per probe. */
  tripRate: number;
  /** How many probes were excluded because the run measured the wrong directory. */
  unverified: number;
  /**
   * The per-probe spread across repeats, or null when nothing repeated.
   *
   * A run of one is a point estimate with no interval. This field is how the
   * metrics say whether the point estimate has a measured spread beside it.
   */
  variance: SuiteVariance | null;
  /** The mean gap between the read curve and the stated curve. */
  sawButDidNotUse: number | null;
  totalCost: number;
  totalTokens: number;
  durationMs: number;
  /** Token totals by kind, over the measured probes. Cache stays separate. */
  totalInputTokens?: number;
  totalOutputTokens?: number;
  totalReasoningTokens?: number;
  totalCacheReadTokens?: number;
  totalCacheWriteTokens?: number;
  totalRequests?: number;
  totalToolCalls?: number;
  totalToolErrors?: number;
  totalRetries?: number;
  totalPayloadBytes?: number;
  /** Median time to first token across every reported request. */
  medianTimeToFirstTokenMs?: number | null;
}

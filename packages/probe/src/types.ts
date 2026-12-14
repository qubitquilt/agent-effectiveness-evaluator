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

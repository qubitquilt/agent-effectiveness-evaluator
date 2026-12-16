import fs from "node:fs";
import {
  medianTimeToFirstTokenMs,
  type TrajectoryObservation,
} from "@aee/core";
import {
  readRecordings,
  replayTrajectory,
  type Recording,
} from "@aee/driver-opencode";
import {
  computeSuiteMetrics,
  scoreTrajectory,
  type ProbeKind,
  type ProbeOutcome,
  type ProbeSuite,
  type SuiteMetrics,
} from "@aee/probe";

/**
 * Replaying a recorded probe suite.
 *
 * The recorded stream is the ground truth of what the agent did. Replay reads
 * it back, verifies it against its manifest, parses it with the same pure
 * parser a live run uses, and scores it with the same probe scorer. No model
 * is called and no credential is read.
 *
 * A replay is compared with what the live run reported. A difference is a
 * finding unless a measured property of the recording explains it (redaction,
 * truncation, the wall clock, events dropped before recording). Unexplained
 * differences are reported as such, never averaged away.
 */

/** A replay the inputs do not support. */
export class ReplayRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReplayRefusedError";
  }
}

/** One value a replay and its record disagree on. */
export interface ReplayDifference {
  probeId: string;
  metric: string;
  replayed: unknown;
  recorded: unknown;
  reason: string;
  explained: boolean;
}

/** The replayed outcome, trimmed to what a report carries. */
export interface ReplayOutcome {
  probeId: string;
  kind: ProbeKind;
  surface: string;
  success: boolean;
  curve: number[];
  readCurve: number[];
  t50: number | null;
  t90: number | null;
  trips: { entity: string; turn: number }[];
  docFilesRead: string[];
  wastedReads: string[];
  cost: number;
  tokens: number;
  baselineTokens: number;
  guidanceTokens: number;
  durationMs: number;
  finalAnswer: string;
  error?: string;
  observability: {
    tokens: unknown;
    requests: number;
    toolCalls: number;
    toolErrors: number;
    retries: number;
    payloadBytes: number;
    medianTimeToFirstTokenMs: number | null;
    events: number;
    eventsByType: Record<string, number>;
    unknownEventTypes: string[];
    compactions: number;
    usageSnapshots: number;
    droppedForeignEvents: number;
    errors: unknown;
    /** Only a recorded observation carries these; the probe report does not. */
    textBytes?: number;
    reasoningBytes?: number;
  };
}

/** The observability slice of a live probe report outcome. */
export interface ReportedOutcome {
  probeId: string;
  kind?: ProbeKind;
  surface?: string;
  success?: boolean;
  curve?: number[];
  readCurve?: number[];
  t50?: number | null;
  t90?: number | null;
  trips?: { entity: string; turn: number }[];
  docFilesRead?: string[];
  wastedReads?: string[];
  cost?: number;
  tokens?: number;
  baselineTokens?: number;
  guidanceTokens?: number;
  durationMs?: number;
  finalAnswer?: string;
  error?: string;
  observability?: ReplayOutcome["observability"];
}

export interface ReplayOptions {
  repo: string;
  /** The repository the recorded runs measured. */
  root: string;
  suite: ProbeSuite;
  /** An events file, a manifest, or a directory of recordings. */
  recordings: string;
  /** The manifest, when it is not the events file's sibling. */
  manifestFile?: string;
  /** A live probe report to compare the replay with. */
  against?: string;
  limit?: number;
  /** Where the suite came from, for the report. */
  suiteSource?: string;
}

export interface ReplayComparison {
  source: "manifest" | "report";
  /** The live report, for a report comparison. */
  against?: string;
  differences: ReplayDifference[];
  explained: number;
  unexplained: number;
}

export interface ReplayReport {
  schema: "aee-replay-report/v1";
  repo: string;
  suite: { probes: number; replayed: number; source: string };
  recordings: {
    taskId: string;
    eventsFile: string;
    manifestFile: string;
    events: number;
    bytes: number;
    sha256: string;
    redacted: boolean;
    redactedFields: number;
    truncatedFields: number;
    redactedKeys: Record<string, number>;
  }[];
  metrics: SuiteMetrics;
  outcomes: ReplayOutcome[];
  notReplayed: { probeId: string; reason: string }[];
  comparisons: ReplayComparison[];
}

/** What a recording's manifest says was done to its stream. */
interface DivergenceContext {
  redactedFields: number;
  truncatedFields: number;
  redactedKeys: Record<string, number>;
}

function contextOf(recording: Recording): DivergenceContext {
  return {
    redactedFields: recording.manifest.redaction?.redactedFields ?? 0,
    truncatedFields: recording.manifest.redaction?.truncatedFields ?? 0,
    redactedKeys: recording.redactedKeys,
  };
}

type Category =
  | "text"
  | "read-text"
  | "token"
  | "payload"
  | "wall-clock"
  | "exact"
  | "foreign-events";

interface MetricSpec {
  name: string;
  category: Category;
  get: (value: ReportedOutcome) => unknown;
}

const observability =
  (key: keyof NonNullable<ReportedOutcome["observability"]>) =>
  (value: ReportedOutcome): unknown =>
    value.observability?.[key];

/**
 * Every metric a replay can be compared on.
 *
 * The category is what a difference means, not how it is printed. Text is the
 * assistant's own words, which redaction cannot change: only truncation can.
 * Read text is what came back from tools, which a redacted tool payload can
 * change. Tokens travel under a key redaction treats as secret, and an exact
 * value must not move at all.
 */
const METRICS: MetricSpec[] = [
  { name: "kind", category: "exact", get: (o) => o.kind },
  { name: "surface", category: "exact", get: (o) => o.surface },
  { name: "success", category: "text", get: (o) => o.success },
  { name: "curve", category: "text", get: (o) => o.curve },
  { name: "readCurve", category: "read-text", get: (o) => o.readCurve },
  { name: "t50", category: "text", get: (o) => o.t50 },
  { name: "t90", category: "text", get: (o) => o.t90 },
  { name: "trips", category: "text", get: (o) => o.trips },
  {
    name: "docFilesRead",
    category: "read-text",
    get: (o) => o.docFilesRead,
  },
  {
    name: "wastedReads",
    category: "read-text",
    get: (o) => o.wastedReads,
  },
  { name: "finalAnswer", category: "text", get: (o) => o.finalAnswer },
  { name: "tokens", category: "token", get: (o) => o.tokens },
  { name: "baselineTokens", category: "token", get: (o) => o.baselineTokens },
  { name: "guidanceTokens", category: "token", get: (o) => o.guidanceTokens },
  {
    name: "observability.tokens",
    category: "token",
    get: observability("tokens"),
  },
  { name: "cost", category: "exact", get: (o) => o.cost },
  { name: "durationMs", category: "wall-clock", get: (o) => o.durationMs },
  {
    name: "observability.requests",
    category: "exact",
    get: observability("requests"),
  },
  {
    name: "observability.toolCalls",
    category: "exact",
    get: observability("toolCalls"),
  },
  {
    name: "observability.toolErrors",
    category: "exact",
    get: observability("toolErrors"),
  },
  {
    name: "observability.retries",
    category: "exact",
    get: observability("retries"),
  },
  {
    name: "observability.payloadBytes",
    category: "payload",
    get: observability("payloadBytes"),
  },
  {
    name: "observability.medianTimeToFirstTokenMs",
    category: "exact",
    get: observability("medianTimeToFirstTokenMs"),
  },
  {
    name: "observability.textBytes",
    category: "text",
    get: observability("textBytes"),
  },
  {
    name: "observability.reasoningBytes",
    category: "text",
    get: observability("reasoningBytes"),
  },
  {
    name: "observability.events",
    category: "exact",
    get: observability("events"),
  },
  {
    name: "observability.eventsByType",
    category: "exact",
    get: observability("eventsByType"),
  },
  {
    name: "observability.unknownEventTypes",
    category: "exact",
    get: observability("unknownEventTypes"),
  },
  {
    name: "observability.compactions",
    category: "exact",
    get: observability("compactions"),
  },
  {
    name: "observability.usageSnapshots",
    category: "exact",
    get: observability("usageSnapshots"),
  },
  {
    name: "observability.droppedForeignEvents",
    category: "foreign-events",
    get: observability("droppedForeignEvents"),
  },
  {
    name: "observability.errors",
    category: "exact",
    get: observability("errors"),
  },
];

/** Deep equality that does not care about an object's key order. */
function equal(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    return (
      left.length === right.length &&
      left.every((item, index) => equal(item, right[index]))
    );
  }
  if (
    left !== null &&
    right !== null &&
    typeof left === "object" &&
    typeof right === "object"
  ) {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    if (leftKeys.length !== rightKeys.length) return false;
    if (!leftKeys.every((key, index) => key === rightKeys[index])) return false;
    return leftKeys.every((key) =>
      equal(
        (left as Record<string, unknown>)[key],
        (right as Record<string, unknown>)[key],
      ),
    );
  }
  return false;
}

function explain(
  category: Category,
  context: DivergenceContext,
): { reason: string; explained: boolean } {
  switch (category) {
    case "wall-clock":
      return {
        explained: true,
        reason:
          "wall clock: the live duration is measured around the whole run, and the stream carries only its event times",
      };
    case "text": {
      // The assistant's text comes from `text` and `delta`, which are not
      // secret-named, so redaction cannot change it. A truncated text can.
      if (context.truncatedFields > 0) {
        return {
          explained: true,
          reason:
            `the recording truncated ${context.truncatedFields} string(s), ` +
            "so the replayed text is not the live text",
        };
      }
      return {
        explained: false,
        reason:
          "unexplained: redaction does not change the assistant's text, and nothing was truncated",
      };
    }
    case "read-text": {
      if (context.truncatedFields > 0) {
        return {
          explained: true,
          reason:
            `the recording truncated ${context.truncatedFields} string(s), ` +
            "so what the agent read is not the live payload",
        };
      }
      const nonToken =
        context.redactedFields - (context.redactedKeys.tokens ?? 0);
      if (nonToken > 0) {
        return {
          explained: true,
          reason:
            `the recording replaced ${nonToken} secret-named value(s) outside token data, ` +
            "so what the agent read can differ",
        };
      }
      return {
        explained: false,
        reason:
          "unexplained: only token data was redacted, which what the agent read does not depend on",
      };
    }
    case "token": {
      const tokenFields = context.redactedKeys.tokens ?? 0;
      if (tokenFields > 0) {
        return {
          explained: true,
          reason:
            "the recording is redacted, and token data travels under the " +
            `secret-named key \`tokens\` (${tokenFields} field(s) replaced), ` +
            "so token-derived numbers cannot be replayed from it",
        };
      }
      return {
        explained: false,
        reason: "unexplained: no token data was redacted in this recording",
      };
    }
    case "payload":
      if (context.truncatedFields > 0 || context.redactedFields > 0) {
        return {
          explained: true,
          reason:
            "the recorded payload is the redacted or truncated one " +
            `(${context.redactedFields} redacted, ${context.truncatedFields} truncated), ` +
            "so its size differs from the live stream",
        };
      }
      return {
        explained: false,
        reason: "unexplained: the recording is verbatim",
      };
    case "foreign-events":
      return {
        explained: true,
        reason:
          "events from other sessions were dropped before the stream was recorded, " +
          "so the count is not in the recording",
      };
    case "exact":
      return {
        explained: false,
        reason:
          "unexplained: neither redaction nor truncation touches this value",
      };
  }
}

/**
 * The differences between a replay and the record it is compared with.
 *
 * A missing value on either side is not a difference: the manifest carries no
 * probe-level success, and the live report carries no trajectory.
 */
function differences(
  probeId: string,
  replayed: ReportedOutcome,
  recorded: ReportedOutcome,
  context: DivergenceContext,
  recordHasError: boolean,
): ReplayDifference[] {
  const found: ReplayDifference[] = [];
  for (const metric of METRICS) {
    const left = metric.get(replayed);
    const right = metric.get(recorded);
    if (left === undefined || right === undefined) continue;
    if (equal(left, right)) continue;
    const { reason, explained } = explain(metric.category, context);
    found.push({
      probeId,
      metric: metric.name,
      replayed: left,
      recorded: right,
      reason,
      explained,
    });
  }

  // The error is special: a complete stream that carries none proves the
  // live one came from the caller, not from the agent. The manifest records
  // no trajectory error, so only a live report is compared on it.
  if (
    recordHasError &&
    replayed.error !== recorded.error &&
    (replayed.error !== undefined || recorded.error !== undefined)
  ) {
    const callerSide =
      replayed.error === undefined && recorded.error !== undefined;
    found.push({
      probeId,
      metric: "error",
      replayed: replayed.error,
      recorded: recorded.error,
      reason: callerSide
        ? "the stream is complete and carries no error, so the live error was set by the caller (a timeout or an abort)"
        : "unexplained: the stream and the live record disagree on the error",
      explained: callerSide,
    });
  }
  return found;
}

function observabilityOf(
  outcome: ProbeOutcome,
): ReplayOutcome["observability"] {
  const observation = outcome.observation;
  return {
    tokens: outcome.tokenBreakdown ?? null,
    requests: outcome.requestCount ?? 0,
    toolCalls: outcome.toolCallCount ?? 0,
    toolErrors: outcome.toolErrors ?? 0,
    retries: outcome.retries ?? 0,
    payloadBytes: outcome.payloadBytes ?? 0,
    medianTimeToFirstTokenMs: outcome.medianTimeToFirstTokenMs ?? null,
    events: observation?.eventCount ?? 0,
    eventsByType: observation?.eventsByType ?? {},
    unknownEventTypes: observation?.unknownEventTypes ?? [],
    compactions: observation?.compactions.length ?? 0,
    usageSnapshots: observation?.usageSnapshots ?? 0,
    droppedForeignEvents: observation?.droppedForeignEvents ?? 0,
    errors: observation?.errors ?? [],
    ...(observation
      ? {
          textBytes: observation.textBytes,
          reasoningBytes: observation.reasoningBytes,
        }
      : {}),
  };
}

/** The values a replayed outcome and a live report entry share. */
function outcomeValues(outcome: ProbeOutcome) {
  return {
    probeId: outcome.probeId,
    kind: outcome.kind,
    surface: outcome.surface,
    success: outcome.success,
    curve: outcome.curve,
    readCurve: outcome.readCurve,
    t50: outcome.t50,
    t90: outcome.t90,
    trips: outcome.trips,
    docFilesRead: outcome.docFilesRead,
    wastedReads: outcome.wastedReads,
    cost: outcome.cost,
    tokens: outcome.tokens,
    baselineTokens: outcome.baselineTokens,
    guidanceTokens: outcome.guidanceTokens,
    durationMs: outcome.durationMs,
    finalAnswer: outcome.trajectory.finalAnswer,
    ...(outcome.error ? { error: outcome.error } : {}),
  };
}

function outcomeToReported(outcome: ProbeOutcome): ReportedOutcome {
  return {
    ...outcomeValues(outcome),
    observability: observabilityOf(outcome),
  };
}

function observationToReported(
  taskId: string,
  observation: TrajectoryObservation,
): ReportedOutcome {
  return {
    probeId: taskId,
    cost: observation.cost,
    observability: {
      tokens: observation.tokens,
      requests: observation.requests.length,
      toolCalls: observation.toolCalls,
      toolErrors: observation.toolErrors,
      retries: observation.retries.length,
      payloadBytes: observation.totalPayloadBytes,
      medianTimeToFirstTokenMs: medianTimeToFirstTokenMs(observation.requests),
      events: observation.eventCount,
      eventsByType: observation.eventsByType,
      unknownEventTypes: observation.unknownEventTypes,
      compactions: observation.compactions.length,
      usageSnapshots: observation.usageSnapshots,
      droppedForeignEvents: observation.droppedForeignEvents ?? 0,
      errors: observation.errors,
      textBytes: observation.textBytes,
      reasoningBytes: observation.reasoningBytes,
    },
  };
}

function replayedOutcome(outcome: ProbeOutcome): ReplayOutcome {
  return {
    ...outcomeValues(outcome),
    observability: observabilityOf(outcome),
  };
}

interface LiveReport {
  outcomes: Map<string, ReportedOutcome>;
}

interface LiveReportFile {
  schema?: string;
  repo?: string;
  outcomes?: ReportedOutcome[];
}

function readLiveReport(file: string, repo: string): LiveReport {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new ReplayRefusedError(`no live report at ${file}`);
  }
  let parsed: LiveReportFile;
  try {
    parsed = JSON.parse(text) as LiveReportFile;
  } catch {
    throw new ReplayRefusedError(`the live report ${file} is not JSON`);
  }
  if (parsed.schema !== undefined && parsed.schema !== "aee-probe-report/v1") {
    throw new ReplayRefusedError(
      `the live report ${file} has schema ${String(parsed.schema)}, expected aee-probe-report/v1`,
    );
  }
  if (parsed.repo !== undefined && parsed.repo !== repo) {
    throw new ReplayRefusedError(
      `the live report ${file} is about ${parsed.repo}, and this replay is about ${repo}. ` +
        "Comparing two repositories would compare two different measurements.",
    );
  }
  if (!Array.isArray(parsed.outcomes)) {
    throw new ReplayRefusedError(`the live report ${file} carries no outcomes`);
  }
  const outcomes = new Map<string, ReportedOutcome>();
  for (const outcome of parsed.outcomes) {
    if (typeof outcome?.probeId !== "string") {
      throw new ReplayRefusedError(
        `the live report ${file} has an outcome with no probe id`,
      );
    }
    if (outcomes.has(outcome.probeId)) {
      throw new ReplayRefusedError(
        `the live report ${file} has two outcomes for ${outcome.probeId}`,
      );
    }
    outcomes.set(outcome.probeId, outcome);
  }
  return { outcomes };
}

function countExplained(found: ReplayDifference[]): {
  explained: number;
  unexplained: number;
} {
  const explained = found.filter((difference) => difference.explained).length;
  return { explained, unexplained: found.length - explained };
}

/**
 * Replay every probe in the suite that has a recording, and compare.
 *
 * A probe with no recording is not a failure: it is not replayed, and the
 * report says so. A suite with two recordings of the same probe is refused,
 * because there is no way to know which run the live report came from.
 */
export function replaySuite(options: ReplayOptions): ReplayReport {
  const probes =
    options.limit !== undefined
      ? options.suite.probes.slice(0, options.limit)
      : options.suite.probes;
  const recordings = readRecordings(
    options.recordings,
    options.manifestFile ? { manifestFile: options.manifestFile } : {},
  );
  const byTask = new Map<string, Recording[]>();
  for (const recording of recordings) {
    byTask.set(recording.taskId, [
      ...(byTask.get(recording.taskId) ?? []),
      recording,
    ]);
  }
  const live = options.against
    ? readLiveReport(options.against, options.repo)
    : null;

  const outcomes: ProbeOutcome[] = [];
  const used: Recording[] = [];
  const notReplayed: { probeId: string; reason: string }[] = [];
  const manifestDifferences: ReplayDifference[] = [];
  const reportDifferences: ReplayDifference[] = [];

  for (const probe of probes) {
    const candidates = byTask.get(probe.id) ?? [];
    if (candidates.length === 0) {
      notReplayed.push({ probeId: probe.id, reason: "no recording" });
      continue;
    }
    if (candidates.length > 1) {
      throw new ReplayRefusedError(
        `${candidates.length} recordings for ${probe.id}: ` +
          candidates.map((recording) => recording.eventsFile).join(", ") +
          ". Pass the one you mean.",
      );
    }
    const recording = candidates[0] as Recording;
    used.push(recording);

    const trajectory = replayTrajectory(recording, {
      root: options.root,
      taskId: probe.id,
    });
    const outcome = scoreTrajectory(probe, trajectory);
    outcomes.push(outcome);
    const context = contextOf(recording);
    const replayed = outcomeToReported(outcome);

    if (recording.manifest.observation) {
      manifestDifferences.push(
        ...differences(
          probe.id,
          replayed,
          observationToReported(probe.id, recording.manifest.observation),
          context,
          false,
        ),
      );
    }

    if (live) {
      const recorded = live.outcomes.get(probe.id);
      if (!recorded) {
        throw new ReplayRefusedError(
          `the live report ${options.against} has no outcome for ${probe.id}`,
        );
      }
      reportDifferences.push(
        ...differences(probe.id, replayed, recorded, context, true),
      );
    }
  }

  if (outcomes.length === 0) {
    const recorded = [...byTask.keys()].sort();
    throw new ReplayRefusedError(
      `no probe in the suite has a recording in ${options.recordings}. ` +
        (recorded.length > 0
          ? `Recorded: ${recorded.join(", ")}.`
          : "The path holds no recordings."),
    );
  }

  const comparisons: ReplayComparison[] = [
    {
      source: "manifest",
      differences: manifestDifferences,
      ...countExplained(manifestDifferences),
    },
  ];
  if (live) {
    comparisons.push({
      source: "report",
      against: options.against,
      differences: reportDifferences,
      ...countExplained(reportDifferences),
    });
  }

  return {
    schema: "aee-replay-report/v1",
    repo: options.repo,
    suite: {
      probes: probes.length,
      replayed: outcomes.length,
      source: options.suiteSource ?? "suite",
    },
    recordings: used.map((recording) => ({
      taskId: recording.taskId,
      eventsFile: recording.eventsFile,
      manifestFile: recording.manifestFile,
      events: recording.manifest.events.count,
      bytes: recording.manifest.events.bytes,
      sha256: recording.manifest.events.sha256,
      redacted: recording.manifest.redacted,
      redactedFields: recording.manifest.redaction?.redactedFields ?? 0,
      truncatedFields: recording.manifest.redaction?.truncatedFields ?? 0,
      redactedKeys: recording.redactedKeys,
    })),
    metrics: computeSuiteMetrics(outcomes),
    outcomes: outcomes.map(replayedOutcome),
    notReplayed,
    comparisons,
  };
}

/** Whether a replay found a difference nothing measured explains. */
export function replayFailed(report: ReplayReport): boolean {
  return report.comparisons.some((comparison) => comparison.unexplained > 0);
}

/** One line per difference, for a terminal. */
export function renderReplaySummary(report: ReplayReport): string {
  const lines: string[] = [];
  const redacted = report.recordings.some((recording) => recording.redacted);
  lines.push(
    `replayed ${report.suite.replayed}/${report.suite.probes} probes from ` +
      `${report.recordings.length} recording(s) (${redacted ? "redacted" : "raw"})`,
  );
  const metrics = report.metrics;
  lines.push(
    `successRate=${metrics.successRate} t50Median=${metrics.t50Median} ` +
      `t90Median=${metrics.t90Median} tripRate=${metrics.tripRate}`,
  );
  for (const comparison of report.comparisons) {
    const source =
      comparison.source === "report"
        ? `report ${comparison.against}`
        : "manifest";
    lines.push(
      `${source}: ${comparison.differences.length} difference(s) ` +
        `(${comparison.explained} explained, ${comparison.unexplained} unexplained)`,
    );
    for (const difference of comparison.differences) {
      lines.push(
        `  ${difference.probeId} ${difference.metric}: ` +
          `replayed ${JSON.stringify(difference.replayed)}, ` +
          `recorded ${JSON.stringify(difference.recorded)} (${difference.reason})`,
      );
    }
  }
  if (
    !report.comparisons.some((comparison) => comparison.source === "report")
  ) {
    lines.push(
      "no live report given: success, curves, T50/T90 and trips were re-scored, not compared",
    );
  }
  if (report.notReplayed.length > 0) {
    lines.push(
      `not replayed: ${report.notReplayed
        .map((entry) => `${entry.probeId} (${entry.reason})`)
        .join(", ")}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

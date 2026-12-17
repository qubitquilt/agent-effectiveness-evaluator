#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { OpenCodeDriver, RecordingRefusedError } from "@aee/driver-opencode";
import { buildModel, type RepoModel } from "@aee/discover";
import { isContinuousIntegrationName } from "@aee/decisions";
import { runPilot } from "@aee/pilot";
import {
  decideRepository,
  evaluateDecisions,
  parseRepoMappings,
  renderEvaluation,
} from "./decide.js";
import {
  claimReport,
  evaluateClaims,
  renderClaimEvaluation,
  renderRepositoryClaims,
  repositoryClaims,
  type ClaimLabels,
} from "./claim.js";
import {
  computeSuiteMetrics,
  deriveProbes,
  expandCorpusForRepository,
  loadCorpus,
  loadSuite,
  runProbeSuite,
  saveSuite,
  type ProbeOutcome,
  type ProbeSuite,
  type SuiteMetrics,
} from "@aee/probe";
import {
  buildScorecard,
  claimChecksFromReport,
  decisionChecksFromReport,
  probeChecksFromReport,
  recordEvidenceCalibration,
  renderMarkdown,
  type ClaimEvidence,
  type ClaimReportLike,
  type DecisionEvidence,
  type DecisionReportLike,
  type ProbeEvidence,
  type ProbeReportLike,
} from "@aee/report";
import { runStaticAnalysis } from "@aee/static";
import {
  baselineOf,
  buildDiff,
  diffFailed,
  type BaselineFile,
} from "./baseline.js";
import { CLI_OPTIONS } from "./options.js";
import {
  replayFailed,
  replaySuite,
  renderReplaySummary,
  ReplayRefusedError,
} from "./replay.js";
import { NO_CREDENTIAL_MESSAGE, openRouterApiKey } from "./credentials.js";
import { loadThresholds } from "./thresholds.js";

const HELP = `aee - agent effectiveness evaluator

Usage:
  aee scan <repo> [--json <file>] [--md <file>]      Scan a repository and write a scorecard
  aee scan <repo> --decisions <file>                 Scan a repository with the decision tier merged in
  aee scan <repo> --probe <file>                     Scan a repository with the probe tier merged in
  aee scan <repo> --claims <file>                    Scan a repository with the claim tier merged in
  aee report <report.json> [--md <file>]            Re-render a scorecard as Markdown
  aee diff <repo> --baseline <file> [--probe <file>] [--decisions <file>] [--claims <file>]
                                                     Compare a scan against a committed baseline
  aee baseline <repo> --out <file> [--probe <file>] [--decisions <file>] [--claims <file>]
                                                     Write a baseline for CI to diff against
  aee probe <repo> [--suite <file>] [--model <id>]  Run a probe suite against an agent
  aee probe <repo> --corpus <file> --repeat <n>     Run the shared corpus n times and report each probe's spread
  aee pilot <repo> [--suite <file>] [--model <id>]  Run a probe suite once per documentation arm
  aee replay <repo> --recording <path> [--suite <file>]
                                                      Re-score recorded runs without a model
  aee eval [--fixtures <dir>]                       Run the evaluation suite over the fixtures
  aee decide <repo> [--json <file>]            Decide which configuration variables are required
  aee decide-eval --labels <file> --repo <name=path> Measure the decision model against the baseline
  aee claims <repo> [--json <file>] [--out <file>] List the documented defaults and optional variables and what the code says, and write the claim artifact with --json
  aee claim-eval --labels <file> --repo <name=path> Measure the claim decision against the baseline

Options:
  --json <file>      Where to write the JSON report
  --md <file>        Where to write the Markdown report
  --baseline <file>  The baseline file to compare against
  --out <file>       Where to write the baseline or the probe suite
  --fixtures <dir>   The fixture directory (default: evals/fixtures)
  --suite <file>     A probe suite (default: the probes the repository can answer alone)
  --corpus <file>    Expand the shared template corpus for this repository
  --repo-name <name> The corpus key for this repository (default: its directory name)
  --probe <file>     A probe report to merge into the scorecard
  --decisions <file> A decision report to merge into the scorecard
  --claims <file>    A claim report to merge into the scorecard
  --labels <file>    A labelled decision set, used to choose who answers
  --model <id>       The model, in the provider/model form the agent expects
  --limit <n>        Stop after n probes
  --repeat <n>       Run the suite n times (per arm for pilot) and report the spread
  --with-derived     Add the probes the repository can answer on its own
  --record <dir>     Write the event stream of every run (redacted, with a manifest)
  --record-raw       Record payloads verbatim: no redaction, no truncation
  --recording <path> A recorded event stream, its manifest, or a directory of recordings
  --manifest <file>  The manifest, when it is not the events file's sibling
  --against <file>   A live probe report to compare a replay with
  --observe          Print per-probe token, request and payload lines as runs finish
  --timeout <ms>     The wall clock for one agent run (default: 300000)
  --quiet            Print only the score and the verdict
  -h, --help         Show this message
`;

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: CLI_OPTIONS,
  });

  if (values.help || positionals.length === 0) {
    process.stdout.write(HELP);
    return values.help ? 0 : 1;
  }

  const command = positionals[0] as string;
  // dist/index.js -> packages/cli/dist -> packages/cli -> packages -> repository root
  const toolRoot = path.resolve(
    fileURLToPath(new URL("../../..", import.meta.url)),
  );

  switch (command) {
    case "scan":
      return scan(positionals[1] as string, values, toolRoot);
    case "report":
      return report(positionals[1] as string, values);
    case "diff":
      return diff(positionals[1] as string, values, toolRoot);
    case "baseline":
      return baseline(positionals[1] as string, values, toolRoot);
    case "probe":
      return probe(positionals[1] as string, values);
    case "pilot":
      return pilot(positionals[1] as string, values);
    case "replay":
      return replayCommand(positionals[1] as string, values);
    case "decide":
      return decideCommand(positionals[1] as string, values);
    case "decide-eval":
      return decideEval(values);
    case "claims":
      return claimsCommand(positionals[1] as string, values);
    case "claim-eval":
      return claimEval(values);
    case "eval":
      return evalFixtureSuite(
        values.fixtures ?? path.join(toolRoot, "evals", "fixtures"),
      );
    default:
      process.stderr.write(`unknown command: ${command}\n\n${HELP}`);
      return 1;
  }
}

function scanRepository(
  root: string,
  toolRoot: string,
  probeEvidence?: ProbeEvidence | null,
  decisionEvidence?: DecisionEvidence | null,
  claimEvidence?: ClaimEvidence | null,
  prebuiltModel?: RepoModel | null,
) {
  const absolute = path.resolve(root);
  // The evidence loaders need the same model the scan scores, so the caller
  // builds it once and passes it in. Building it per loader meant three
  // walks of the tree for one scan.
  const repo = prebuiltModel ?? buildModel(absolute);
  const thresholds = loadThresholds(toolRoot);
  const analysis = runStaticAnalysis(repo, thresholds);
  const extraChecks = [
    ...(probeEvidence ? probeEvidence.checks : []),
    ...(decisionEvidence ? decisionEvidence.checks : []),
    ...(claimEvidence ? claimEvidence.checks : []),
  ];
  const scorecard = buildScorecard({
    repo,
    analysis,
    thresholds,
    calibrationSet: thresholds.calibrationSet,
    calibrationSize: thresholds.calibrationSize,
    ...(extraChecks.length > 0 ? { extraChecks } : {}),
  });
  return recordEvidenceCalibration(scorecard, {
    probeEvidence,
    decisionEvidence,
    claimEvidence,
  });
}

/** A supplied artifact flag whose file does not exist. */
class MissingArtifactError extends Error {}

/** An artifact the merge refused: wrong schema, wrong repository, bad shape. */
class ArtifactRefusalError extends Error {}

/**
 * Read a probe report and turn it into the checks it fills.
 *
 * The artifact is read, not recomputed, so a scan, a baseline and a diff over
 * the same report measure the repository the same way.
 */
function probeEvidenceFrom(
  values: Record<string, unknown>,
  toolRoot: string,
): ProbeEvidence | null {
  if (typeof values.probe !== "string") return null;
  // A supplied flag whose file is missing is an error, not "no evidence":
  // silently dropping the tier would report a measurement taken without it
  // as if it were taken with it.
  if (!fs.existsSync(values.probe)) {
    throw new MissingArtifactError(`--probe file not found: ${values.probe}`);
  }
  return probeChecksFromReport(
    JSON.parse(fs.readFileSync(values.probe, "utf8")) as ProbeReportLike,
    loadThresholds(toolRoot),
  );
}

/**
 * Read a decision report and turn it into the check it fills.
 *
 * The artifact is read, not recomputed, so a scan is reproducible and a
 * decision cost money once. A report about another repository is refused by
 * the check builder.
 */
function decisionEvidenceFrom(
  file: string | undefined,
  repoModel: RepoModel | null,
): DecisionEvidence | null {
  if (!file) return null;
  if (!fs.existsSync(file)) {
    throw new MissingArtifactError(`--decisions file not found: ${file}`);
  }
  if (!repoModel) {
    throw new Error("decision evidence needs the repository model");
  }
  const report = JSON.parse(
    fs.readFileSync(file, "utf8"),
  ) as DecisionReportLike;
  try {
    return decisionChecksFromReport(report, repoModel);
  } catch (error) {
    throw new ArtifactRefusalError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * Read a claim report and turn it into the check it fills.
 *
 * The artifact is read, not recomputed. Reading pins the measurement, so the
 * same artifact merged twice gives the same check; the tradeoff is freshness.
 * The baseline answers for free, so regenerate the artifact in the same run
 * as the scan that consumes it rather than reusing one a code change has
 * left stale. A report of another kind, or one about another repository, is
 * refused by the check builder.
 */
function claimEvidenceFrom(
  file: string | undefined,
  repoModel: RepoModel | null,
  decisionEvidence: DecisionEvidence | null,
): ClaimEvidence | null {
  if (!file) return null;
  if (!fs.existsSync(file)) {
    throw new MissingArtifactError(`--claims file not found: ${file}`);
  }
  if (!repoModel) {
    throw new Error("claim evidence needs the repository model");
  }
  const report = JSON.parse(fs.readFileSync(file, "utf8")) as ClaimReportLike;
  try {
    return claimChecksFromReport(report, repoModel, decisionEvidence);
  } catch (error) {
    throw new ArtifactRefusalError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * Load both artifacts for a command.
 *
 * A missing artifact file is reported the way a missing baseline is: one
 * named line on stderr and a null return, so the command exits 1 without a
 * stack trace. Other load failures keep propagating to the top-level handler.
 */
function evidenceFromValues(
  values: Record<string, unknown>,
  toolRoot: string,
  root: string,
): {
  probeEvidence: ProbeEvidence | null;
  decisionEvidence: DecisionEvidence | null;
  claimEvidence: ClaimEvidence | null;
  repoModel: RepoModel | null;
} | null {
  try {
    // The decision and claim merges read the repository model, and the scan
    // that follows scores the same model. Build it once here, when either
    // artifact needs it, and hand it to both the loaders and the scan.
    const needsModel =
      typeof values.decisions === "string" || typeof values.claims === "string";
    const repoModel = needsModel ? buildModel(path.resolve(root)) : null;
    // The claim merge reads the decision's answers when both artifacts are
    // merged, so the decision is loaded first.
    const decisionEvidence = decisionEvidenceFrom(
      typeof values.decisions === "string" ? values.decisions : undefined,
      repoModel,
    );
    return {
      probeEvidence: probeEvidenceFrom(values, toolRoot),
      decisionEvidence,
      claimEvidence: claimEvidenceFrom(
        typeof values.claims === "string" ? values.claims : undefined,
        repoModel,
        decisionEvidence,
      ),
      repoModel,
    };
  } catch (error) {
    if (
      !(error instanceof MissingArtifactError) &&
      !(error instanceof ArtifactRefusalError)
    ) {
      throw error;
    }
    process.stderr.write(`${error.message}\n`);
    return null;
  }
}

function scan(
  root: string,
  values: Record<string, unknown>,
  toolRoot: string,
): number {
  if (!root) {
    process.stderr.write("scan needs a repository path\n");
    return 1;
  }
  const evidence = evidenceFromValues(values, toolRoot, root);
  if (!evidence) return 1;
  const { probeEvidence, decisionEvidence, claimEvidence, repoModel } =
    evidence;
  const scorecard = scanRepository(
    root,
    toolRoot,
    probeEvidence,
    decisionEvidence,
    claimEvidence,
    repoModel,
  );
  if (typeof values.json === "string") {
    fs.writeFileSync(values.json, `${JSON.stringify(scorecard, null, 2)}\n`);
  }
  if (typeof values.md === "string") {
    fs.writeFileSync(values.md, renderMarkdown(scorecard));
  }
  if (values.quiet !== true) {
    process.stdout.write(renderMarkdown(scorecard));
  } else {
    process.stdout.write(
      `${scorecard.repo.name}: ${scorecard.score}/100 Level ${scorecard.level} (${scorecard.levelName})\n`,
    );
  }
  return 0;
}

function report(file: string, values: Record<string, unknown>): number {
  if (!file) {
    process.stderr.write("report needs a report file\n");
    return 1;
  }
  const scorecard = JSON.parse(fs.readFileSync(file, "utf8"));
  const markdown = renderMarkdown(scorecard);
  if (typeof values.md === "string") {
    fs.writeFileSync(values.md, markdown);
    process.stdout.write(`wrote ${values.md}\n`);
  } else {
    process.stdout.write(markdown);
  }
  return 0;
}

function baseline(
  root: string,
  values: Record<string, unknown>,
  toolRoot: string,
): number {
  if (!root) {
    process.stderr.write("baseline needs a repository path\n");
    return 1;
  }
  const evidence = evidenceFromValues(values, toolRoot, root);
  if (!evidence) return 1;
  const { probeEvidence, decisionEvidence, claimEvidence, repoModel } =
    evidence;
  const scorecard = scanRepository(
    root,
    toolRoot,
    probeEvidence,
    decisionEvidence,
    claimEvidence,
    repoModel,
  );
  const target =
    typeof values.out === "string"
      ? values.out
      : path.join(root, "aee-baseline.json");
  fs.writeFileSync(
    target,
    `${JSON.stringify(baselineOf(scorecard), null, 2)}\n`,
  );
  process.stdout.write(`wrote ${target}\n`);
  return 0;
}

/**
 * Compare a scan against a committed baseline.
 *
 * The scan reads the same probe, decision and claim artifacts the baseline
 * was built from, and the comparison is refused when the evidence sets differ:
 * a score computed from different evidence reports a measurement change as
 * if the repository had changed.
 */
function diff(
  root: string,
  values: Record<string, unknown>,
  toolRoot: string,
): number {
  if (!root) {
    process.stderr.write("diff needs a repository path\n");
    return 1;
  }
  const baselineFile =
    typeof values.baseline === "string"
      ? values.baseline
      : path.join(root, "aee-baseline.json");
  if (!fs.existsSync(baselineFile)) {
    process.stderr.write(`no baseline at ${baselineFile}\n`);
    return 1;
  }
  const evidence = evidenceFromValues(values, toolRoot, root);
  if (!evidence) return 1;
  const { probeEvidence, decisionEvidence, claimEvidence, repoModel } =
    evidence;
  const current = scanRepository(
    root,
    toolRoot,
    probeEvidence,
    decisionEvidence,
    claimEvidence,
    repoModel,
  );
  const previous = JSON.parse(
    fs.readFileSync(baselineFile, "utf8"),
  ) as BaselineFile;
  const report = buildDiff(previous, current);
  if (!report.comparable) {
    for (const difference of report.evidenceDifferences) {
      process.stderr.write(`diff refused: ${difference}\n`);
    }
  }
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  return diffFailed(report) ? 1 : 0;
}

/**
 * Run the fixture suite.
 *
 * The CLI and `pnpm eval` call the same module so the number a human reads in
 * a terminal and the number CI enforces are the same number.
 */
async function evalFixtureSuite(fixturesDir: string): Promise<number> {
  const { runFixtureSuite } = await import("@aee/evals");
  const result = await runFixtureSuite(path.resolve(fixturesDir));
  process.stdout.write(`${result.summary}\n`);
  for (const line of result.lines) process.stdout.write(`${line}\n`);
  return result.passed ? 0 : 1;
}

/**
 * The observability slice of one probe outcome, as the reports carry it.
 *
 * The full observation stays in the recording; the report carries the
 * numbers a reader acts on, without the payloads themselves.
 */
function outcomeObservability(o: {
  tokenBreakdown?: unknown;
  requestCount?: number;
  toolCallCount?: number;
  toolErrors?: number;
  retries?: number;
  payloadBytes?: number;
  medianTimeToFirstTokenMs?: number | null;
  observation?: {
    eventCount: number;
    eventsByType: Record<string, number>;
    unknownEventTypes: string[];
    compactions: unknown[];
    usageSnapshots: number;
    droppedForeignEvents?: number;
    errors: unknown[];
    requests: unknown[];
  };
}) {
  return {
    tokens: o.tokenBreakdown ?? null,
    requests: o.requestCount ?? 0,
    toolCalls: o.toolCallCount ?? 0,
    toolErrors: o.toolErrors ?? 0,
    retries: o.retries ?? 0,
    payloadBytes: o.payloadBytes ?? 0,
    medianTimeToFirstTokenMs: o.medianTimeToFirstTokenMs ?? null,
    events: o.observation?.eventCount ?? 0,
    eventsByType: o.observation?.eventsByType ?? {},
    unknownEventTypes: o.observation?.unknownEventTypes ?? [],
    compactions: o.observation?.compactions.length ?? 0,
    usageSnapshots: o.observation?.usageSnapshots ?? 0,
    droppedForeignEvents: o.observation?.droppedForeignEvents ?? 0,
    errors: o.observation?.errors ?? [],
  };
}

/** One line of live observability for a finished probe, when `--observe` is on. */
function observeLine(
  probeId: string,
  o: {
    tokenBreakdown?: {
      input: number;
      output: number;
      reasoning: number;
      cacheRead: number;
      cacheWrite: number;
    } | null;
    requestCount?: number;
    toolCallCount?: number;
    toolErrors?: number;
    retries?: number;
    payloadBytes?: number;
    medianTimeToFirstTokenMs?: number | null;
    cost: number;
    durationMs: number;
  },
): string {
  const t = o.tokenBreakdown;
  const ttft =
    o.medianTimeToFirstTokenMs !== null &&
    o.medianTimeToFirstTokenMs !== undefined
      ? ` ttft=${Math.round(o.medianTimeToFirstTokenMs)}ms`
      : "";
  return (
    `${probeId}: requests=${o.requestCount ?? 0}` +
    ` in=${t?.input ?? 0} out=${t?.output ?? 0} reasoning=${t?.reasoning ?? 0}` +
    ` cacheRead=${t?.cacheRead ?? 0} cacheWrite=${t?.cacheWrite ?? 0}` +
    ` tools=${o.toolCallCount ?? 0} toolErrors=${o.toolErrors ?? 0}` +
    ` retries=${o.retries ?? 0} payload=${o.payloadBytes ?? 0}B` +
    ` cost=$${o.cost.toFixed(4)} ${o.durationMs}ms${ttft}\n`
  );
}

/**
 * The suite a probe command runs.
 *
 * An explicit suite wins, then the shared corpus expanded for this
 * repository, then the probes the repository can answer on its own. The
 * corpus is keyed by repository name, so a checkout whose directory name is
 * not the corpus key passes `--repo-name`.
 */
function suiteFor(
  root: string,
  repo: RepoModel,
  values: Record<string, unknown>,
): ProbeSuite {
  if (typeof values.suite === "string") return loadSuite(values.suite);
  if (typeof values.corpus === "string") {
    const name =
      typeof values["repo-name"] === "string"
        ? values["repo-name"]
        : path.basename(path.resolve(root));
    return expandCorpusForRepository(loadCorpus(values.corpus), name);
  }
  return {
    schema: "aee-probes/v1",
    repo: repo.name,
    probes: deriveProbes(repo),
  };
}

/**
 * The repeat count a command runs, or null when the flag is not a positive
 * number.
 *
 * A bad count is refused rather than defaulted: silently running once would
 * report a point estimate as if it were the requested study.
 */
function repeatCount(values: Record<string, unknown>): number | null {
  if (values.repeat === undefined) return 1;
  const count = Number(values.repeat);
  // A fractional count is refused, not floored: `--repeat 2.9` asking for
  // two runs would silently measure less than the caller asked for.
  if (!Number.isInteger(count) || count < 1) return null;
  return count;
}

/**
 * Run a probe suite against an agent and report what it cost to understand
 * the repository.
 */
async function probe(
  root: string,
  values: Record<string, unknown>,
): Promise<number> {
  if (!root) {
    process.stderr.write("probe needs a repository path\n");
    return 1;
  }
  const absolute = path.resolve(root);
  const repo = buildModel(absolute);
  const suite = suiteFor(absolute, repo, values);

  if (suite.probes.length === 0) {
    process.stderr.write("the suite holds no probes\n");
    return 1;
  }

  const model =
    typeof values.model === "string"
      ? values.model
      : "openrouter/~deepseek/deepseek-flash-latest";
  const driver = new OpenCodeDriver({
    model,
    timeoutMs:
      typeof values.timeout === "string" ? Number(values.timeout) : 300_000,
    ...(typeof values.record === "string" ? { recordDir: values.record } : {}),
    ...(values["record-raw"] === true ? { recordRaw: true } : {}),
  });

  const limit = values.limit !== undefined ? Number(values.limit) : undefined;
  const repeats = repeatCount(values);
  if (repeats === null) {
    process.stderr.write("--repeat needs a positive number\n");
    return 1;
  }
  const collected: { repeat: number; outcome: ProbeOutcome }[] = [];
  const perRepeat: { index: number; metrics: SuiteMetrics }[] = [];
  try {
    for (let repeat = 0; repeat < repeats; repeat++) {
      const run = await runProbeSuite(suite, driver, {
        cwd: absolute,
        ...(limit !== undefined ? { limit } : {}),
        onStart: (p, index) => {
          if (values.quiet === true) return;
          const prefix = repeats > 1 ? `repeat ${repeat + 1}/${repeats} ` : "";
          process.stderr.write(
            `${prefix}[${index + 1}/${suite.probes.length}] ${p.id}\n`,
          );
        },
        onFinish: (outcome) => {
          collected.push({ repeat, outcome });
          if (values.observe !== true || values.quiet === true) return;
          process.stderr.write(
            `  ${observeLine(outcome.probeId, {
              tokenBreakdown: outcome.tokenBreakdown ?? null,
              requestCount: outcome.requestCount,
              toolCallCount: outcome.toolCallCount,
              toolErrors: outcome.toolErrors,
              retries: outcome.retries,
              payloadBytes: outcome.payloadBytes,
              medianTimeToFirstTokenMs: outcome.medianTimeToFirstTokenMs,
              cost: outcome.cost,
              durationMs: outcome.durationMs,
            })}`,
          );
        },
      });
      perRepeat.push({ index: repeat, metrics: run.metrics });
    }
  } finally {
    await driver.stop();
  }
  await driver.flushObservers();

  const outcomes = collected.map((entry) => entry.outcome);
  // One run's outcomes and every repeat's are the same measurement when there
  // is one repeat, so the pooled metrics are always the answer and there is no
  // special case to get wrong.
  const metrics = computeSuiteMetrics(outcomes);
  // The corpus is keyed by repository name, and a worktree's directory name is
  // not it. When the caller selected an entry by name, the report says that
  // name, so a consumer that identifies a run by its repo does not miss it.
  const reportRepo =
    typeof values["repo-name"] === "string" ? values["repo-name"] : repo.name;

  const report = {
    schema: "aee-probe-report/v1" as const,
    repo: reportRepo,
    model,
    repeats,
    suite: {
      probes: suite.probes.length,
      source:
        typeof values.suite === "string"
          ? values.suite
          : typeof values.corpus === "string"
            ? values.corpus
            : "derived",
    },
    metrics,
    ...(repeats > 1
      ? {
          perRepeat: perRepeat.map((entry) => ({
            index: entry.index,
            successRate: entry.metrics.successRate,
            t50Median: entry.metrics.t50Median,
            tripRate: entry.metrics.tripRate,
            guidanceTokens: entry.metrics.medianGuidanceTokens,
            cost: entry.metrics.totalCost,
            durationMs: entry.metrics.durationMs,
          })),
        }
      : {}),
    outcomes: collected.map(({ repeat, outcome: o }) => ({
      repeat,
      probeId: o.probeId,
      kind: o.kind,
      surface: o.surface,
      success: o.success,
      curve: o.curve,
      readCurve: o.readCurve,
      t50: o.t50,
      t90: o.t90,
      trips: o.trips,
      docFilesRead: o.docFilesRead,
      wastedReads: o.wastedReads,
      cost: o.cost,
      tokens: o.tokens,
      baselineTokens: o.baselineTokens,
      guidanceTokens: o.guidanceTokens,
      durationMs: o.durationMs,
      finalAnswer: o.trajectory.finalAnswer,
      observability: outcomeObservability(o),
      ...(o.error ? { error: o.error } : {}),
    })),
    observability: {
      model,
      recorded: typeof values.record === "string",
      recordDir: typeof values.record === "string" ? values.record : null,
      // Null when nothing was recorded: there is nothing to have redacted.
      redacted:
        typeof values.record === "string"
          ? values["record-raw"] !== true
          : null,
      observabilityErrors: [...driver.getObservabilityErrors()],
      directoryProbe: driver.directoryProbeObservation(absolute)
        ? {
            tokens: driver.directoryProbeObservation(absolute)?.tokens,
            cost: driver.directoryProbeObservation(absolute)?.cost,
            requests:
              driver.directoryProbeObservation(absolute)?.requests.length,
          }
        : null,
    },
  };

  const out =
    typeof values.json === "string" ? values.json : "aee-probe-report.json";
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  const suiteOut =
    typeof values.out === "string" ? values.out : "aee-probes.json";
  saveSuite(suite, suiteOut);

  process.stdout.write(`${JSON.stringify(metrics, null, 2)}\n`);
  process.stdout.write(`suite: ${suiteOut}\nreport: ${out}\n`);
  return 0;
}

/**
 * Re-score recorded probe runs without a model.
 *
 * Every recording is verified against its manifest before an event reaches
 * the parser. The replay is compared with the observation the recording was
 * made with, and with a live probe report when one is supplied; a difference
 * that no measured property of the recording explains fails the command.
 */
async function replayCommand(
  root: string,
  values: Record<string, unknown>,
): Promise<number> {
  if (!root) {
    process.stderr.write("replay needs a repository path\n");
    return 1;
  }
  const recording = values.recording;
  if (typeof recording !== "string") {
    process.stderr.write("replay needs --recording <file-or-dir>\n");
    return 1;
  }
  const absolute = path.resolve(root);
  const repo = buildModel(absolute);
  const suite: ProbeSuite =
    typeof values.suite === "string"
      ? loadSuite(values.suite)
      : {
          schema: "aee-probes/v1",
          repo: repo.name,
          probes: deriveProbes(repo),
        };
  if (suite.probes.length === 0) {
    process.stderr.write("the suite holds no probes\n");
    return 1;
  }

  const manifest = values.manifest;
  const against = values.against;
  // A probe report made in a worktree with `--repo-name` carries the corpus
  // key. The replay has to read the same name or `--against` refuses a report
  // that is about this repository.
  const repoName =
    typeof values["repo-name"] === "string" ? values["repo-name"] : repo.name;
  try {
    const report = replaySuite({
      repo: repoName,
      root: absolute,
      suite,
      recordings: recording,
      ...(typeof manifest === "string" ? { manifestFile: manifest } : {}),
      ...(typeof against === "string" ? { against } : {}),
      ...(values.limit !== undefined ? { limit: Number(values.limit) } : {}),
      suiteSource: typeof values.suite === "string" ? values.suite : "derived",
    });
    if (values.quiet !== true) {
      process.stdout.write(renderReplaySummary(report));
    }
    if (typeof values.json === "string") {
      fs.writeFileSync(values.json, `${JSON.stringify(report, null, 2)}\n`);
      if (values.quiet !== true) {
        process.stdout.write(`report: ${values.json}\n`);
      }
    }
    return replayFailed(report) ? 1 : 0;
  } catch (error) {
    if (
      error instanceof ReplayRefusedError ||
      error instanceof RecordingRefusedError
    ) {
      process.stderr.write(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

/**
 * Run the probe suite once per documentation arm and report what the
 * documentation bought.
 */
async function pilot(
  root: string,
  values: Record<string, unknown>,
): Promise<number> {
  if (!root) {
    process.stderr.write("pilot needs a repository path\n");
    return 1;
  }
  const absolute = path.resolve(root);
  const repo = buildModel(absolute);
  const suite = suiteFor(absolute, repo, values);
  if (values["with-derived"] === true) {
    const derived = deriveProbes(repo);
    const known = new Set(suite.probes.map((p) => p.id));
    suite.probes = [
      ...suite.probes,
      ...derived.filter((p) => !known.has(p.id)),
    ];
  }
  if (suite.probes.length === 0) {
    process.stderr.write("the suite holds no probes\n");
    return 1;
  }

  const model =
    typeof values.model === "string"
      ? values.model
      : "openrouter/~deepseek/deepseek-flash-latest";
  const limit = values.limit !== undefined ? Number(values.limit) : undefined;
  const repeats = repeatCount(values);
  if (repeats === null) {
    process.stderr.write("--repeat needs a positive number\n");
    return 1;
  }
  const timeoutMs =
    typeof values.timeout === "string" ? Number(values.timeout) : 300_000;

  // One driver for the whole pilot. It keeps a private server per directory,
  // so each arm gets its own, and the server for an arm is started once.
  const driver = new OpenCodeDriver({
    model,
    timeoutMs,
    ...(typeof values.record === "string"
      ? { recordDir: path.join(values.record, "runs") }
      : {}),
    ...(values["record-raw"] === true ? { recordRaw: true } : {}),
  });

  let result;
  try {
    result = await runPilot(absolute, suite, driver, {
      ...(limit !== undefined ? { limit } : {}),
      repeats,
      onArmStart: (arm) => {
        if (values.quiet === true) return;
        process.stderr.write(`arm ${arm.name}: ${arm.description}\n`);
      },
      onProbeFinish: (outcome, arm) => {
        if (values.observe !== true || values.quiet === true) return;
        process.stderr.write(
          `  [${arm.name}] ${observeLine(outcome.probeId, {
            tokenBreakdown: outcome.tokenBreakdown ?? null,
            requestCount: outcome.requestCount,
            toolCallCount: outcome.toolCallCount,
            toolErrors: outcome.toolErrors,
            retries: outcome.retries,
            payloadBytes: outcome.payloadBytes,
            medianTimeToFirstTokenMs: outcome.medianTimeToFirstTokenMs,
            cost: outcome.cost,
            durationMs: outcome.durationMs,
          })}`,
        );
      },
    });
  } finally {
    await driver.stop();
  }
  await driver.flushObservers();

  // The report holds the numbers, not the trajectories. A trajectory carries
  // the contents of every file the agent read, which is the whole repository.
  // The corpus key, when one was given, is the repository name the report
  // should carry, exactly as in the probe report.
  const reportRepo =
    typeof values["repo-name"] === "string" ? values["repo-name"] : result.repo;
  const trimmed = {
    schema: "aee-pilot-report/v1" as const,
    repo: reportRepo,
    model: result.model,
    probes: result.probes,
    repeats: result.repeats,
    arms: result.arms.map((arm) => ({
      arm: arm.arm,
      description: arm.description,
      metrics: arm.metrics,
      spread: arm.spread,
      perRepeat: arm.repeats,
      outcomes: arm.outcomes.map((o) => ({
        probeId: o.probeId,
        kind: o.kind,
        surface: o.surface,
        success: o.success,
        curve: o.curve,
        readCurve: o.readCurve,
        t50: o.t50,
        t90: o.t90,
        trips: o.trips,
        docFilesRead: o.docFilesRead,
        wastedReads: o.wastedReads,
        cost: o.cost,
        tokens: o.tokens,
        baselineTokens: o.baselineTokens,
        guidanceTokens: o.guidanceTokens,
        durationMs: o.durationMs,
        finalAnswer: o.trajectory.finalAnswer,
        observability: outcomeObservability(o),
        ...(o.error ? { error: o.error } : {}),
      })),
    })),
    observability: {
      model,
      recorded: typeof values.record === "string",
      recordDir:
        typeof values.record === "string"
          ? path.join(values.record, "runs")
          : null,
      redacted:
        typeof values.record === "string"
          ? values["record-raw"] !== true
          : null,
      observabilityErrors: [...driver.getObservabilityErrors()],
      directoryProbes: driver
        .directoryProbeObservations()
        .map(({ cwd, observation }) => ({
          cwd,
          tokens: observation.tokens,
          cost: observation.cost,
          requests: observation.requests.length,
        })),
    },
    contribution: result.contribution,
    cost: result.cost,
    durationMs: result.durationMs,
  };

  const out =
    typeof values.json === "string" ? values.json : "aee-pilot-report.json";
  fs.writeFileSync(out, `${JSON.stringify(trimmed, null, 2)}\n`);
  const suiteOut =
    typeof values.out === "string" ? values.out : "aee-probes.json";
  saveSuite(suite, suiteOut);

  process.stdout.write(
    `${JSON.stringify(
      {
        repo: reportRepo,
        model: result.model,
        probes: result.probes,
        repeats: result.repeats,
        arms: result.arms.map((a) => ({
          arm: a.arm,
          successRate: a.metrics.successRate,
          t50Median: a.metrics.t50Median,
          guidanceTokens: a.metrics.medianGuidanceTokens,
          docFilesRead: a.outcomes.reduce(
            (sum, o) => sum + o.docFilesRead.length,
            0,
          ),
          cost: a.metrics.totalCost,
          spread: a.spread,
          perRepeat: a.repeats,
        })),
        contribution: result.contribution,
        cost: result.cost,
        durationMs: result.durationMs,
      },
      null,
      2,
    )}\n`,
  );
  process.stdout.write(`suite: ${suiteOut}\nreport: ${out}\n`);
  return 0;
}

/**
 * Measure the decision model against the deterministic baseline.
 *
 * The result decides whether the decision model answers or the baseline does.
 */
async function decideEval(values: Record<string, unknown>): Promise<number> {
  const labelsFile = typeof values.labels === "string" ? values.labels : "";
  if (!labelsFile || !fs.existsSync(labelsFile)) {
    process.stderr.write("decide-eval needs a labels file\n");
    return 1;
  }
  const repos = parseRepoMappings(
    Array.isArray(values.repo) ? (values.repo as string[]) : [],
  );
  if (repos.size === 0) {
    process.stderr.write(
      "decide-eval needs at least one --repo <name>=<path>\n",
    );
    return 1;
  }
  const apiKey = openRouterApiKey() ?? "";
  if (!apiKey) {
    process.stderr.write(`${NO_CREDENTIAL_MESSAGE}\n`);
    return 1;
  }
  const model =
    typeof values.model === "string" ? values.model : "typesafe/jev-1.14";
  const margin =
    typeof values.margin === "string" ? Number(values.margin) : 0.02;
  const split =
    values.split === "dev" ||
    values.split === "holdout" ||
    values.split === "fresh" ||
    values.split === "all"
      ? values.split
      : undefined;

  const result = await evaluateDecisions({
    labelsFile,
    repos,
    apiKey,
    model,
    margin,
    ...(split ? { split } : {}),
  });
  const labels = JSON.parse(fs.readFileSync(labelsFile, "utf8")) as {
    cases: unknown[];
  };
  const markdown = renderEvaluation(result, {
    schema: "",
    decision: "config-requirement",
    cases: labels.cases as never,
  });
  const out =
    typeof values.out === "string" ? values.out : "aee-decision-report.md";
  fs.writeFileSync(out, markdown);
  process.stdout.write(`${markdown}\n`);
  process.stdout.write(`report: ${out}\n`);
  return 0;
}

/**
 * Decide which of a repository's configuration variables the code cannot run
 * without.
 *
 * With a labelled set, the answerer is chosen by measurement: the decision
 * model answers only when it beats the deterministic baseline. Without one,
 * the model answers and the artifact says the answerer was chosen by default
 * rather than by a router.
 */
async function decideCommand(
  root: string,
  values: Record<string, unknown>,
): Promise<number> {
  if (!root) {
    process.stderr.write("decide needs a repository path\n");
    return 1;
  }
  const apiKey = openRouterApiKey() ?? "";
  if (!apiKey) {
    process.stderr.write(`${NO_CREDENTIAL_MESSAGE}\n`);
    return 1;
  }
  const model =
    typeof values.model === "string" ? values.model : "typesafe/jev-1.14";
  const limit = values.limit !== undefined ? Number(values.limit) : undefined;
  const margin =
    typeof values.margin === "string" ? Number(values.margin) : 0.02;

  // The router runs first, so the answerer is known before the repository
  // costs anything.
  let answeredBy: "model" | "baseline" = "model";
  let routedBy: "labelled set" | "default" = "default";
  const labelsFile = typeof values.labels === "string" ? values.labels : null;
  if (labelsFile) {
    const repos = parseRepoMappings(
      Array.isArray(values.repo) ? (values.repo as string[]) : [],
    );
    const evaluation = await evaluateDecisions({
      labelsFile,
      repos,
      apiKey,
      model,
      margin,
    });
    answeredBy = evaluation.use;
    routedBy = "labelled set";
    const out =
      typeof values.out === "string" ? values.out : "aee-decision-report.md";
    const evaluationOut = path.join(
      path.dirname(path.resolve(out)),
      "aee-decision-evaluation.md",
    );
    fs.writeFileSync(
      evaluationOut,
      renderEvaluation(evaluation, {
        schema: "aee-decision-labels/v1",
        decision: "config-requirement",
        cases: evaluation.cases.map((entry) => ({
          id: entry.id,
          repo: entry.id.split(":")[0] ?? "",
          entity: entry.entity,
          label: entry.label,
        })),
      }),
    );
    process.stdout.write(
      `${evaluation.reason}\nevaluation: ${evaluationOut}\n`,
    );
  }

  const result = await decideRepository({
    repoPath: root,
    apiKey,
    model,
    answeredBy,
    routedBy,
    ...(limit ? { limit } : {}),
  });

  const required = result.verdicts.filter((verdict) => verdict.required);
  const continuous = required.filter((verdict) =>
    isContinuousIntegrationName(verdict.name),
  );
  const own = required.filter(
    (verdict) => !isContinuousIntegrationName(verdict.name),
  );
  const lines: string[] = [];
  lines.push(
    `# ${result.repo}: configuration whose absence stops the work that uses it\n`,
  );
  lines.push(
    `${result.variables} variables decided by the ${result.answeredBy === "model" ? "decision model" : "deterministic baseline"} (${result.model}), $${result.cost.toFixed(4)}.\n`,
  );
  lines.push(`The answerer was chosen by the ${result.routedBy}.\n`);
  lines.push(`## Required (${required.length})\n`);
  lines.push("| Variable | Probability | Files | The baseline said |");
  lines.push("| --- | --- | --- | --- |");
  for (const verdict of own) {
    lines.push(
      `| \`${verdict.name}\` | ${verdict.probability.toFixed(2)} | ${verdict.files.join(", ")} | ${verdict.baselineProbability.toFixed(2)}, ${verdict.baselineReason} |`,
    );
  }
  if (continuous.length > 0) {
    lines.push(
      `\n${continuous.length} more are named like the ones the continuous integration system sets, and a script refuses to run without them:\n`,
    );
    lines.push("| Variable | Probability | Files |");
    lines.push("| --- | --- | --- |");
    for (const verdict of continuous) {
      lines.push(
        `| \`${verdict.name}\` | ${verdict.probability.toFixed(2)} | ${verdict.files.join(", ")} |`,
      );
    }
  }
  lines.push("\n## Optional\n");
  lines.push("| Variable | Probability | The baseline said |");
  lines.push("| --- | --- | --- |");
  for (const entry of result.verdicts.filter((verdict) => !verdict.required)) {
    lines.push(
      `| \`${entry.name}\` | ${entry.probability.toFixed(2)} | ${entry.baselineProbability.toFixed(2)}, ${entry.baselineReason} |`,
    );
  }
  lines.push("");
  const out =
    typeof values.out === "string" ? values.out : "aee-decision-report.md";
  fs.writeFileSync(out, lines.join("\n"));
  if (typeof values.json === "string") {
    fs.writeFileSync(values.json, `${JSON.stringify(result, null, 2)}\n`);
    process.stdout.write(`decisions: ${values.json}\n`);
  }
  process.stdout.write(`${lines.join("\n")}\nreport: ${out}\n`);
  return 0;
}

/**
 * List the documented defaults of a repository and what the code says.
 *
 * With `--json <file>` the claim artifact is written beside the Markdown
 * report, for `aee scan --claims` to merge. The baseline answers every
 * verdict, so no model and no key are needed.
 */
async function claimsCommand(
  root: string,
  values: Record<string, unknown>,
): Promise<number> {
  if (!root) {
    process.stderr.write("claims needs a repository path\n");
    return 1;
  }
  const repo = buildModel(path.resolve(root));
  const claims = repositoryClaims(repo);
  const markdown = renderRepositoryClaims(repo, claims);
  const out = typeof values.out === "string" ? values.out : "aee-claims.md";
  fs.writeFileSync(out, markdown);
  process.stdout.write(`${markdown}report: ${out}\n`);
  if (typeof values.json === "string") {
    fs.writeFileSync(
      values.json,
      `${JSON.stringify(claimReport(repo, claims), null, 2)}\n`,
    );
    process.stdout.write(`claims: ${values.json}\n`);
  }
  return 0;
}

/**
 * Measure the claim truth decision against the deterministic baseline.
 */
async function claimEval(values: Record<string, unknown>): Promise<number> {
  const labelsFile = values.labels as string;
  if (!labelsFile) {
    process.stderr.write("claim-eval needs --labels\n");
    return 1;
  }
  const apiKey = openRouterApiKey() ?? "";
  if (!apiKey) {
    process.stderr.write(`${NO_CREDENTIAL_MESSAGE}\n`);
    return 1;
  }
  const model =
    typeof values.model === "string" ? values.model : "typesafe/jev-1.14";
  const margin =
    typeof values.margin === "string" ? Number(values.margin) : 0.02;
  const split =
    values.split === "dev" ||
    values.split === "holdout" ||
    values.split === "fresh" ||
    values.split === "all"
      ? values.split
      : undefined;
  const repos = parseRepoMappings(
    Array.isArray(values.repo) ? (values.repo as string[]) : [],
  );
  const result = await evaluateClaims({
    labelsFile,
    repos,
    apiKey,
    model,
    margin,
    ...(split ? { split } : {}),
  });
  const labels = JSON.parse(fs.readFileSync(labelsFile, "utf8")) as ClaimLabels;
  const markdown = renderClaimEvaluation(result, labels);
  const out =
    typeof values.out === "string" ? values.out : "aee-claim-evaluation.md";
  fs.writeFileSync(out, markdown);
  process.stdout.write(`${markdown}\nreport: ${out}\n`);
  return 0;
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    process.stderr.write(
      `${error instanceof Error ? error.stack : String(error)}\n`,
    );
    process.exitCode = 1;
  });

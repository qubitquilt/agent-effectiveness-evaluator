import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  computeProbeVariance,
  loadCorpus,
  summarizeVariance,
  type ProbeSample,
  type SuiteVariance,
} from "@aee/probe";

/**
 * The single-probe variance study.
 *
 * One run of a probe is a point estimate. The same probe, model and
 * repository run again is the only measurement of how much of that estimate
 * is the repository and how much is the run. This file reads the committed
 * probe and pilot reports, groups each probe's repeats, and publishes the
 * spread of success, T50 and trips per probe.
 *
 * It is generated, never typed: `pnpm variance --write` computes every number
 * from the committed reports, and a test re-derives the file and compares.
 */

const toolRoot = path.resolve(
  fileURLToPath(new URL("../../", import.meta.url)),
);
export const CORPUS_FILE = path.join(toolRoot, "probes", "corpus.json");
export const STUDY_FILE = path.join(toolRoot, "probes", "variance.json");
export const PILOT_DIR = path.join(toolRoot, "evals", "pilots");
export const PROBE_RUN_DIR = path.join(toolRoot, "evals", "probe-runs");

export interface StudyRun {
  repo: string;
  model: string;
  source: string;
  /** Runs per probe, read off the outcomes. */
  runsPerProbe: number;
  /** The per-probe rows and the widest spread of each measure. */
  summary: SuiteVariance;
}

/** A committed report whose probes ran once, so it has no spread to publish. */
export interface UnmeasuredReport {
  repo: string;
  model: string;
  source: string;
  probes: number;
  runsPerProbe: number;
  reason: string;
}

/** Which corpus templates have a published spread, per repository. */
export interface SpreadCoverage {
  repo: string;
  templates: string[];
  /** Templates with at least two runs of the probe. */
  measured: string[];
  /** Templates without one: they ran once, or never. */
  unmeasured: string[];
}

export interface VarianceStudy {
  schema: "aee-variance-study/v1";
  corpus: string;
  generatedBy: string;
  summary: {
    repositories: string[];
    /** Reports with at least one repeated probe. */
    runs: number;
    /** Repeated probe rows across those reports. */
    probeRows: number;
    /** Distinct probe ids with a spread. */
    distinctProbes: number;
    maxSuccessSpread: number | null;
    maxT50Spread: number | null;
    maxTripsSpread: number | null;
  };
  runs: StudyRun[];
  unmeasured: UnmeasuredReport[];
  coverage: SpreadCoverage[];
}

interface ReportOutcome {
  probeId?: unknown;
  success?: unknown;
  t50?: unknown;
  trips?: unknown;
}

interface ReportLike {
  schema?: unknown;
  repo?: unknown;
  model?: unknown;
  repeats?: unknown;
  arms?: {
    arm?: unknown;
    metrics?: { unverified?: unknown };
    outcomes?: ReportOutcome[];
  }[];
  metrics?: { unverified?: unknown };
  outcomes?: ReportOutcome[];
}

function numberOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Reduce a trimmed report outcome to the sample the study keeps. */
function toSample(outcome: ReportOutcome): ProbeSample | null {
  if (typeof outcome.probeId !== "string") return null;
  return {
    probeId: outcome.probeId,
    success: outcome.success === true,
    t50: typeof outcome.t50 === "number" ? outcome.t50 : null,
    trips: Array.isArray(outcome.trips)
      ? outcome.trips.length
      : numberOrZero(outcome.trips),
    // A report with an unverified outcome is excluded whole, so every
    // outcome that reaches here is known to have measured the repository.
    rootVerified: true,
  };
}

function readReports(dir: string): { file: string; parsed: ReportLike }[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => {
      const file = path.join(dir, name);
      return {
        file,
        parsed: JSON.parse(fs.readFileSync(file, "utf8")) as ReportLike,
      };
    });
}

/** The outcomes and model of a report, or why it cannot be read. */
function outcomesOf(parsed: ReportLike): {
  outcomes: ReportOutcome[];
  unverified: number;
  repeats: number;
} | null {
  const isPilot = parsed.schema === "aee-pilot-report/v1";
  if (isPilot) {
    const full = parsed.arms?.find((arm) => arm.arm === "full");
    if (!full) return null;
    return {
      outcomes: full.outcomes ?? [],
      unverified: numberOrZero(full.metrics?.unverified),
      repeats: numberOrZero(parsed.repeats) || 1,
    };
  }
  if (parsed.schema === "aee-probe-report/v1") {
    return {
      outcomes: parsed.outcomes ?? [],
      unverified: numberOrZero(parsed.metrics?.unverified),
      repeats: numberOrZero(parsed.repeats) || 1,
    };
  }
  return null;
}

/**
 * Build the study from the committed reports.
 *
 * A report about a repository the corpus does not cover is skipped: the study
 * is the variance of the corpus probes, not of every run that happens to be
 * committed. A report with an unverified outcome is skipped with its reason,
 * because it measured the wrong directory and its spread would be harness
 * noise wearing a probe's name.
 */
export function buildVarianceStudy(
  corpusFile = CORPUS_FILE,
  pilotDir = PILOT_DIR,
  probeRunDir = PROBE_RUN_DIR,
): VarianceStudy {
  const corpus = loadCorpus(corpusFile);
  const repositories = new Set<string>();
  const templatesByRepo = new Map<string, string[]>();
  for (const template of corpus.templates) {
    for (const repo of Object.keys(template.repositories)) {
      repositories.add(repo);
      const list = templatesByRepo.get(repo) ?? [];
      list.push(template.id);
      templatesByRepo.set(repo, list);
    }
  }
  for (const list of templatesByRepo.values()) list.sort();

  const runs: StudyRun[] = [];
  const unmeasured: UnmeasuredReport[] = [];
  const measuredByRepo = new Map<string, Set<string>>();

  const reports = [...readReports(pilotDir), ...readReports(probeRunDir)];
  for (const { file, parsed } of reports) {
    if (typeof parsed.repo !== "string" || !repositories.has(parsed.repo)) {
      continue;
    }
    // A suite file written beside its report is not a report. It carries no
    // outcomes, and listing it as an unmeasured run would pad the study with
    // files that never ran anything.
    if (
      parsed.schema !== "aee-pilot-report/v1" &&
      parsed.schema !== "aee-probe-report/v1"
    ) {
      continue;
    }
    const source = path.relative(toolRoot, file).split(path.sep).join("/");
    const repo = parsed.repo;
    const model =
      typeof parsed.model === "string" ? parsed.model : "unknown model";
    const read = outcomesOf(parsed);
    if (!read) {
      unmeasured.push({
        repo,
        model,
        source,
        probes: 0,
        runsPerProbe: 0,
        reason: "a pilot report without a full arm",
      });
      continue;
    }
    if (read.unverified > 0) {
      unmeasured.push({
        repo,
        model,
        source,
        probes: read.outcomes.length,
        runsPerProbe: 0,
        reason: `${read.unverified} unverified outcome(s): the run measured the wrong directory`,
      });
      continue;
    }

    // The study is over the corpus. A probe the corpus does not contain can
    // be repeated in the same report, and letting it in would make the
    // summary describe a wider set than the coverage block.
    const known = new Set(templatesByRepo.get(repo) ?? []);
    const samples = read.outcomes
      .map(toSample)
      .filter((sample): sample is ProbeSample => sample !== null)
      .filter((sample) => known.has(sample.probeId));
    const counts = new Map<string, number>();
    for (const sample of samples) {
      counts.set(sample.probeId, (counts.get(sample.probeId) ?? 0) + 1);
    }
    const rows = computeProbeVariance(samples);
    const summary = summarizeVariance(rows);
    if (!summary) {
      unmeasured.push({
        repo,
        model,
        source,
        probes: counts.size,
        runsPerProbe: Math.max(0, ...counts.values()),
        reason: "one run per probe: a spread needs at least two",
      });
      continue;
    }

    runs.push({
      repo,
      model,
      source,
      runsPerProbe: Math.max(...counts.values()),
      summary,
    });
    const measured = measuredByRepo.get(repo) ?? new Set<string>();
    for (const row of rows) {
      if (known.has(row.probeId)) measured.add(row.probeId);
    }
    measuredByRepo.set(repo, measured);
  }

  runs.sort(
    (a, b) => a.repo.localeCompare(b.repo) || a.model.localeCompare(b.model),
  );
  unmeasured.sort(
    (a, b) => a.repo.localeCompare(b.repo) || a.model.localeCompare(b.model),
  );

  const allRows = runs.flatMap((run) => run.summary.perProbe);
  const t50 = allRows
    .map((row) => row.t50Spread)
    .filter((value): value is number => value !== null);
  const coverage: SpreadCoverage[] = [...repositories].sort().map((repo) => {
    const templates = templatesByRepo.get(repo) ?? [];
    const measured = measuredByRepo.get(repo) ?? new Set<string>();
    return {
      repo,
      templates,
      measured: templates.filter((id) => measured.has(id)),
      unmeasured: templates.filter((id) => !measured.has(id)),
    };
  });

  return {
    schema: "aee-variance-study/v1",
    corpus: path.relative(toolRoot, corpusFile).split(path.sep).join("/"),
    generatedBy: "pnpm variance --write",
    summary: {
      repositories: [...repositories].sort(),
      runs: runs.length,
      probeRows: allRows.length,
      distinctProbes: new Set(allRows.map((row) => row.probeId)).size,
      maxSuccessSpread:
        allRows.length > 0
          ? Math.max(...allRows.map((row) => row.successSpread))
          : null,
      maxT50Spread: t50.length > 0 ? Math.max(...t50) : null,
      maxTripsSpread:
        allRows.length > 0
          ? Math.max(...allRows.map((row) => row.tripsSpread))
          : null,
    },
    runs,
    unmeasured,
    coverage,
  };
}

/** A one-screen rendering of the study for the terminal. */
export function renderVarianceStudy(study: VarianceStudy): string {
  const lines: string[] = [];
  lines.push(`Variance study over ${study.corpus}`);
  lines.push("");
  lines.push("| Repository | Model | Probe | Runs | Success | T50 | Trips |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const run of study.runs) {
    for (const row of run.summary.perProbe) {
      const t50 =
        row.t50Min === null
          ? "not reached"
          : `${row.t50Min}-${row.t50Max} (spread ${row.t50Spread})`;
      lines.push(
        `| ${run.repo} | ${run.model} | ${row.probeId} | ${row.runs} | ${row.successRate} (spread ${row.successSpread}) | ${t50} | ${row.tripsMin}-${row.tripsMax} |`,
      );
    }
  }
  if (study.unmeasured.length > 0) {
    lines.push("");
    lines.push("No spread published:");
    for (const report of study.unmeasured) {
      lines.push(
        `- ${report.repo} (${report.model}): ${report.reason}, ${report.source}`,
      );
    }
  }
  lines.push("");
  lines.push("Corpus coverage:");
  for (const entry of study.coverage) {
    lines.push(
      `- ${entry.repo}: ${entry.measured.length}/${entry.templates.length} template(s) with a published spread`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function main(argv: string[]): number {
  const write = argv.includes("--write");
  const study = buildVarianceStudy();
  process.stdout.write(renderVarianceStudy(study));
  if (write) {
    fs.writeFileSync(STUDY_FILE, `${JSON.stringify(study, null, 2)}\n`);
    process.stdout.write(
      `wrote ${path.relative(process.cwd(), STUDY_FILE)} (${study.summary.probeRows} repeated probe row(s))\n`,
    );
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}

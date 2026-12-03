#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildModel } from "@aee/discover";
import { buildScorecard, renderMarkdown } from "@aee/report";
import { runStaticAnalysis } from "@aee/static";
import { loadThresholds } from "./thresholds.js";

const HELP = `aee - agent effectiveness evaluator

Usage:
  aee scan <repo> [--json <file>] [--md <file>]     Scan a repository and write a scorecard
  aee report <report.json> [--md <file>]           Re-render a scorecard as Markdown
  aee diff <repo> --baseline <file>                Compare a scan against a committed baseline
  aee baseline <repo> --out <file>                 Write a baseline for CI to diff against
  aee eval [--fixtures <dir>]                       Run the evaluation suite over the fixtures

Options:
  --json <file>    Where to write the JSON report (default: stdout summary only)
  --md <file>      Where to write the Markdown report
  --baseline <file>  The baseline file to compare against
  --out <file>     Where to write the baseline
  --fixtures <dir> The fixture directory (default: evals/fixtures)
  --quiet          Print only the score and verdict
  -h, --help       Show this message
`;

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      json: { type: "string" },
      md: { type: "string" },
      baseline: { type: "string" },
      out: { type: "string" },
      fixtures: { type: "string" },
      quiet: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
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
    case "eval":
      return evalFixtureSuite(
        values.fixtures ?? path.join(toolRoot, "evals", "fixtures"),
      );
    default:
      process.stderr.write(`unknown command: ${command}\n\n${HELP}`);
      return 1;
  }
}

function scanRepository(root: string, toolRoot: string) {
  const absolute = path.resolve(root);
  const repo = buildModel(absolute);
  const thresholds = loadThresholds(toolRoot);
  const analysis = runStaticAnalysis(repo, thresholds);
  return buildScorecard({
    repo,
    analysis,
    thresholds,
    calibrationSet: "qubitquilt-18",
    calibrationSize: 18,
  });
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
  const scorecard = scanRepository(root, toolRoot);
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
  const scorecard = scanRepository(root, toolRoot);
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
  const current = scanRepository(root, toolRoot);
  const previous = JSON.parse(
    fs.readFileSync(baselineFile, "utf8"),
  ) as ReturnType<typeof baselineOf>;
  const delta = current.score - previous.score;
  const pillarDeltas = current.pillars
    .map((pillar, index) => ({
      id: pillar.id,
      delta: (pillar.score ?? 0) - (previous.pillars[index]?.score ?? 0),
    }))
    .filter((p) => p.delta !== 0);
  const report = {
    repo: current.repo.name,
    previousScore: previous.score,
    score: current.score,
    delta,
    level: { previous: previous.level, current: current.level },
    pillarDeltas,
    newBlockers: current.blockers.filter((b) => !previous.blockers.includes(b)),
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  return delta < 0 ? 1 : 0;
}

function baselineOf(scorecard: ReturnType<typeof scanRepository>) {
  return {
    schema: "aee-baseline/v1" as const,
    repo: scorecard.repo.name,
    inputDigest: scorecard.inputDigest,
    score: scorecard.score,
    level: scorecard.level,
    blockers: scorecard.blockers,
    pillars: scorecard.pillars.map((p) => ({ id: p.id, score: p.score })),
  };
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

import fs from "node:fs";
import path from "node:path";
import type { CheckId, Scorecard, ThresholdSet } from "@aee/core";
import { buildModel, type RepoModel } from "@aee/discover";
import {
  buildScorecard,
  decisionChecksFromReport,
  probeChecksFromReport,
  type DecisionEvidence,
  type DecisionReportLike,
  type ProbeEvidence,
  type ProbeReportLike,
} from "@aee/report";
import { runStaticAnalysis } from "@aee/static";

export interface ExpectedFinding {
  check: CheckId;
  file: string | null;
  evidence: string | null;
}

export interface FixtureGold {
  expectedChecks: Partial<Record<CheckId, "pass" | "fail" | "n/a">>;
  expectedFindings: ExpectedFinding[];
  forbiddenFindings?: ExpectedFinding[];
  expectedScore?: number;
  /**
   * Substring the merged-evidence refusal must contain.
   *
   * Set only on refusal fixtures: a decision report about another
   * repository, or an artifact of the wrong schema. The fixture passes when
   * the merge refuses with that message and fails when it does not refuse.
   */
  expectedError?: string;
}

export interface FixtureResult {
  name: string;
  passed: boolean;
  failures: string[];
  score: number;
  expectedScore?: number;
  recall: number;
  precision: number;
  missing: ExpectedFinding[];
  unexpected: ExpectedFinding[];
}

export interface SuiteResult {
  passed: boolean;
  summary: string;
  lines: string[];
  results: FixtureResult[];
}

/** Thresholds that make a fixture gate fail. */
export interface SuiteThresholds {
  recall: number;
  precision: number;
  scoreTolerance: number;
  determinismSpread: number;
}

export const DEFAULT_SUITE_THRESHOLDS: SuiteThresholds = {
  recall: 0.9,
  precision: 0.85,
  scoreTolerance: 12,
  determinismSpread: 0,
};

export interface RunSuiteOptions {
  thresholds?: Partial<SuiteThresholds>;
  repeats?: number;
}

/**
 * Fixture thresholds are permissive on purpose: a fixture asserts what the
 * tool must find, not what it must never mention.
 */
export const FIXTURE_THRESHOLDS: ThresholdSet = {
  pathMissingPer1k: 10_000,
  pathAmbiguousPer1k: 10_000,
  entryMinLines: 15,
  entryMaxLines: 300,
  entryDuplicateRatio: 0.9,
  envBlockerPercent: 50,
  probeCoverageMin: 0,
  probeSuccessMin: 0,
  probeTripMax: 10,
  provenance: {},
  calibrationSet: "fixtures",
  calibrationSize: 1,
};

/**
 * The probe evidence a fixture carries, merged the way the CLI merges it.
 *
 * A fixture directory may hold a `probe.json` pilot report next to its
 * `gold.json`. The harness turns it into checks with
 * `probeChecksFromReport`, the same function `aee scan --probe` uses, so a
 * fixture score and a CLI score over the same inputs come from the same path.
 */
function probeEvidenceOf(fixtureDir: string): ProbeEvidence | null {
  const file = path.join(fixtureDir, "probe.json");
  if (!fs.existsSync(file)) return null;
  return probeChecksFromReport(
    JSON.parse(fs.readFileSync(file, "utf8")) as ProbeReportLike,
    FIXTURE_THRESHOLDS,
  );
}

/**
 * The decision evidence a fixture carries, merged the way the CLI merges it.
 *
 * A fixture directory may hold a `decisions.json` decision report next to its
 * `gold.json`. The harness turns it into the `env-required-documented` check
 * with `decisionChecksFromReport`, the same function
 * `aee scan --decisions` uses. A report about another repository, or one
 * with the wrong schema, is refused there and surfaces here as an error.
 */
function decisionEvidenceOf(
  fixtureDir: string,
  repo: RepoModel,
): DecisionEvidence | null {
  const file = path.join(fixtureDir, "decisions.json");
  if (!fs.existsSync(file)) return null;
  return decisionChecksFromReport(
    JSON.parse(fs.readFileSync(file, "utf8")) as DecisionReportLike,
    repo,
  );
}

function sameFinding(a: ExpectedFinding, b: ExpectedFinding): boolean {
  return (
    a.check === b.check &&
    (a.file ?? null) === (b.file ?? null) &&
    (a.evidence ?? null) === (b.evidence ?? null)
  );
}

export function evaluateFixture(
  fixtureDir: string,
  thresholds: SuiteThresholds,
): FixtureResult {
  const name = path.basename(fixtureDir);
  const repoDir = path.join(fixtureDir, "repo");
  const gold = JSON.parse(
    fs.readFileSync(path.join(fixtureDir, "gold.json"), "utf8"),
  ) as FixtureGold;

  const repo = buildModel(repoDir);

  let scorecard: Scorecard;
  try {
    const probeEvidence = probeEvidenceOf(fixtureDir);
    const decisionEvidence = decisionEvidenceOf(fixtureDir, repo);
    const analysis = runStaticAnalysis(repo, FIXTURE_THRESHOLDS);
    const extraChecks = [
      ...(probeEvidence ? probeEvidence.checks : []),
      ...(decisionEvidence ? decisionEvidence.checks : []),
    ];
    scorecard = buildScorecard({
      repo,
      analysis,
      thresholds: FIXTURE_THRESHOLDS,
      calibrationSet: "fixtures",
      calibrationSize: 1,
      ...(extraChecks.length > 0 ? { extraChecks } : {}),
    });
    if (probeEvidence) {
      scorecard.calibration.probeEvidence = {
        models: probeEvidence.models,
        repeats: probeEvidence.repeats,
        successRate: probeEvidence.successRate,
        surfaceCoverage: probeEvidence.surfaceCoverage,
        documentationContribution: probeEvidence.contribution,
      };
    }
    if (decisionEvidence) {
      scorecard.calibration.decisionEvidence = {
        model: decisionEvidence.model,
        answeredBy: decisionEvidence.answeredBy,
        routedBy: decisionEvidence.routedBy,
        required: decisionEvidence.required,
        documented: decisionEvidence.documented,
        cost: decisionEvidence.cost,
      };
    }
  } catch (error) {
    // A refused artifact is a result on a refusal fixture and a failure on
    // any other. Either way it is reported against this fixture, so one bad
    // artifact does not stop the rest of the suite from being measured.
    const message = error instanceof Error ? error.message : String(error);
    if (gold.expectedError !== undefined) {
      const matched = message.includes(gold.expectedError);
      return {
        name,
        passed: matched,
        failures: matched
          ? []
          : [
              `expected refusal containing "${gold.expectedError}" but got: ${message}`,
            ],
        score: 0,
        expectedScore: gold.expectedScore,
        recall: matched ? 1 : 0,
        precision: matched ? 1 : 0,
        missing: [],
        unexpected: [],
      };
    }
    return {
      name,
      passed: false,
      failures: [`merged evidence failed: ${message}`],
      score: 0,
      expectedScore: gold.expectedScore,
      recall: 0,
      precision: 0,
      missing: [],
      unexpected: [],
    };
  }

  if (gold.expectedError !== undefined) {
    return {
      name,
      passed: false,
      failures: [
        `expected refusal containing "${gold.expectedError}" but the fixture evaluated`,
      ],
      score: scorecard.score,
      expectedScore: gold.expectedScore,
      recall: 0,
      precision: 0,
      missing: [],
      unexpected: [],
    };
  }

  const failures: string[] = [];

  for (const [id, expected] of Object.entries(gold.expectedChecks) as [
    CheckId,
    "pass" | "fail" | "n/a",
  ][]) {
    const check = scorecard.checks.find((c) => c.id === id);
    if (!check) {
      failures.push(`check ${id} was not evaluated`);
      continue;
    }
    if (expected === "n/a") {
      if (check.applicable)
        failures.push(`check ${id} was expected to be not applicable`);
      continue;
    }
    if (!check.applicable) {
      failures.push(
        `check ${id} was not applicable but was expected to be ${expected}`,
      );
      continue;
    }
    if (check.pass !== (expected === "pass")) {
      failures.push(
        `check ${id} was expected to ${expected} but was ${check.pass ? "pass" : "fail"} (${check.detail})`,
      );
    }
  }

  const actual: ExpectedFinding[] = scorecard.findings
    .filter((f) => f.severity !== "cosmetic")
    .map((f) => ({ check: f.check, file: f.file, evidence: f.evidence }));

  const expectedFindings = gold.expectedFindings ?? [];
  const forbidden = gold.forbiddenFindings ?? [];

  const missing = expectedFindings.filter(
    (e) => !actual.some((a) => sameFinding(a, e)),
  );
  const unexpected = actual.filter(
    (a) => !expectedFindings.some((e) => sameFinding(e, a)),
  );
  const wronglyReported = forbidden.filter((f) =>
    actual.some((a) => sameFinding(a, f)),
  );

  const recall =
    expectedFindings.length === 0
      ? 1
      : (expectedFindings.length - missing.length) / expectedFindings.length;
  const precision =
    actual.length === 0
      ? 1
      : (actual.length - unexpected.length) / actual.length;

  if (missing.length > 0) {
    failures.push(
      `missed ${missing.length} expected finding(s): ${missing.map((m) => m.evidence ?? m.check).join(", ")}`,
    );
  }
  if (wronglyReported.length > 0) {
    failures.push(
      `reported ${wronglyReported.length} forbidden finding(s): ${wronglyReported.map((f) => f.evidence ?? f.check).join(", ")}`,
    );
  }
  if (recall < thresholds.recall) {
    failures.push(
      `recall ${recall.toFixed(2)} below threshold ${thresholds.recall}`,
    );
  }
  if (precision < thresholds.precision) {
    failures.push(
      `precision ${precision.toFixed(2)} below threshold ${thresholds.precision}`,
    );
  }
  if (gold.expectedScore !== undefined) {
    const deviation = Math.abs(scorecard.score - gold.expectedScore);
    if (deviation > thresholds.scoreTolerance) {
      failures.push(
        `score ${scorecard.score} deviates ${deviation} from expected ${gold.expectedScore} (tolerance ${thresholds.scoreTolerance})`,
      );
    }
  }

  return {
    name,
    passed: failures.length === 0,
    failures,
    score: scorecard.score,
    expectedScore: gold.expectedScore,
    recall,
    precision,
    missing,
    unexpected,
  };
}

/** Run every fixture under a directory. */
export async function runFixtureSuite(
  fixturesDir: string,
  options: RunSuiteOptions = {},
): Promise<SuiteResult> {
  const thresholds: SuiteThresholds = {
    ...DEFAULT_SUITE_THRESHOLDS,
    ...options.thresholds,
  };
  const repeats = options.repeats ?? 3;
  const entries = fs
    .readdirSync(fixturesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => path.join(fixturesDir, e.name))
    .filter((dir) => fs.existsSync(path.join(dir, "gold.json")))
    .sort();

  const results: FixtureResult[] = [];
  const lines: string[] = [];
  let passed = true;

  for (const dir of entries) {
    const result = evaluateFixture(dir, thresholds);
    results.push(result);

    const scores: number[] = [result.score];
    for (let i = 1; i < repeats; i++)
      scores.push(evaluateFixture(dir, thresholds).score);
    const spread = Math.max(...scores) - Math.min(...scores);
    if (spread > thresholds.determinismSpread) {
      result.passed = false;
      result.failures.push(
        `score spread ${spread} across ${repeats} runs exceeds ${thresholds.determinismSpread}`,
      );
    }

    if (!result.passed) passed = false;
    lines.push(
      `  ${result.passed ? "pass" : "FAIL"} ${result.name.padEnd(28)} score ${String(result.score).padStart(3)}  recall ${result.recall.toFixed(2)}  precision ${result.precision.toFixed(2)}  spread ${spread}`,
    );
    for (const failure of result.failures) lines.push(`       - ${failure}`);
  }

  const summary = `${results.length} fixture(s), ${results.filter((r) => r.passed).length} passing`;
  return { passed, summary, lines, results };
}

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * The `diff` wiring, exercised through the real command line.
 *
 * `baseline.test.ts` proves the comparison maths on hand-built scorecards,
 * but the original defect was wiring: `diff()` never passed evidence to the
 * scan at all. Only a run of the actual command catches that regression, so
 * these tests copy a fixture repository, write hand-built probe and decision
 * artifacts, and drive `aee baseline`/`aee diff` as a user would. The entry
 * point runs under `tsx`, the same way the `aee` package script runs it, so
 * no build step can go stale.
 */
const CLI_ENTRY = fileURLToPath(new URL("./index.ts", import.meta.url));
const REPO_ROOT = path.resolve(path.dirname(CLI_ENTRY), "../../..");
const FIXTURE_REPO = path.join(
  REPO_ROOT,
  "evals",
  "fixtures",
  "clean-repo",
  "repo",
);

function runCli(args: string[]): {
  status: number;
  stdout: string;
  stderr: string;
} {
  const result = spawnSync("pnpm", ["exec", "tsx", CLI_ENTRY, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 120_000,
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

const probeReport = {
  schema: "aee-pilot-report/v1",
  repo: "example",
  model: "openrouter/example-model",
  repeats: 3,
  arms: [
    {
      arm: "full",
      description: "The repository as it is committed.",
      metrics: {
        successRate: 1,
        coverage: 1,
        tripRate: 0,
        t50Median: 3,
        unverified: 0,
      },
      outcomes: [
        { probeId: "a", surface: "docs", success: true, trips: [] },
        { probeId: "b", surface: "code", success: true, trips: [] },
      ],
    },
  ],
  contribution: { entryFile: 0, otherDocs: 0.5, allDocs: 0.5 },
};

const decisionReport = {
  schema: "aee-decisions/v1",
  repo: "example",
  decision: "config-requirement",
  model: "typesafe/jev-1.14",
  answeredBy: "baseline",
  routedBy: "labelled set",
  variables: 0,
  cost: 0,
  verdicts: [],
};

describe("aee diff through the command line", () => {
  let dir: string;
  let repo: string;
  let probeFile: string;
  let decisionsFile: string;
  let baselineWithEvidence: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "aee-diff-"));
    // The directory name is the repository name the artifacts are about.
    repo = path.join(dir, "example");
    fs.cpSync(FIXTURE_REPO, repo, { recursive: true });
    probeFile = path.join(dir, "probe.json");
    fs.writeFileSync(probeFile, `${JSON.stringify(probeReport, null, 2)}\n`);
    decisionsFile = path.join(dir, "decisions.json");
    fs.writeFileSync(
      decisionsFile,
      `${JSON.stringify(decisionReport, null, 2)}\n`,
    );
    baselineWithEvidence = path.join(dir, "baseline.json");
    const written = runCli([
      "baseline",
      repo,
      "--out",
      baselineWithEvidence,
      "--probe",
      probeFile,
      "--decisions",
      decisionsFile,
    ]);
    expect(written.status, written.stderr).toBe(0);
  }, 120_000);

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("diffs cleanly when given the artifacts the baseline was built with", () => {
    const result = runCli([
      "diff",
      repo,
      "--baseline",
      baselineWithEvidence,
      "--probe",
      probeFile,
      "--decisions",
      decisionsFile,
    ]);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.comparable).toBe(true);
    expect(report.delta).toBe(0);
    expect(report.newBlockers).toEqual([]);
  }, 60_000);

  it("refuses when diffed without the probe artifact the baseline used", () => {
    const result = runCli([
      "diff",
      repo,
      "--baseline",
      baselineWithEvidence,
      "--decisions",
      decisionsFile,
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("probe evidence differs");
    expect(result.stderr).toContain("--probe");
    const report = JSON.parse(result.stdout);
    expect(report.comparable).toBe(false);
    expect(report.delta).toBeNull();
  }, 60_000);

  it("names a missing artifact file instead of treating it as no evidence", () => {
    const missing = path.join(dir, "no-such-probe.json");
    const result = runCli([
      "diff",
      repo,
      "--baseline",
      baselineWithEvidence,
      "--probe",
      missing,
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`--probe file not found: ${missing}`);
    expect(result.stderr).not.toContain("probeEvidenceFrom");
    expect(result.stdout).toBe("");
  }, 60_000);

  it("names a missing decisions file in baseline too, without a stack trace", () => {
    const missing = path.join(dir, "no-such-decisions.json");
    const out = path.join(dir, "never-written.json");
    const result = runCli([
      "baseline",
      repo,
      "--out",
      out,
      "--decisions",
      missing,
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`--decisions file not found: ${missing}`);
    expect(result.stderr).not.toContain("decisionEvidenceFrom");
    expect(fs.existsSync(out)).toBe(false);
  }, 60_000);

  it("fails on a new blocker", () => {
    const blockedRepo = path.join(dir, "example-blocked");
    fs.cpSync(FIXTURE_REPO, blockedRepo, { recursive: true });
    const baseline = path.join(dir, "baseline-blocked.json");
    const written = runCli(["baseline", blockedRepo, "--out", baseline]);
    expect(written.status, written.stderr).toBe(0);

    // With no root entry document the repository is not oriented: a blocker.
    for (const entry of ["README.md", "AGENTS.md"]) {
      fs.rmSync(path.join(blockedRepo, entry));
    }
    const result = runCli(["diff", blockedRepo, "--baseline", baseline]);
    expect(result.status).toBe(1);
    const report = JSON.parse(result.stdout);
    expect(report.newBlockers).toContain("entry-present");
  }, 120_000);
});

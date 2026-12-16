import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  parseTrajectory,
  writeRecording,
  type StreamEvent,
} from "@aee/driver-opencode";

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
const CLAIM_FIXTURE_REPO = path.join(
  REPO_ROOT,
  "evals",
  "fixtures",
  "claim-evidence-failing",
  "repo",
);

function runCli(
  args: string[],
  env?: NodeJS.ProcessEnv,
): {
  status: number;
  stdout: string;
  stderr: string;
} {
  const result = spawnSync("pnpm", ["exec", "tsx", CLI_ENTRY, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 120_000,
    ...(env ? { env } : {}),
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

describe("aee claims and scan --claims through the command line", () => {
  let dir: string;
  let repo: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "aee-claims-"));
    // The directory name is the repository name the artifacts are about.
    repo = path.join(dir, "repo");
    fs.cpSync(CLAIM_FIXTURE_REPO, repo, { recursive: true });
  }, 120_000);

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("writes a claim artifact that scan merges into a failing check", () => {
    const claimsFile = path.join(dir, "claims.json");
    const markdownFile = path.join(dir, "claims.md");
    const written = runCli([
      "claims",
      repo,
      "--json",
      claimsFile,
      "--out",
      markdownFile,
    ]);
    expect(written.status, written.stderr).toBe(0);

    const artifact = JSON.parse(fs.readFileSync(claimsFile, "utf8"));
    expect(artifact.schema).toBe("aee-claims/v1");
    expect(artifact.repo).toBe("repo");
    expect(artifact.answeredBy).toBe("baseline");
    const retries = artifact.verdicts.find(
      (verdict: { variable: string }) => verdict.variable === "SERVICE_RETRIES",
    );
    expect(retries).toMatchObject({
      documentedValue: "5",
      codeValue: "3",
      contradicted: true,
      file: "AGENTS.md",
      line: 8,
      codeFile: "src/index.ts",
      codeLine: 1,
    });
    const timeout = artifact.verdicts.find(
      (verdict: { variable: string }) => verdict.variable === "SERVICE_TIMEOUT",
    );
    expect(timeout.contradicted).toBe(false);

    const scorecardFile = path.join(dir, "scorecard.json");
    const scanned = runCli([
      "scan",
      repo,
      "--claims",
      claimsFile,
      "--json",
      scorecardFile,
      "--quiet",
    ]);
    expect(scanned.status, scanned.stderr).toBe(0);
    const scorecard = JSON.parse(fs.readFileSync(scorecardFile, "utf8"));
    const check = scorecard.checks.find(
      (candidate: { id: string }) => candidate.id === "env-defaults-accurate",
    );
    expect(check.pillar).toBe("accuracy");
    expect(check.band).toBe("repo");
    expect(check.pass).toBe(false);
    expect(check.findings).toHaveLength(1);
    expect(check.findings[0].detail).toContain("src/index.ts:1");
    expect(scorecard.calibration.claimEvidence).toMatchObject({
      answeredBy: "baseline",
      claims: 2,
      contradicted: 1,
      cost: 0,
    });
  }, 120_000);

  it("regenerates the claim-heading fixture artifact from its documents", () => {
    // The eval suite only merges the committed artifact; it never runs the
    // extractor. This test is what stops the heading grammar from silently
    // stopping matching the fixture it was measured against.
    const headingDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "aee-claim-heading-"),
    );
    try {
      const headingRepo = path.join(headingDir, "repo");
      fs.cpSync(
        path.join(REPO_ROOT, "evals/fixtures/claim-heading/repo"),
        headingRepo,
        { recursive: true },
      );
      const claimsFile = path.join(headingDir, "claims.json");
      const written = runCli([
        "claims",
        headingRepo,
        "--json",
        claimsFile,
        // Without --out the command writes aee-claims.md into the cwd,
        // which then fails the format check.
        "--out",
        path.join(headingDir, "claims.md"),
      ]);
      expect(written.status, written.stderr).toBe(0);
      const generated = JSON.parse(fs.readFileSync(claimsFile, "utf8"));
      const committed = JSON.parse(
        fs.readFileSync(
          path.join(REPO_ROOT, "evals/fixtures/claim-heading/claims.json"),
          "utf8",
        ),
      );
      expect(generated).toEqual(committed);
    } finally {
      fs.rmSync(headingDir, { recursive: true, force: true });
    }
  }, 120_000);

  it("does not evaluate the claim check without a claim artifact", () => {
    const scorecardFile = path.join(dir, "plain-scorecard.json");
    const scanned = runCli(["scan", repo, "--json", scorecardFile, "--quiet"]);
    expect(scanned.status, scanned.stderr).toBe(0);
    const scorecard = JSON.parse(fs.readFileSync(scorecardFile, "utf8"));
    expect(
      scorecard.checks.some(
        (candidate: { id: string }) => candidate.id === "env-defaults-accurate",
      ),
    ).toBe(false);
  }, 60_000);

  it("refuses a decision report passed to --claims, naming both schemas", () => {
    const decisionsFile = path.join(dir, "decisions.json");
    fs.writeFileSync(
      decisionsFile,
      `${JSON.stringify({
        schema: "aee-decisions/v1",
        repo: "repo",
        decision: "config-requirement",
        model: "typesafe/jev-1.14",
        answeredBy: "baseline",
        routedBy: "labelled set",
        variables: 0,
        cost: 0,
        verdicts: [],
      })}\n`,
    );
    const result = runCli(["scan", repo, "--claims", decisionsFile]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'expected a claim report with schema "aee-claims/v1", got "aee-decisions/v1"',
    );
    expect(result.stderr).not.toContain("claimEvidenceFrom");
    expect(result.stdout).toBe("");
  }, 60_000);

  it("refuses a malformed claim artifact by name, without a stack trace", () => {
    const malformedFile = path.join(dir, "malformed-claims.json");
    fs.writeFileSync(
      malformedFile,
      `${JSON.stringify({
        schema: "aee-claims/v1",
        repo: "repo",
        decision: "claim-truth",
        model: "",
        answeredBy: "baseline",
        routedBy: "default",
        claims: 1,
        cost: 0,
      })}\n`,
    );
    const result = runCli(["scan", repo, "--claims", malformedFile]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("the claim report has no verdicts array");
    expect(result.stderr).not.toContain("claimEvidenceFrom");
    expect(result.stderr).not.toContain("TypeError");
    expect(result.stdout).toBe("");
  }, 60_000);

  it("names a missing claims file instead of treating it as no evidence", () => {
    const missing = path.join(dir, "no-such-claims.json");
    const result = runCli(["scan", repo, "--claims", missing]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`--claims file not found: ${missing}`);
    expect(result.stderr).not.toContain("claimEvidenceFrom");
    expect(result.stdout).toBe("");
  }, 60_000);
});

describe("aee replay through the command line", () => {
  const probe = {
    id: "replay:command",
    kind: "command",
    surface: ".",
    prompt: "Which command runs the tests?",
    gold: [{ all: ["pnpm test"] }],
    forbiddenEntities: [],
    requiredReads: [],
    maxTurns: 4,
    origin: "seeded",
  };
  const events: StreamEvent[] = [
    {
      type: "session.step.started",
      data: { sessionID: "ses_cli", assistantMessageID: "msg_1" },
    },
    {
      type: "session.text.ended",
      data: {
        sessionID: "ses_cli",
        assistantMessageID: "msg_1",
        ordinal: 0,
        text: "The tests run with pnpm test.",
      },
    },
    {
      type: "session.step.ended",
      data: {
        sessionID: "ses_cli",
        assistantMessageID: "msg_1",
        finish: "stop",
        cost: 0.001,
        tokens: { input: 50, output: 5 },
      },
    },
  ];

  let dir: string;
  let repo: string;
  let suiteFile: string;
  let recordingDir: string;
  let eventsFile: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "aee-replay-cli-"));
    repo = path.join(dir, "example");
    fs.cpSync(FIXTURE_REPO, repo, { recursive: true });
    suiteFile = path.join(dir, "suite.json");
    fs.writeFileSync(
      suiteFile,
      `${JSON.stringify(
        { schema: "aee-probes/v1", repo: "example", probes: [probe] },
        null,
        2,
      )}\n`,
    );
    recordingDir = path.join(dir, "records");
    const trajectory = parseTrajectory(events, {
      taskId: probe.id,
      root: repo,
    });
    eventsFile = writeRecording(recordingDir, probe.id, events, trajectory, {
      redact: false,
    }).eventsFile;
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("re-scores a raw recording with no credential available", () => {
    const reportFile = path.join(dir, "replay-report.json");
    // An empty home has no OpenCode auth store, so a run that needed a key
    // would fail here. Replay must not read one at all.
    const result = runCli(
      [
        "replay",
        repo,
        "--recording",
        recordingDir,
        "--suite",
        suiteFile,
        "--json",
        reportFile,
      ],
      { ...process.env, HOME: dir, OPENROUTER_API_KEY: "" },
    );
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(fs.readFileSync(reportFile, "utf8")) as {
      schema: string;
      suite: { replayed: number };
      outcomes: { success: boolean; t50: number | null }[];
      comparisons: { source: string; unexplained: number }[];
    };
    expect(report.schema).toBe("aee-replay-report/v1");
    expect(report.suite.replayed).toBe(1);
    expect(report.outcomes[0]?.success).toBe(true);
    expect(report.outcomes[0]?.t50).toBe(0);
    expect(
      report.comparisons.find((c) => c.source === "manifest")?.unexplained,
    ).toBe(0);
  }, 120_000);

  it("refuses a recording that does not match its manifest", () => {
    fs.appendFileSync(eventsFile, "\n");
    const result = runCli([
      "replay",
      repo,
      "--recording",
      recordingDir,
      "--suite",
      suiteFile,
    ]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("does not match its manifest");
    expect(result.stdout).not.toContain("successRate");
  }, 120_000);
});

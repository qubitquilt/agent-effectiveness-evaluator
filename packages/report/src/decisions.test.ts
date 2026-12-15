import { describe, expect, it } from "vitest";
import type { RepoModel } from "@aee/discover";
import {
  decisionChecksFromReport,
  type DecisionReportLike,
} from "./decisions.js";

function repo(docText: string, envExampleVars: string[] = []): RepoModel {
  return {
    name: "example",
    docText,
    envExampleVars: new Set(envExampleVars),
  } as unknown as RepoModel;
}

function report(
  overrides: Partial<DecisionReportLike> = {},
): DecisionReportLike {
  return {
    schema: "aee-decisions/v1",
    repo: "example",
    decision: "config-requirement",
    model: "typesafe/jev-1.14",
    answeredBy: "model",
    routedBy: "labelled set",
    variables: 2,
    cost: 0.002,
    verdicts: [
      {
        name: "DATABASE_URL",
        probability: 0.97,
        required: true,
        reason: "the work that uses it does not happen without it",
        files: ["src/server.ts"],
        baselineProbability: 0.95,
        baselineReason: "the process refuses to continue without it",
      },
      {
        name: "LOG_LEVEL",
        probability: 0.12,
        required: false,
        reason: "the work that uses it happens without it",
        files: ["src/logger.ts"],
        baselineProbability: 0.05,
        baselineReason: "every read falls back to a default",
      },
    ],
    ...overrides,
  };
}

describe("decisionChecksFromReport", () => {
  it("fails when a required variable is named in no document", () => {
    const evidence = decisionChecksFromReport(report(), repo("nothing here"));
    const check = evidence.checks[0]!;
    expect(check.id).toBe("env-required-documented");
    expect(check.pillar).toBe("accuracy");
    expect(check.pass).toBe(false);
    expect(check.findings.map((f) => f.detail)).toEqual([
      "DATABASE_URL is required (0.97) and is named in no document",
    ]);
    expect(check.findings[0]!.file).toBe("src/server.ts");
    expect(evidence.required).toBe(1);
    expect(evidence.documented).toBe(0);
  });

  it("passes when the documentation names the required variable", () => {
    const evidence = decisionChecksFromReport(
      report(),
      repo("set DATABASE_URL before running"),
    );
    expect(evidence.checks[0]!.pass).toBe(true);
    expect(evidence.checks[0]!.findings).toHaveLength(0);
    expect(evidence.documented).toBe(1);
  });

  it("counts the environment example as documentation", () => {
    const evidence = decisionChecksFromReport(
      report(),
      repo("", ["DATABASE_URL"]),
    );
    expect(evidence.checks[0]!.pass).toBe(true);
  });

  it("does not fail on a variable the code does not need", () => {
    const evidence = decisionChecksFromReport(report(), repo("nothing here"));
    const finding = evidence.checks[0]!.findings[0]!;
    expect(finding.detail).not.toContain("LOG_LEVEL");
  });

  it("records who answered and how that was decided", () => {
    const evidence = decisionChecksFromReport(report(), repo("nothing here"));
    expect(evidence.answeredBy).toBe("model");
    expect(evidence.routedBy).toBe("labelled set");
    expect(evidence.cost).toBe(0.002);
  });

  it("refuses a report with the wrong schema, naming the expected one", () => {
    expect(() =>
      decisionChecksFromReport(
        report({ schema: "aee-pilot-report/v1" }),
        repo("nothing here"),
      ),
    ).toThrow(
      'expected a decision report with schema "aee-decisions/v1", got "aee-pilot-report/v1"',
    );
  });

  it("refuses a claim report, naming both schemas", () => {
    expect(() =>
      decisionChecksFromReport(
        report({ schema: "aee-claims/v1" }),
        repo("nothing here"),
      ),
    ).toThrow(
      'expected a decision report with schema "aee-decisions/v1", got "aee-claims/v1"',
    );
  });

  it("refuses a null report with the schema message, not a TypeError", () => {
    expect(() =>
      decisionChecksFromReport(
        null as unknown as DecisionReportLike,
        repo("nothing here"),
      ),
    ).toThrow(
      'expected a decision report with schema "aee-decisions/v1", got "undefined"',
    );
  });

  it("refuses a report about another repository", () => {
    expect(() =>
      decisionChecksFromReport(
        report({ repo: "somewhere-else" }),
        repo("nothing here"),
      ),
    ).toThrow(/somewhere-else/);
  });
});

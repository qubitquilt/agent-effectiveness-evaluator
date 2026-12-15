import { describe, expect, it } from "vitest";
import type { RepoModel } from "@aee/discover";
import { claimChecksFromReport, type ClaimReportLike } from "./claims.js";

function repo(read: string[]): RepoModel {
  return {
    name: "example",
    configVars: read.map((name) => ({ name, testOnly: false })),
  } as unknown as RepoModel;
}

function report(overrides: Partial<ClaimReportLike> = {}): ClaimReportLike {
  return {
    schema: "aee-claims/v1",
    repo: "example",
    decision: "claim-truth",
    model: "",
    answeredBy: "baseline",
    routedBy: "default",
    claims: 2,
    cost: 0,
    verdicts: [
      {
        id: "docs/config.md:10:SERVICE_RETRIES",
        variable: "SERVICE_RETRIES",
        documentedValue: "5",
        codeValue: "3",
        contradicted: true,
        probability: 0.05,
        reason: "the code falls back to 3",
        file: "docs/config.md",
        line: 10,
        codeFile: "src/config.ts",
        codeLine: 4,
        baselineProbability: 0.05,
        baselineReason: "the code falls back to 3",
      },
      {
        id: "docs/config.md:11:SERVICE_TIMEOUT",
        variable: "SERVICE_TIMEOUT",
        documentedValue: "30",
        codeValue: "30",
        contradicted: false,
        probability: 0.95,
        reason: "the code falls back to 30 (src/config.ts:5)",
        file: "docs/config.md",
        line: 11,
        codeFile: "src/config.ts",
        codeLine: 5,
        baselineProbability: 0.95,
        baselineReason: "the code falls back to 30 (src/config.ts:5)",
      },
    ],
    ...overrides,
  };
}

describe("claimChecksFromReport", () => {
  it("fails when the code contradicts a documented default", () => {
    const evidence = claimChecksFromReport(
      report(),
      repo(["SERVICE_RETRIES", "SERVICE_TIMEOUT"]),
    );
    const check = evidence.checks[0]!;
    expect(check.id).toBe("env-defaults-accurate");
    expect(check.pillar).toBe("accuracy");
    expect(check.band).toBe("repo");
    expect(check.pass).toBe(false);
    expect(check.findings).toHaveLength(1);
    expect(check.findings[0]!.file).toBe("docs/config.md");
    expect(check.findings[0]!.line).toBe(10);
    expect(check.findings[0]!.detail).toBe(
      "SERVICE_RETRIES is documented as 5 but the code uses 3 (src/config.ts:4)",
    );
    expect(check.findings[0]!.evidence).toBe("the code falls back to 3");
    expect(evidence.claims).toBe(2);
    expect(evidence.contradicted).toBe(1);
    expect(evidence.unsettled).toBe(0);
  });

  it("names the document and the code in the finding detail", () => {
    const evidence = claimChecksFromReport(
      report(),
      repo(["SERVICE_RETRIES", "SERVICE_TIMEOUT"]),
    );
    const finding = evidence.checks[0]!.findings[0]!;
    expect(finding.detail).toContain("src/config.ts:4");
    expect(finding.detail).toContain("3");
  });

  it("passes when every documented default agrees", () => {
    const agreeing = report({
      verdicts: [
        {
          id: "docs/config.md:11:SERVICE_TIMEOUT",
          variable: "SERVICE_TIMEOUT",
          documentedValue: "30",
          codeValue: "30",
          contradicted: false,
          probability: 0.95,
          reason: "the code falls back to 30 (src/config.ts:5)",
          file: "docs/config.md",
          line: 11,
          codeFile: "src/config.ts",
          codeLine: 5,
          baselineProbability: 0.95,
          baselineReason: "the code falls back to 30 (src/config.ts:5)",
        },
      ],
      claims: 1,
    });
    const evidence = claimChecksFromReport(agreeing, repo(["SERVICE_TIMEOUT"]));
    expect(evidence.checks[0]!.pass).toBe(true);
    expect(evidence.checks[0]!.findings).toHaveLength(0);
    expect(evidence.contradicted).toBe(0);
  });

  it("does not fail on a default nobody could settle", () => {
    const unsettled = report({
      verdicts: [
        {
          id: "docs/config.md:12:SERVICE_MODE",
          variable: "SERVICE_MODE",
          documentedValue: "safe",
          codeValue: null,
          contradicted: false,
          probability: 0.5,
          reason: "the code has no visible default for the variable",
          file: "docs/config.md",
          line: 12,
          codeFile: null,
          codeLine: null,
          baselineProbability: 0.5,
          baselineReason: "the code has no visible default for the variable",
        },
      ],
      claims: 1,
    });
    const evidence = claimChecksFromReport(unsettled, repo(["SERVICE_MODE"]));
    expect(evidence.checks[0]!.pass).toBe(true);
    expect(evidence.checks[0]!.findings).toHaveLength(0);
    expect(evidence.unsettled).toBe(1);
    expect(evidence.checks[0]!.detail).toBe(
      "no documented default is contradicted: 0 agree with the code and 1 could not be settled, of 1 checked",
    );
  });

  it("emits no finding for a claim about a variable the code does not read", () => {
    const evidence = claimChecksFromReport(report(), repo(["SERVICE_TIMEOUT"]));
    expect(evidence.checks[0]!.pass).toBe(true);
    expect(evidence.checks[0]!.findings).toHaveLength(0);
    expect(evidence.claims).toBe(1);
  });

  it("ignores a variable read only in test code", () => {
    const testOnlyRepo = {
      name: "example",
      configVars: [{ name: "SERVICE_RETRIES", testOnly: true }],
    } as unknown as RepoModel;
    const evidence = claimChecksFromReport(report(), testOnlyRepo);
    expect(evidence.checks[0]!.pass).toBe(true);
    expect(evidence.claims).toBe(0);
  });

  it("is not applicable when no verdict is about a variable the code reads", () => {
    const evidence = claimChecksFromReport(report(), repo([]));
    const check = evidence.checks[0]!;
    expect(check.applicable).toBe(false);
    expect(check.pass).toBe(true);
    expect(check.detail).toBe(
      "no documented defaults to check against variables the code reads",
    );
    expect(evidence.claims).toBe(0);
    expect(evidence.unsettled).toBe(0);
  });

  it("refuses a report with no verdicts array, naming the shape", () => {
    expect(() =>
      claimChecksFromReport(
        report({ verdicts: undefined as never }),
        repo(["SERVICE_RETRIES"]),
      ),
    ).toThrow("the claim report has no verdicts array");
  });

  it("refuses a report whose cost is not a number", () => {
    expect(() =>
      claimChecksFromReport(
        report({ cost: "free" as never }),
        repo(["SERVICE_RETRIES"]),
      ),
    ).toThrow('the claim report cost must be a number, got "free"');
  });

  it("refuses a verdict with a missing field instead of crashing", () => {
    const broken = report({
      verdicts: [
        {
          id: "docs/config.md:10:SERVICE_RETRIES",
          variable: "SERVICE_RETRIES",
          documentedValue: "5",
          codeValue: "3",
          contradicted: true,
          probability: 0.05,
          reason: "the code falls back to 3",
          // file deliberately missing
        } as never,
      ],
    });
    expect(() =>
      claimChecksFromReport(broken, repo(["SERVICE_RETRIES"])),
    ).toThrow(/malformed verdict/);
  });

  it("records who answered and how that was decided", () => {
    const evidence = claimChecksFromReport(
      report(),
      repo(["SERVICE_RETRIES", "SERVICE_TIMEOUT"]),
    );
    expect(evidence.answeredBy).toBe("baseline");
    expect(evidence.routedBy).toBe("default");
    expect(evidence.model).toBe("");
    expect(evidence.cost).toBe(0);
  });

  it("refuses a config-requirement report, naming both schemas", () => {
    expect(() =>
      claimChecksFromReport(
        report({ schema: "aee-decisions/v1" }),
        repo(["SERVICE_RETRIES"]),
      ),
    ).toThrow(
      'expected a claim report with schema "aee-claims/v1", got "aee-decisions/v1"',
    );
  });

  it("refuses a null report with the schema message, not a TypeError", () => {
    expect(() =>
      claimChecksFromReport(
        null as unknown as ClaimReportLike,
        repo(["SERVICE_RETRIES"]),
      ),
    ).toThrow(
      'expected a claim report with schema "aee-claims/v1", got "undefined"',
    );
  });

  it("refuses a report about another repository", () => {
    expect(() =>
      claimChecksFromReport(
        report({ repo: "somewhere-else" }),
        repo(["SERVICE_RETRIES"]),
      ),
    ).toThrow(/somewhere-else/);
  });
});

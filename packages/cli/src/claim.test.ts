import { describe, expect, it } from "vitest";
import type { RepoModel } from "@aee/discover";
import type { ClaimCase } from "@aee/decisions";
import { claimReport } from "./claim.js";

function repo(): RepoModel {
  return { name: "example" } as unknown as RepoModel;
}

function claimCase(overrides: Partial<ClaimCase> = {}): ClaimCase {
  return {
    id: "docs/config.md:8:SERVICE_RETRIES",
    kind: "env-default",
    variable: "SERVICE_RETRIES",
    value: "5",
    text: "`SERVICE_RETRIES` defaults to `5` when the variable is not set.",
    file: "docs/config.md",
    line: 8,
    sites: [
      {
        file: "src/config.ts",
        line: 3,
        expression: "process.env.SERVICE_RETRIES",
        context: "process.env.SERVICE_RETRIES",
        scope: "process.env.SERVICE_RETRIES",
        testOnly: false,
        isRead: true,
      },
    ],
    fallbacks: [],
    constants: new Map(),
    defaultConstant: null,
    ...overrides,
  };
}

function reportFor(entry: ClaimCase) {
  return claimReport(repo(), [entry]);
}

describe("claimReport", () => {
  it("publishes the matching fallback, not the first one", () => {
    const report = reportFor(
      claimCase({
        fallbacks: [
          { token: '"3"', value: "3", file: "b.ts", line: 2 },
          { token: '"5"', value: "5", file: "a.ts", line: 1 },
        ],
      }),
    );
    const [verdict] = report.verdicts;
    expect(verdict).toMatchObject({
      documentedValue: "5",
      codeValue: "5",
      codeFile: "a.ts",
      codeLine: 1,
      contradicted: false,
      probability: 0.95,
    });
  });

  it("publishes no code value when several distinct values leave the claim unsettled", () => {
    const report = reportFor(
      claimCase({
        value: "7",
        fallbacks: [
          { token: '"3"', value: "3", file: "b.ts", line: 2 },
          { token: '"5"', value: "5", file: "a.ts", line: 1 },
        ],
      }),
    );
    const [verdict] = report.verdicts;
    expect(verdict).toMatchObject({
      documentedValue: "7",
      codeValue: null,
      codeFile: null,
      codeLine: null,
      contradicted: false,
      probability: 0.5,
    });
  });

  it("publishes the single distinct fallback when the document contradicts it", () => {
    const report = reportFor(
      claimCase({
        fallbacks: [{ token: '"3"', value: "3", file: "b.ts", line: 2 }],
      }),
    );
    const [verdict] = report.verdicts;
    expect(verdict).toMatchObject({
      codeValue: "3",
      codeFile: "b.ts",
      codeLine: 2,
      contradicted: true,
      probability: 0.05,
    });
  });

  it("publishes the default constant when it matches beside another fallback", () => {
    const report = reportFor(
      claimCase({
        fallbacks: [{ token: '"3"', value: "3", file: "b.ts", line: 2 }],
        defaultConstant: {
          name: "DEFAULT_SERVICE_RETRIES",
          value: "5",
          file: "src/defaults.ts",
          line: 4,
        },
      }),
    );
    const [verdict] = report.verdicts;
    expect(verdict).toMatchObject({
      codeValue: "5",
      codeFile: "src/defaults.ts",
      codeLine: 4,
      contradicted: false,
      probability: 0.95,
    });
  });
});

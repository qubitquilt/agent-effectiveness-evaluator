import type { ConfigVarSite } from "@aee/discover";
import { describe, expect, it } from "vitest";
import {
  baselineClaimTruth,
  codeValueForClaim,
  requirementForClaim,
  type ClaimCase,
} from "./claims.js";
import { decideClaims } from "./runner.js";

function site(overrides: Partial<ConfigVarSite> = {}): ConfigVarSite {
  return {
    file: "src/index.ts",
    line: 3,
    expression: "process.env.SERVICE_PORT",
    context: "process.env.SERVICE_PORT",
    scope: "process.env.SERVICE_PORT",
    testOnly: false,
    isRead: true,
    ...overrides,
  };
}

function optionalCase(sites: ConfigVarSite[]): ClaimCase {
  return {
    id: "AGENTS.md:9:SERVICE_PORT:optional",
    kind: "env-optional",
    variable: "SERVICE_PORT",
    value: "optional",
    text: "`SERVICE_PORT` is optional.",
    file: "AGENTS.md",
    line: 9,
    sites,
    fallbacks: [],
    constants: new Map(),
    defaultConstant: null,
  };
}

describe("the optional claim baseline", () => {
  it("contradicts a documented optional when the code refuses without it", () => {
    const entry = optionalCase([
      site({
        context:
          "if (!process.env.SERVICE_PORT) {\n  throw new Error('SERVICE_PORT is required');\n}",
      }),
    ]);
    const requirement = requirementForClaim(entry);
    expect(requirement).toMatchObject({
      settled: true,
      required: true,
      file: "src/index.ts",
      line: 3,
    });
    const [verdict] = baselineClaimTruth([entry]);
    expect(verdict?.probability).toBeLessThan(0.5);
    expect(verdict?.reason).toContain("the code cannot run without it");
    expect(codeValueForClaim(entry)).toMatchObject({
      value: "required",
      file: "src/index.ts",
      line: 3,
    });
  });

  it("agrees when every read falls back to a default", () => {
    const entry = optionalCase([
      site({
        expression: 'process.env.SERVICE_PORT ?? "3000"',
        context: 'process.env.SERVICE_PORT ?? "3000"',
      }),
    ]);
    const [verdict] = baselineClaimTruth([entry]);
    expect(verdict?.probability).toBeGreaterThan(0.5);
    expect(verdict?.reason).toContain("the code runs without it");
    expect(codeValueForClaim(entry)).toMatchObject({ value: "optional" });
  });

  it("stays unsettled when the requirement is not decisive", () => {
    const entry = optionalCase([site()]);
    expect(requirementForClaim(entry).settled).toBe(false);
    const [verdict] = baselineClaimTruth([entry]);
    expect(verdict?.probability).toBe(0.5);
    expect(codeValueForClaim(entry)).toBeNull();
  });

  it("refuses an optional case before building a default question", async () => {
    await expect(decideClaims({} as never, [optionalCase([])])).rejects.toThrow(
      /documented optional claim/,
    );
  });
});

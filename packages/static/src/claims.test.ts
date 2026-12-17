import type { RepoModel } from "@aee/discover";
import { describe, expect, it } from "vitest";
import { extractClaims, type DocClaim } from "./claims.js";

function model(docs: Record<string, string>, variables: string[]): RepoModel {
  return {
    name: "fixture",
    docs: Object.entries(docs).map(([relative, text]) => ({
      absolute: relative,
      relative,
      lines: text.split("\n").length,
      bytes: text.length,
      text,
      archive: false,
    })),
    configVars: variables.map((name) => ({
      name,
      source: "src/index.ts",
      testOnly: false,
      sites: [],
      fallbacks: [],
      defaultConstant: null,
    })),
  } as unknown as RepoModel;
}

function ofKind(claims: DocClaim[], kind: DocClaim["kind"]): DocClaim[] {
  return claims.filter((claim) => claim.kind === kind);
}

describe("extractClaims, documented defaults", () => {
  it("binds a default to the variable beside it", () => {
    const claims = extractClaims(
      model({ "AGENTS.md": "`SERVICE_TIMEOUT` defaults to `30` seconds." }, [
        "SERVICE_TIMEOUT",
      ]),
    );
    expect(ofKind(claims, "env-default")).toMatchObject([
      { variable: "SERVICE_TIMEOUT", value: "30" },
    ]);
  });
});

describe("extractClaims, documented optional variables", () => {
  it("reads a variable followed by an optional marker", () => {
    const claims = extractClaims(
      model(
        {
          "AGENTS.md":
            "`SERVICE_PORT` is optional. The server picks a port when it is unset.",
        },
        ["SERVICE_PORT"],
      ),
    );
    expect(ofKind(claims, "env-optional")).toMatchObject([
      { variable: "SERVICE_PORT", value: "optional" },
    ]);
  });

  it("reads an optional marker before the variable", () => {
    const claims = extractClaims(
      model({ "AGENTS.md": "The optional `SERVICE_PORT` override wins." }, [
        "SERVICE_PORT",
      ]),
    );
    expect(
      ofKind(claims, "env-optional").map((claim) => claim.variable),
    ).toEqual(["SERVICE_PORT"]);
  });

  it("does not bind a marker across the end of a sentence", () => {
    const claims = extractClaims(
      model(
        {
          "AGENTS.md":
            "`SERVICE_PORT` is read here. Optional with PKCE, which is a sentence about something else.",
        },
        ["SERVICE_PORT"],
      ),
    );
    expect(ofKind(claims, "env-optional")).toHaveLength(0);
  });

  it("binds one marker to the nearest variable only", () => {
    const claims = extractClaims(
      model(
        {
          "AGENTS.md":
            "Prefer `NTFY_URL` + optional `NTFY_TOKEN` for authenticated topics.",
        },
        ["NTFY_URL", "NTFY_TOKEN"],
      ),
    );
    expect(
      ofKind(claims, "env-optional").map((claim) => claim.variable),
    ).toEqual(["NTFY_TOKEN"]);
  });

  it("reads a table status cell as a claim about the row subject", () => {
    const claims = extractClaims(
      model(
        {
          "AGENTS.md":
            "| `STOCK_GROUP_N` / `EMAIL_GROUP_N` | Routing groups; `STOCK_LIST` limits them | Optional |",
        },
        ["STOCK_GROUP_N", "EMAIL_GROUP_N", "STOCK_LIST"],
      ),
    );
    expect(
      ofKind(claims, "env-optional")
        .map((claim) => claim.variable)
        .sort(),
    ).toEqual(["EMAIL_GROUP_N", "STOCK_GROUP_N"]);
  });

  it("does not claim a variable the code does not read", () => {
    const claims = extractClaims(
      model({ "AGENTS.md": "`SERVICE_PORT` is optional." }, []),
    );
    expect(claims).toHaveLength(0);
  });

  it("does not read a negated marker as optional", () => {
    const claims = extractClaims(
      model(
        {
          "AGENTS.md":
            "`API_KEY` is not optional. `API_SECRET` is non-optional. `API_TOKEN` is never optional. `API_STRICT` is not strictly optional. `API_LEGACY` is no longer optional.",
        },
        ["API_KEY", "API_SECRET", "API_TOKEN", "API_STRICT", "API_LEGACY"],
      ),
    );
    expect(ofKind(claims, "env-optional")).toHaveLength(0);
  });

  it("still reads 'not required' as optional", () => {
    const claims = extractClaims(
      model({ "AGENTS.md": "`SERVICE_PORT` is not required." }, [
        "SERVICE_PORT",
      ]),
    );
    expect(
      ofKind(claims, "env-optional").map((claim) => claim.variable),
    ).toEqual(["SERVICE_PORT"]);
  });

  it("ignores a marker inside a code span", () => {
    const claims = extractClaims(
      model(
        { "AGENTS.md": "`SERVICE_PORT` controls the `optional` middleware." },
        ["SERVICE_PORT"],
      ),
    );
    expect(ofKind(claims, "env-optional")).toHaveLength(0);
  });

  it("reads a wrapped marker before the variable", () => {
    const claims = extractClaims(
      model(
        {
          "AGENTS.md":
            "(optional) `SERVICE_PORT`, [optional] `SERVICE_TIMEOUT`, *optional* `SERVICE_HOST`.",
        },
        ["SERVICE_PORT", "SERVICE_TIMEOUT", "SERVICE_HOST"],
      ),
    );
    expect(
      ofKind(claims, "env-optional")
        .map((claim) => claim.variable)
        .sort(),
    ).toEqual(["SERVICE_HOST", "SERVICE_PORT", "SERVICE_TIMEOUT"]);
  });
});

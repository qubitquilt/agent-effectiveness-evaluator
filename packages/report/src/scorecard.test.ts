import type { ThresholdSet } from "@aee/core";
import type { RepoModel } from "@aee/discover";
import { describe, expect, it } from "vitest";
import { computeInputDigest } from "./scorecard.js";

const thresholds: ThresholdSet = {
  pathMissingPer1k: 320,
  pathAmbiguousPer1k: 114,
  entryMinLines: 15,
  entryMaxLines: 300,
  entryDuplicateRatio: 0.9,
  envBlockerPercent: 50,
  probeCoverageMin: 1,
  probeSuccessMin: 1,
  probeTripMax: 0,
  provenance: {},
  calibrationSet: "test",
  calibrationSize: 0,
};

function repo(overrides: {
  name?: string;
  rootPackageName?: string | null;
}): RepoModel {
  return {
    name: overrides.name ?? "alpha",
    root: `/tmp/${overrides.name ?? "alpha"}`,
    rootPackageName: overrides.rootPackageName ?? null,
    docs: [],
    surfaces: [],
    services: [],
    scriptNames: new Set<string>(),
    makeTargets: new Set<string>(),
    configVars: [],
  } as unknown as RepoModel;
}

describe("computeInputDigest", () => {
  it("does not depend on the checkout directory name", () => {
    const a = computeInputDigest(repo({ name: "alpha" }), thresholds, "0.1.0");
    const b = computeInputDigest(repo({ name: "beta" }), thresholds, "0.1.0");
    expect(a).toBe(b);
  });

  it("covers the root package name the score depends on", () => {
    const a = computeInputDigest(
      repo({ rootPackageName: "one" }),
      thresholds,
      "0.1.0",
    );
    const b = computeInputDigest(
      repo({ rootPackageName: "two" }),
      thresholds,
      "0.1.0",
    );
    expect(a).not.toBe(b);
  });
});

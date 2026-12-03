import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { runFixtureSuite } from "./suite.js";

const fixturesDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "fixtures",
);

describe("fixture suite", () => {
  it("passes every fixture", async () => {
    const result = await runFixtureSuite(fixturesDir);
    expect(result.results.length).toBeGreaterThan(0);
    expect(result.passed).toBe(true);
  });

  it("holds recall and precision above the gate", async () => {
    const result = await runFixtureSuite(fixturesDir);
    for (const fixture of result.results) {
      expect(fixture.recall).toBeGreaterThanOrEqual(0.9);
      expect(fixture.precision).toBeGreaterThanOrEqual(0.85);
    }
  });

  it("produces the same score on every run", async () => {
    const result = await runFixtureSuite(fixturesDir, { repeats: 3 });
    for (const fixture of result.results) {
      expect(fixture.failures.join(" ")).not.toContain("spread");
    }
  });
});

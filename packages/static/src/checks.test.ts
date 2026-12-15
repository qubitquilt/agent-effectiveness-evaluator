import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ThresholdSet } from "@aee/core";
import { buildModel } from "@aee/discover";
import { afterEach, describe, expect, it } from "vitest";
import { runStaticAnalysis } from "./index.js";

const thresholds: ThresholdSet = {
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
  calibrationSet: "test",
  calibrationSize: 0,
};

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Build a one-document repository whose root package carries the given
 * name, so a clone of that name resolves as this repository's own.
 */
function repoWithGuide(guide: string, rootName = "fixture"): string {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "aee-clone-scope-"));
  tempDirs.push(parent);
  const root = path.join(parent, rootName);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({
      name: rootName,
      private: true,
      scripts: { build: "tsc -b", test: "vitest run", lint: "eslint ." },
    }),
  );
  fs.writeFileSync(path.join(root, "AGENTS.md"), guide);
  return root;
}

function commandCheck(root: string) {
  const analysis = runStaticAnalysis(buildModel(root), thresholds);
  const check = analysis.checks.find((c) => c.id === "command-claim-always");
  if (!check) throw new Error("command-claim-always was not evaluated");
  return { analysis, check };
}

describe("git clone scope", () => {
  it("reports a missing script after a clone of this repository", () => {
    const root = repoWithGuide(
      [
        "# Fixture",
        "",
        "```bash",
        "git clone https://github.com/your-username/fixture.git",
        "cd fixture",
        "```",
        "",
        "```bash",
        "npm run test:watch",
        "```",
        "",
        "## Assumptions",
        "",
        "- The fixture repository is the whole system under test.",
      ].join("\n"),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(false);
    expect(check.findings.map((f) => f.evidence)).toContain(
      "npm run test:watch",
    );
  });

  it("reports a missing script in the same block as a clone of this repository", () => {
    const root = repoWithGuide(
      [
        "# Fixture",
        "",
        "```bash",
        "git clone https://github.com/your-username/fixture.git",
        "cd fixture",
        "npm run test:coverage",
        "```",
      ].join("\n"),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(false);
    expect(check.findings.map((f) => f.evidence)).toContain(
      "npm run test:coverage",
    );
  });

  it("does not report a missing script in the block that clones another repository", () => {
    const root = repoWithGuide(
      [
        "# Fixture",
        "",
        "```bash",
        "git clone https://github.com/someone-else/other-project.git",
        "cd other-project",
        "pnpm run not-a-script-here",
        "```",
      ].join("\n"),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(true);
  });

  it("reports a missing script in a later block than a clone of another repository", () => {
    const root = repoWithGuide(
      [
        "# Fixture",
        "",
        "```bash",
        "git clone https://github.com/someone-else/other-project.git",
        "cd other-project",
        "```",
        "",
        "```bash",
        "pnpm run not-a-script-here",
        "```",
      ].join("\n"),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(false);
    expect(check.findings.map((f) => f.evidence)).toContain(
      "pnpm run not-a-script-here",
    );
  });

  it("does not let a clone mentioned in prose silence fenced commands", () => {
    const root = repoWithGuide(
      [
        "# Fixture",
        "",
        "Note: this currently requires git clone as no installer is available.",
        "",
        "```bash",
        "pnpm run not-a-script-here",
        "```",
      ].join("\n"),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(false);
  });

  it("treats an inline manifest path as informational, like an inline script", () => {
    const root = repoWithGuide(
      [
        "# Fixture",
        "",
        "Deploy with `kubectl apply -f k8s/api.yaml` when a cluster is available.",
      ].join("\n"),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(true);
  });

  it("reports a missing manifest path in a fenced block", () => {
    const root = repoWithGuide(
      ["# Fixture", "", "```bash", "kubectl apply -f k8s/api.yaml", "```"].join(
        "\n",
      ),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(false);
    expect(check.findings.map((f) => f.evidence)).toContain(
      "kubectl apply -f k8s/api.yaml",
    );
  });

  it("resolves a self clone by the root package name when the directory differs", () => {
    const root = repoWithGuide(
      [
        "# Fixture",
        "",
        "```bash",
        "git clone https://github.com/your-repo/scrypted-fixture.git",
        "cd scrypted-fixture",
        "npm run test:watch",
        "```",
      ].join("\n"),
      "fixture",
    );
    // The root package is named scrypted-fixture in this variant.
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({
        name: "scrypted-fixture",
        private: true,
        scripts: { build: "tsc -b", test: "vitest run", lint: "eslint ." },
      }),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(false);
    expect(check.findings.map((f) => f.evidence)).toContain(
      "npm run test:watch",
    );
  });

  it("suppresses a block whose clone target names no repository", () => {
    const root = repoWithGuide(
      [
        "# Fixture",
        "",
        "```bash",
        "git clone <repo-url>",
        "pnpm run not-a-script-here",
        "```",
      ].join("\n"),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(true);
  });

  it("suppresses a block that clones both this repository and another", () => {
    const root = repoWithGuide(
      [
        "# Fixture",
        "",
        "```bash",
        "git clone https://github.com/your-username/fixture.git",
        "git clone https://github.com/someone-else/other-project.git",
        "pnpm run not-a-script-here",
        "```",
      ].join("\n"),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(true);
  });

  it("resolves a self clone written in uppercase", () => {
    const root = repoWithGuide(
      [
        "# Fixture",
        "",
        "```bash",
        "git clone https://github.com/YOUR-USERNAME/FIXTURE.git",
        "npm run test:watch",
        "```",
      ].join("\n"),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(false);
  });

  it("resolves a self clone against a scoped root package name", () => {
    const root = repoWithGuide(
      [
        "# Fixture",
        "",
        "```bash",
        "git clone https://github.com/your-username/fixture.git",
        "npm run test:watch",
        "```",
      ].join("\n"),
    );
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({
        name: "@acme/fixture",
        private: true,
        scripts: { build: "tsc -b", test: "vitest run", lint: "eslint ." },
      }),
    );
    const { check } = commandCheck(root);
    expect(check.pass).toBe(false);
  });

  it("does not resolve a self clone by directory name without a root package", () => {
    // Identical trees under two directory names must answer identically:
    // with no root package name, neither clone resolves as this
    // repository's own, so both blocks are suppressed the same way.
    const parent = fs.mkdtempSync(path.join(os.tmpdir(), "aee-clone-dir-"));
    tempDirs.push(parent);
    const guide = [
      "# Fixture",
      "",
      "```bash",
      "git clone https://github.com/owner/alpha.git",
      "make missing-target",
      "```",
    ].join("\n");
    const passes = ["alpha", "beta"].map((name) => {
      const root = path.join(parent, name);
      fs.mkdirSync(root, { recursive: true });
      fs.writeFileSync(path.join(root, "Makefile"), "build:\n\ttrue\n");
      fs.writeFileSync(path.join(root, "AGENTS.md"), guide);
      return commandCheck(root).check.pass;
    });
    expect(passes).toEqual([true, true]);
  });
});

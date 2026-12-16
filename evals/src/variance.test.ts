import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  expandCorpusForRepository,
  loadCorpus,
  type ProbeSuite,
} from "@aee/probe";
import { buildVarianceStudy, CORPUS_FILE, STUDY_FILE } from "./variance.js";

/**
 * The study is a committed measurement, so the test re-derives it from the
 * committed reports and compares. A number that moved in the reports without
 * the study moving fails here, and the fix is `pnpm variance --write`, never a
 * hand edit.
 */
describe("the probe variance study", () => {
  it("is re-derived exactly from the committed reports", () => {
    const committed = JSON.parse(fs.readFileSync(STUDY_FILE, "utf8"));
    expect(buildVarianceStudy()).toEqual(committed);
  });

  it("spans at least three repositories with one template", () => {
    const corpus = loadCorpus(CORPUS_FILE);
    const widest = Math.max(
      ...corpus.templates.map(
        (template) => Object.keys(template.repositories).length,
      ),
    );
    expect(widest).toBeGreaterThanOrEqual(3);
  });

  it("publishes a spread for at least one probe of the corpus", () => {
    const study = buildVarianceStudy();
    const boop = study.coverage.find((entry) => entry.repo === "boop");
    expect(boop).toBeDefined();
    expect(boop!.measured).toContain("guidance:change-discipline");
    expect(study.summary.probeRows).toBeGreaterThan(0);
    expect(study.summary.maxT50Spread).not.toBeNull();
    // The summary and the coverage block describe the same set: a row from a
    // probe the corpus does not contain would make them disagree.
    for (const run of study.runs) {
      const templates = new Set(
        study.coverage.find((entry) => entry.repo === run.repo)!.templates,
      );
      for (const row of run.summary.perProbe) {
        expect(templates.has(row.probeId)).toBe(true);
      }
    }
  });

  it("keeps the boop corpus entries identical to the suite the pilot ran", () => {
    const corpus = loadCorpus(CORPUS_FILE);
    const expanded = expandCorpusForRepository(corpus, "boop");
    const committed = JSON.parse(
      fs.readFileSync(
        path.join(path.dirname(CORPUS_FILE), "boop.json"),
        "utf8",
      ),
    ) as ProbeSuite;
    const byId = new Map(committed.probes.map((probe) => [probe.id, probe]));
    // The new entry-guide template was not in the pilot, so it has no
    // committed counterpart. Every probe that has one must be the same
    // question with the same gold, or the published spread belongs to
    // another probe.
    for (const probe of expanded.probes) {
      const original = byId.get(probe.id);
      if (!original) continue;
      expect({
        prompt: probe.prompt,
        gold: probe.gold,
        forbiddenEntities: probe.forbiddenEntities,
        surface: probe.surface,
      }).toEqual({
        prompt: original.prompt,
        gold: original.gold,
        forbiddenEntities: original.forbiddenEntities,
        surface: original.surface,
      });
    }
  });

  it("does not report a spread for a repository that ran once", () => {
    const study = buildVarianceStudy();
    expect(study.unmeasured.some((run) => run.repo === "openchamber")).toBe(
      true,
    );
    expect(
      study.coverage.find((entry) => entry.repo === "openchamber")!.measured,
    ).toEqual([]);
  });
});

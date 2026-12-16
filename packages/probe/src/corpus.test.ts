import { describe, expect, it } from "vitest";
import {
  corpusRepositories,
  expandCorpusForRepository,
  promptSlots,
  validateCorpus,
} from "./corpus.js";
import type { ProbeCorpus } from "./types.js";

function corpus(overrides: Partial<ProbeCorpus> = {}): ProbeCorpus {
  return {
    schema: "aee-probe-corpus/v1",
    templates: [
      {
        id: "entry",
        kind: "navigation",
        surface: ".",
        prompt: "Which file is the entry guide for {{project}}?",
        maxTurns: 10,
        repositories: {
          alpha: {
            values: { project: "alpha" },
            gold: [{ all: ["AGENTS.md"] }],
            verifiedIn: ["AGENTS.md exists at the root of alpha"],
          },
          beta: {
            values: { project: "beta" },
            surface: "docs",
            maxTurns: 4,
            gold: [{ any: ["GUIDE.md", "docs/GUIDE.md"] }],
            forbiddenEntities: ["README-only"],
            verifiedIn: ["docs/GUIDE.md exists in beta"],
          },
        },
      },
    ],
    ...overrides,
  };
}

describe("expandCorpusForRepository", () => {
  it("asks the same template of each repository with that repository's gold", () => {
    const alpha = expandCorpusForRepository(corpus(), "alpha");
    const beta = expandCorpusForRepository(corpus(), "beta");
    expect(alpha.repo).toBe("alpha");
    expect(beta.repo).toBe("beta");
    expect(alpha.probes).toHaveLength(1);
    expect(alpha.probes[0]!.id).toBe("entry");
    expect(alpha.probes[0]!.prompt).toBe(
      "Which file is the entry guide for alpha?",
    );
    expect(alpha.probes[0]!.gold).toEqual([{ all: ["AGENTS.md"] }]);
    expect(alpha.probes[0]!.origin).toBe("seeded");
    expect(beta.probes[0]!.prompt).toBe(
      "Which file is the entry guide for beta?",
    );
    expect(beta.probes[0]!.surface).toBe("docs");
    expect(beta.probes[0]!.maxTurns).toBe(4);
    expect(beta.probes[0]!.forbiddenEntities).toEqual(["README-only"]);
  });

  it("names the repositories it covers when one has no template", () => {
    expect(() => expandCorpusForRepository(corpus(), "gamma")).toThrow(
      /covers alpha, beta/,
    );
  });

  it("lists the repositories once each, sorted", () => {
    expect(corpusRepositories(corpus())).toEqual(["alpha", "beta"]);
  });
});

describe("validateCorpus", () => {
  it("accepts a corpus where every entry is complete", () => {
    const complete = corpus();
    expect(validateCorpus(complete)).toEqual(complete);
  });

  it("rejects a repeated template id", () => {
    const base = corpus();
    const duplicated: ProbeCorpus = {
      ...base,
      templates: [base.templates[0]!, base.templates[0]!],
    };
    expect(() => validateCorpus(duplicated)).toThrow(/repeats the template id/);
  });

  it("rejects an entry with no gold", () => {
    const base = corpus();
    const broken = structuredClone(base);
    broken.templates[0]!.repositories.alpha!.gold = [];
    expect(() => validateCorpus(broken)).toThrow(/no gold for alpha/);
  });

  it("rejects an entry that does not say where the gold was verified", () => {
    const base = corpus();
    const broken = structuredClone(base);
    broken.templates[0]!.repositories.alpha!.verifiedIn = [];
    expect(() => validateCorpus(broken)).toThrow(/where its gold for alpha/);
  });

  it("rejects a prompt slot the repository does not fill", () => {
    const base = corpus();
    const broken = structuredClone(base);
    delete broken.templates[0]!.repositories.alpha!.values;
    expect(() => validateCorpus(broken)).toThrow(/\{\{project\}\}.*alpha/);
  });

  it("rejects an unknown probe kind", () => {
    const base = corpus();
    const broken = structuredClone(base);
    (broken.templates[0] as { kind: string }).kind = "vibes";
    expect(() => validateCorpus(broken)).toThrow(/unknown kind/);
  });
});

describe("promptSlots", () => {
  it("lists each slot once, in order", () => {
    expect(promptSlots("{{a}} then {{b}} then {{a}}")).toEqual(["a", "b"]);
  });
});

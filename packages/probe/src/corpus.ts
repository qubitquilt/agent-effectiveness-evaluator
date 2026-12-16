import fs from "node:fs";
import type { Probe, ProbeCorpus, ProbeKind, ProbeSuite } from "./types.js";

/**
 * Fill the `{{name}}` slots of a template prompt.
 *
 * A value is required for every slot, per repository. A missing one would
 * leave the literal placeholder in the question, and the agent would be
 * asked about `{{secret}}` rather than about the repository.
 */
function fillPrompt(
  prompt: string,
  values: Record<string, string> | undefined,
): string {
  return prompt.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
    const value = values?.[name];
    if (value === undefined) {
      throw new Error(`the prompt slot {{${name}}} has no value`);
    }
    return value;
  });
}

/** The placeholder names a prompt uses, in order, without duplicates. */
export function promptSlots(prompt: string): string[] {
  const names = [...prompt.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]);
  return [...new Set(names.filter((name): name is string => !!name))];
}

/**
 * Validate a corpus and return it.
 *
 * The checks are the ones a hand-written corpus gets wrong: a duplicate
 * template id would silently shadow an earlier probe when a suite is
 * expanded, and a gold requirement with no entity would be satisfied by any
 * answer at all. `verifiedIn` is required for the reason the whole probe tier
 * exists: a gold taken from a document grades the document against itself,
 * so every entry says where in the code the answer was checked.
 */
export function validateCorpus(corpus: ProbeCorpus): ProbeCorpus {
  if (corpus.schema !== "aee-probe-corpus/v1") {
    throw new Error(`the corpus does not use the schema aee-probe-corpus/v1`);
  }
  if (!Array.isArray(corpus.templates) || corpus.templates.length === 0) {
    throw new Error("the corpus holds no templates");
  }

  const ids = new Set<string>();
  for (const template of corpus.templates) {
    if (!template.id) {
      throw new Error("the corpus holds a template with no id");
    }
    if (ids.has(template.id)) {
      throw new Error(`the corpus repeats the template id ${template.id}`);
    }
    ids.add(template.id);
    if (!PROBE_KINDS.includes(template.kind)) {
      throw new Error(
        `the template ${template.id} has the unknown kind ${String(template.kind)}`,
      );
    }
    if (!template.prompt) {
      throw new Error(`the template ${template.id} has no prompt`);
    }

    const repositories = Object.entries(template.repositories ?? {});
    if (repositories.length === 0) {
      throw new Error(`the template ${template.id} names no repository`);
    }

    const slots = promptSlots(template.prompt);
    for (const [repo, entry] of repositories) {
      if (!entry.gold || entry.gold.length === 0) {
        throw new Error(`the template ${template.id} has no gold for ${repo}`);
      }
      for (const requirement of entry.gold) {
        const entities = [
          ...(requirement.all ?? []),
          ...(requirement.any ?? []),
        ];
        if (entities.length === 0) {
          throw new Error(
            `the template ${template.id} has an empty gold requirement for ${repo}`,
          );
        }
      }
      if (!entry.verifiedIn || entry.verifiedIn.length === 0) {
        throw new Error(
          `the template ${template.id} does not say where its gold for ${repo} was verified`,
        );
      }
      for (const slot of slots) {
        if (entry.values?.[slot] === undefined) {
          throw new Error(
            `the template ${template.id} uses {{${slot}}} but ${repo} gives no value`,
          );
        }
      }
    }
  }
  return corpus;
}

/** Load a corpus a person wrote. */
export function loadCorpus(file: string): ProbeCorpus {
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as ProbeCorpus;
  return validateCorpus(parsed);
}

/** Every repository the corpus has an entry for, sorted. */
export function corpusRepositories(corpus: ProbeCorpus): string[] {
  const names = new Set<string>();
  for (const template of corpus.templates) {
    for (const repo of Object.keys(template.repositories)) names.add(repo);
  }
  return [...names].sort();
}

/**
 * Expand the templates one repository answers into a suite.
 *
 * The same template is asked of every repository it names, with that
 * repository's gold. That is what makes the corpus a measurement of the
 * template rather than a pile of unrelated suites: a question that cannot be
 * answered the same way in another repository is not a template.
 */
export function expandCorpusForRepository(
  corpus: ProbeCorpus,
  repo: string,
): ProbeSuite {
  const probes: Probe[] = [];
  for (const template of corpus.templates) {
    const entry = template.repositories[repo];
    if (!entry) continue;
    probes.push({
      id: template.id,
      kind: template.kind,
      surface: entry.surface ?? template.surface ?? ".",
      prompt: fillPrompt(template.prompt, entry.values),
      gold: entry.gold,
      forbiddenEntities: entry.forbiddenEntities ?? [],
      requiredReads: entry.requiredReads ?? [],
      maxTurns: entry.maxTurns ?? template.maxTurns ?? 12,
      origin: "seeded",
    });
  }
  if (probes.length === 0) {
    const known = corpusRepositories(corpus);
    throw new Error(
      `the corpus has no template for ${repo}; it covers ${known.join(", ") || "no repository"}`,
    );
  }
  return { schema: "aee-probes/v1", repo, probes };
}

/**
 * The kinds a template may declare, checked by the loader.
 *
 * The record is keyed by the union, so adding a `ProbeKind` fails to compile
 * until it is listed here, instead of being rejected at run time.
 */
const PROBE_KIND_NAMES = {
  navigation: true,
  "entry-point": true,
  command: true,
  convention: true,
  "cross-surface": true,
} satisfies Record<ProbeKind, true>;

export const PROBE_KINDS: readonly ProbeKind[] = Object.keys(
  PROBE_KIND_NAMES,
) as ProbeKind[];

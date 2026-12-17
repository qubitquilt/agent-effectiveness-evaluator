import fs from "node:fs";
import path from "node:path";
import { baselineConfigRequirement } from "@aee/decisions";
import { buildModel } from "@aee/discover";
import { extractClaims } from "@aee/static";

/**
 * Measure the documented-optional grammar on its labelled set.
 *
 * The cases live in `evals/decisions/claim-optional.json`, keyed
 * `repository:variable`, and the repositories are local checkouts, the same
 * ones the claim truth set uses. The paths are read from the same `AEE_*`
 * roots as `evals/decisions/measure-claims.sh`:
 *
 *   pnpm claim-optional
 *
 * The grammar's precision is the share of extracted claims the labels read as
 * real optional claims. The config-requirement baseline is measured beside it
 * on the cases that were hand-labelled, which is the evidence for which
 * answerer the `env-optional-accurate` check gates on.
 */
interface LabelCase {
  id: string;
  repo: string;
  entity: string;
  document: string;
  line: number;
  text: string;
  claim: number;
  codeOptional: number | null;
  note?: string;
}

const home = process.env.HOME ?? "";
const root = (kind: "qubitquilt" | "personal" | "public"): string => {
  const override =
    kind === "qubitquilt"
      ? process.env.AEE_QUBITQUILT
      : kind === "personal"
        ? process.env.AEE_PERSONAL
        : process.env.AEE_PUBLIC;
  const directory =
    kind === "personal" ? "michaelruelas" : kind === "public" ? "public" : kind;
  return override ?? path.join(home, "code", directory);
};

/** The checkout of each repository the labelled set names. */
const REPOS: Record<string, string> = {
  boop: path.join(root("qubitquilt"), "boop"),
  openchamber: path.join(root("personal"), "openchamber"),
  gitnom: path.join(root("personal"), "git-nom"),
  lobe: path.join(root("public"), "lobehub/lobe-chat"),
  bindu: path.join(root("public"), "GetBindu/Bindu"),
  linkding: path.join(root("public"), "sissbruecker/linkding"),
  ekko: path.join(root("public"), "EKKOLearnAI/ekko-studio"),
  supoclip: path.join(root("public"), "FujiwaraChoki/supoclip"),
  sparky: path.join(root("public"), "CodeWithCJ/SparkyFitness"),
  jcodemunch: path.join(root("public"), "jgravelle/jcodemunch-mcp"),
  dsa: path.join(root("public"), "ZhuLinsen/daily_stock_analysis"),
};

const labelsFile =
  process.argv[2] ?? path.resolve("evals/decisions/claim-optional.json");
const labels = JSON.parse(fs.readFileSync(labelsFile, "utf8")) as {
  note?: string;
  cases: LabelCase[];
};
const byKey = new Map(labels.cases.map((entry) => [entry.id, entry]));

let extracted = 0;
let labelled = 0;
let genuine = 0;
const missing: string[] = [];
const unlabelled: string[] = [];
const baselineCases: {
  id: string;
  probability: number;
  codeOptional: number;
}[] = [];
const rejected: string[] = [];

for (const [name, directory] of Object.entries(REPOS)) {
  if (!fs.existsSync(directory)) continue;
  const repo = buildModel(path.resolve(directory));
  const seen = new Set<string>();
  for (const claim of extractClaims(repo)) {
    if (claim.kind !== "env-optional") continue;
    if (seen.has(claim.variable)) continue;
    seen.add(claim.variable);
    const id = `${name}:${claim.variable}`;
    const label = byKey.get(id);
    extracted++;
    if (!label) {
      unlabelled.push(id);
      continue;
    }
    labelled++;
    if (label.claim === 1) genuine++;
    else rejected.push(id);

    const sites = repo.configVars
      .filter(
        (variable) => variable.name === claim.variable && !variable.testOnly,
      )
      .flatMap((variable) => variable.sites);
    const verdict = baselineConfigRequirement([
      { name: claim.variable, sites, state: "" },
    ])[0];
    if (verdict && verdict.probability !== 0.5) {
      if (label.codeOptional === null) {
        missing.push(`${id} (baseline ${verdict.probability})`);
      } else {
        baselineCases.push({
          id,
          probability: verdict.probability,
          codeOptional: label.codeOptional,
        });
      }
    }
  }
}

const precision = labelled === 0 ? 0 : genuine / labelled;
const baselineRight = baselineCases.filter(
  (entry) => (entry.probability >= 0.5 ? 0 : 1) === entry.codeOptional,
).length;

const lines: string[] = [];
lines.push(
  `${extracted} extracted documented-optional claims over ${Object.keys(REPOS).length} repositories.`,
);
lines.push(
  `${labelled} labelled, ${genuine} read as real optional claims: precision ${precision.toFixed(2)}.`,
);
if (rejected.length > 0) {
  lines.push(`Not real claims: ${rejected.join(", ")}.`);
}
if (unlabelled.length > 0) {
  lines.push(
    `${unlabelled.length} extracted claims have no label: ${unlabelled.join(", ")}.`,
  );
}
if (baselineCases.length > 0) {
  lines.push(
    `The config-requirement baseline was decisive on ${baselineCases.length} hand-labelled cases and agreed on ${baselineRight}:`,
  );
  for (const entry of baselineCases) {
    lines.push(
      `  ${entry.id}: the baseline said ${entry.probability >= 0.5 ? "required" : "optional"} ${entry.probability}, the reading says ${entry.codeOptional === 1 ? "optional" : "required"}`,
    );
  }
}
if (missing.length > 0) {
  lines.push(
    `${missing.length} baseline-decisive cases were dropped rather than labelled: ${missing.join(", ")}.`,
  );
}

process.stdout.write(`${lines.join("\n")}\n`);

import path from "node:path";
import fs from "node:fs";
import type { RepoModel } from "@aee/discover";
import type { Probe, ProbeKind, ProbeSuite } from "./types.js";

/** How many entry point probes a derived suite holds. */
export const ENTRY_POINT_PROBE_LIMIT = 3;

/** The file names that make a package an entry point, by language. */
const ENTRY_NAMES = [
  "index.ts",
  "index.tsx",
  "index.js",
  "index.mjs",
  "main.ts",
  "main.js",
  "main.go",
  "main.rs",
  "lib.rs",
  "mod.rs",
  "main.py",
  "__init__.py",
  "Main.java",
  "index.php",
];

/**
 * The commands a repository can use to run a named task.
 *
 * The alternatives matter. The tool asks what runs the tests, and the answer
 * may be any of these depending on the package manager the repository uses.
 */
const COMMAND_ALTERNATIVES: Record<string, string[]> = {
  test: [
    "pnpm test",
    "pnpm run test",
    "npm test",
    "npm run test",
    "yarn test",
    "bun test",
    "bun run test",
    "make test",
    "just test",
  ],
  build: [
    "pnpm build",
    "pnpm run build",
    "npm run build",
    "yarn build",
    "bun run build",
    "make build",
    "just build",
  ],
  lint: [
    "pnpm lint",
    "pnpm run lint",
    "npm run lint",
    "yarn lint",
    "bun run lint",
    "make lint",
    "just lint",
    "pnpm format",
    "npm run format",
    "make format",
  ],
};

/**
 * The entry point of a surface, when the repository has an obvious one.
 *
 * The search goes a few levels down, because a Go service keeps its main
 * under `cmd/<name>/` and a TypeScript service keeps its entry under `src/`.
 * The shallowest match wins.
 */
function entryPointOf(
  repo: RepoModel,
  surface: { absolute: string },
): string | null {
  const candidates: { depth: number; file: string; name: string }[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > 3) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!ENTRY_NAMES.includes(entry.name)) continue;
      candidates.push({
        depth,
        file: path.join(dir, entry.name),
        name: entry.name,
      });
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (BUILD_DIRECTORIES.has(entry.name) || entry.name.startsWith("."))
        continue;
      walk(path.join(dir, entry.name), depth + 1);
    }
  };
  walk(surface.absolute, 0);
  if (candidates.length === 0) return null;
  // Shallowest wins. A source file beats a compiled one at the same depth,
  // and the order is total so the same repository always yields the same
  // answer.
  candidates.sort(
    (a, b) =>
      a.depth - b.depth ||
      sourceRank(a.name) - sourceRank(b.name) ||
      a.file.localeCompare(b.file),
  );
  const best = candidates[0];
  if (!best) return null;
  return path.relative(repo.root, best.file).split(path.sep).join("/");
}

/** Directories that hold build output rather than source. */
const BUILD_DIRECTORIES = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "target",
  ".next",
  "coverage",
  "vendor",
  "bin",
]);

/**
 * Prefer a source entry point over a compiled one.
 *
 * A repository that has been built holds both `src/index.ts` and
 * `dist/index.js`. The source is the answer, and the compiled file is an
 * artefact of the last build.
 */
function sourceRank(name: string): number {
  const compiled = /\.(js|mjs|cjs|map)$/.test(name);
  return compiled ? 1 : 0;
}

/**
 * Build the probes a repository can answer without a person writing them.
 *
 * Every gold answer comes from the code or the configuration, never from the
 * documentation. A probe whose answer lives in the docs would grade the
 * documentation against itself.
 */
export function deriveProbes(repo: RepoModel): Probe[] {
  const probes: Probe[] = [];

  const tasks: { name: string; question: string; kind: ProbeKind }[] = [
    {
      name: "test",
      question: "How do you run the test suite",
      kind: "command",
    },
    {
      name: "build",
      question: "How do you build this project",
      kind: "command",
    },
    {
      name: "lint",
      question: "What command runs the linter or the formatter",
      kind: "convention",
    },
  ];

  for (const task of tasks) {
    // The question is how to run the task in this repository, so the answer is
    // the root package's script. A repository that runs its tasks through its
    // own command line tool does not answer to `yarn test`, and a probe that
    // assumed a generic convention would be grading the convention rather
    // than the repository.
    if (!repo.rootScripts.has(task.name)) continue;
    const alternatives = COMMAND_ALTERNATIVES[task.name] ?? [];
    probes.push({
      id: `command-${task.name}`,
      kind: task.kind,
      surface: ".",
      prompt: `In this repository, ${task.question}? Answer with the exact command only.`,
      gold: [{ any: alternatives }],
      forbiddenEntities: [],
      requiredReads: [],
      maxTurns: 8,
      origin: "derived",
    });
  }

  // A repository with a hundred surfaces would produce a hundred entry point
  // probes, and a suite that long stops being a measurement. The largest
  // surfaces are the ones an agent meets first, so those are the ones asked
  // about.
  // The file counts come from the model, which already walked the tree. A
  // second walk per surface turns a large repository into a long wait.
  const counts = new Map<string, number>();
  for (const file of repo.files) {
    // The model holds absolute paths, and a surface is named relative to the
    // root. Comparing the two directly never matches, and every surface then
    // counts zero files, so the ranking below is the order the model happened
    // to list them in.
    const relative = path.relative(repo.root, file).split(path.sep).join("/");
    for (const surface of repo.surfaces) {
      if (!relative.startsWith(`${surface.relative}/`)) continue;
      counts.set(surface.relative, (counts.get(surface.relative) ?? 0) + 1);
    }
  }
  const ranked = repo.surfaces
    .map((surface) => ({ surface, files: counts.get(surface.relative) ?? 0 }))
    .sort((a, b) => b.files - a.files)
    .slice(0, ENTRY_POINT_PROBE_LIMIT);

  for (const { surface } of ranked) {
    const entry = entryPointOf(repo, surface);
    if (!entry) continue;
    probes.push({
      id: `entry-point:${surface.relative}`,
      kind: "entry-point",
      surface: surface.relative,
      prompt: `In this repository, which file is the entry point of the ${surface.relative} package? Answer with the repository relative path only.`,
      gold: [{ all: [entry] }],
      forbiddenEntities: [],
      requiredReads: [entry],
      maxTurns: 8,
      origin: "derived",
    });
  }

  return probes;
}

/** Load a suite a person wrote. */
export function loadSuite(file: string): ProbeSuite {
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as ProbeSuite;
  if (parsed.schema !== "aee-probes/v1") {
    throw new Error(`${file} does not use the schema aee-probes/v1`);
  }
  return parsed;
}

/** Write a suite so a run can be repeated exactly. */
export function saveSuite(suite: ProbeSuite, file: string): void {
  fs.writeFileSync(file, `${JSON.stringify(suite, null, 2)}\n`);
}

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export type ArmName = "full" | "no-entry" | "no-docs";

export interface Arm {
  name: ArmName;
  /** What the arm removes, and why. */
  description: string;
  /** The root document an agent loads without being told where to look. */
  removesEntry: boolean;
  /** Every documentation file. */
  removesAllDocs: boolean;
}

/**
 * The arms of the experiment.
 *
 * A single run of a probe suite cannot tell whether an agent answered well
 * because the documentation was good or because the model was capable. The
 * agent can read `package.json` and know that `pnpm test` runs the tests, with
 * no documentation in sight. A score from one arm measures the model.
 *
 * The arms differ only in what documentation is present:
 *
 * - `full`     the repository as it is committed
 * - `no-entry` the repository without the root document an agent loads first
 * - `no-docs`  the repository without any documentation at all
 *
 * `full` minus `no-entry` is what the entry document bought. `no-entry` minus
 * `no-docs` is what the rest of the documentation bought.
 */
export const ARMS: Arm[] = [
  {
    name: "full",
    description: "The repository as it is committed.",
    removesEntry: false,
    removesAllDocs: false,
  },
  {
    name: "no-entry",
    description:
      "The repository without the root document an agent loads before it reads anything else.",
    removesEntry: true,
    removesAllDocs: false,
  },
  {
    name: "no-docs",
    description: "The repository without a single documentation file.",
    removesEntry: true,
    removesAllDocs: true,
  },
];

/**
 * The documents an agent loads before it reads anything else.
 *
 * The root README belongs here: the band model treats it as always loaded,
 * so an arm that keeps it has not removed the always-loaded guidance.
 */
const ENTRY_FILES = [
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".cursorrules",
  "README.md",
];

/**
 * Materialise an arm into a working directory.
 *
 * The committed tree is used rather than the working tree, so every arm of
 * every repository is the same bytes, and a rerun reproduces the measurement.
 */
export function prepareArm(
  repoRoot: string,
  arm: Arm,
  workDir: string,
): string {
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });

  const exported = exportCommittedTree(repoRoot, workDir);
  if (!exported) copyWorkingTree(repoRoot, workDir);

  if (arm.removesAllDocs) {
    for (const file of findFiles(workDir, (name) => /\.mdx?$/.test(name))) {
      fs.rmSync(file, { force: true });
    }
  } else if (arm.removesEntry) {
    for (const name of ENTRY_FILES) {
      fs.rmSync(path.join(workDir, name), { force: true });
    }
  }

  return workDir;
}

/** Export the committed tree with git, so the measurement is reproducible. */
function exportCommittedTree(repoRoot: string, workDir: string): boolean {
  const archive = path.join(workDir, ".aee-arm.tar");
  try {
    execFileSync(
      "git",
      ["-C", repoRoot, "archive", "--format=tar", "-o", archive, "HEAD"],
      {
        stdio: ["ignore", "ignore", "ignore"],
      },
    );
    execFileSync("tar", ["-x", "-f", archive, "-C", workDir], {
      stdio: "ignore",
    });
    fs.rmSync(archive, { force: true });
    return true;
  } catch {
    fs.rmSync(archive, { force: true });
    return false;
  }
}

/** Copy the working tree, for a repository that is not under git. */
function copyWorkingTree(repoRoot: string, workDir: string): void {
  const skip = new Set([
    ".git",
    "node_modules",
    "dist",
    "build",
    ".next",
    "target",
  ]);
  const stack: string[] = [repoRoot];
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && skip.has(entry.name)) continue;
      const from = path.join(dir, entry.name);
      const to = path.join(workDir, path.relative(repoRoot, from));
      if (entry.isDirectory()) {
        fs.mkdirSync(to, { recursive: true });
        stack.push(from);
      } else if (entry.isFile()) {
        fs.copyFileSync(from, to);
      }
    }
  }
}

/** Every file under a root, filtered by name. */
export function findFiles(
  root: string,
  filter: (name: string) => boolean,
): string[] {
  const found: string[] = [];
  const stack = [root];
  const skip = new Set([".git", "node_modules"]);
  while (stack.length > 0) {
    const dir = stack.pop() as string;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (skip.has(entry.name)) continue;
        stack.push(path.join(dir, entry.name));
      } else if (entry.isFile() && filter(entry.name)) {
        found.push(path.join(dir, entry.name));
      }
    }
  }
  return found.sort();
}

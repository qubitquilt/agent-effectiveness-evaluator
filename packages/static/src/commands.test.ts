import { describe, expect, it } from "vitest";
import {
  classifyCommand,
  cloneRepositoryName,
  commandsIn,
  extractCommandLines,
  extractCommandLinesWithSource,
  gitCloneTargets,
  splitShellCommands,
} from "./index.js";

describe("classifyCommand", () => {
  it("classifies a make target", () => {
    expect(classifyCommand("make test-backend")?.kind).toBe("make");
    expect(classifyCommand("make test-backend")?.target).toBe("test-backend");
  });

  it("classifies a package manager script", () => {
    expect(classifyCommand("pnpm run build")?.kind).toBe("script");
    expect(classifyCommand("pnpm run build")?.target).toBe("build");
    expect(classifyCommand("npm run verify")?.target).toBe("verify");
  });

  it("treats a package manager builtin as a builtin", () => {
    expect(classifyCommand("npm ci")?.kind).toBe("builtin");
    expect(classifyCommand("pnpm install")?.kind).toBe("builtin");
    expect(classifyCommand("npm prune --production")?.kind).toBe("builtin");
  });

  it("treats a script name that looks like a builtin as a script", () => {
    // pnpm build runs the project script named build, so a missing build
    // script is a defect, not a no-op.
    expect(classifyCommand("pnpm build")?.kind).toBe("script");
    expect(classifyCommand("npm test")?.kind).toBe("script");
    expect(classifyCommand("pnpm lint")?.kind).toBe("script");
  });

  it("treats a binary runner as a binary", () => {
    expect(classifyCommand("bun x tsc")?.kind).toBe("binary");
    expect(classifyCommand("npx tsx script.ts")?.kind).toBe("binary");
    expect(classifyCommand("pnpm dlx vitest")?.kind).toBe("binary");
  });

  it("treats a file argument as a file, not a script", () => {
    expect(classifyCommand("bun scripts/gen-skill-index.ts")?.kind).toBe(
      "file",
    );
  });

  it("classifies a turbo task and a just recipe", () => {
    expect(classifyCommand("turbo run build")?.kind).toBe("turbo");
    expect(classifyCommand("just test")?.kind).toBe("just");
  });

  it("reads a manifest path from kubectl and skips a URL", () => {
    expect(classifyCommand("kubectl apply -f deploy/app.yaml")?.path).toBe(
      "deploy/app.yaml",
    );
    expect(
      classifyCommand("kubectl apply -f https://example.com/app.yaml"),
    ).toBeNull();
  });

  it("ignores a placeholder command", () => {
    expect(classifyCommand("turbo run <task>")).toBeNull();
  });

  it("splits a compound line into separate commands", () => {
    const lines = extractCommandLines(
      "```bash\ncd repo && pnpm run build\n```\n",
    );
    expect(lines).toEqual(["cd repo", "pnpm run build"]);
    expect(classifyCommand(lines[1] as string)?.target).toBe("build");
  });
});

describe("splitShellCommands", () => {
  it("splits a compound line on the separators", () => {
    expect(splitShellCommands("cd repo && pnpm run build")).toEqual([
      "cd repo",
      "pnpm run build",
    ]);
    expect(splitShellCommands("pnpm run build; pnpm run test")).toEqual([
      "pnpm run build",
      "pnpm run test",
    ]);
    expect(splitShellCommands("pnpm run build | tee log.txt")).toEqual([
      "pnpm run build",
      "tee log.txt",
    ]);
  });

  it("keeps a subshell whole", () => {
    // The `&&` belongs to the subshell, not to the line.
    expect(splitShellCommands("(source .env.local && make local-run)")).toEqual(
      ["(source .env.local && make local-run)"],
    );
  });
});

describe("commandsIn", () => {
  it("opens a subshell into the commands it holds", () => {
    expect(commandsIn("(source .env.local && make local-run)")).toEqual([
      "source .env.local",
      "make local-run",
    ]);
  });

  it("reads the target of a grouped command", () => {
    // The parenthesis belongs to neither command, so the target is
    // `local-run` and not `local-run)`.
    const claim = classifyCommand("(source .env.local && make local-run)");
    expect(claim?.kind).toBe("make");
    expect(claim?.target).toBe("local-run");
  });

  it("reads the script of a grouped command", () => {
    const claim = classifyCommand("(npm ci && npm run build)");
    expect(claim?.kind).toBe("script");
    expect(claim?.target).toBe("build");
  });
});

describe("extractCommandLines", () => {
  it("reads shell code blocks", () => {
    const text = "```bash\npnpm run build\npnpm run test\n```\n";
    expect(extractCommandLines(text)).toEqual([
      "pnpm run build",
      "pnpm run test",
    ]);
  });

  it("skips code blocks in other languages", () => {
    const text = '```json\n{ "command": "pnpm run build" }\n```\n';
    expect(extractCommandLines(text)).toEqual([]);
  });

  it("skips comments and prompt markers", () => {
    const text = "```bash\n# a comment\n$ pnpm run build\n```\n";
    expect(extractCommandLines(text)).toEqual([]);
  });

  it("reads inline backtick commands", () => {
    expect(extractCommandLines("Run `pnpm run build` first.")).toEqual([
      "pnpm run build",
    ]);
  });
});

describe("gitCloneTargets", () => {
  it("reads the target of a clone command", () => {
    expect(
      gitCloneTargets("git clone https://github.com/owner/repo.git"),
    ).toEqual(["https://github.com/owner/repo.git"]);
    expect(gitCloneTargets("git clone git@github.com:owner/repo.git")).toEqual([
      "git@github.com:owner/repo.git",
    ]);
  });

  it("skips clone flags and the values they take", () => {
    expect(
      gitCloneTargets(
        "git clone --depth 1 --branch main https://github.com/owner/repo.git",
      ),
    ).toEqual(["https://github.com/owner/repo.git"]);
    expect(
      gitCloneTargets("git clone --depth=1 https://github.com/owner/repo.git"),
    ).toEqual(["https://github.com/owner/repo.git"]);
  });

  it("finds a clone behind global git options, env assignments and sudo", () => {
    expect(
      gitCloneTargets("git -C parent clone https://github.com/owner/repo.git"),
    ).toEqual(["https://github.com/owner/repo.git"]);
    expect(
      gitCloneTargets(
        "GIT_SSH_COMMAND=ssh git clone https://github.com/owner/repo.git",
      ),
    ).toEqual(["https://github.com/owner/repo.git"]);
    expect(
      gitCloneTargets("sudo git clone https://github.com/owner/repo.git"),
    ).toEqual(["https://github.com/owner/repo.git"]);
  });

  it("joins a backslash-continued clone line", () => {
    expect(
      gitCloneTargets("git clone \\\n  https://github.com/owner/repo.git"),
    ).toEqual(["https://github.com/owner/repo.git"]);
  });

  it("skips the value of --recurse-submodules-path", () => {
    expect(
      gitCloneTargets(
        "git clone --recurse-submodules-path vendor https://github.com/owner/repo.git",
      ),
    ).toEqual(["https://github.com/owner/repo.git"]);
  });

  it("finds a clone grouped with other commands", () => {
    expect(
      gitCloneTargets(
        "cd parent && git clone https://github.com/owner/repo.git",
      ),
    ).toEqual(["https://github.com/owner/repo.git"]);
  });

  it("reads no target from a bare or commented clone", () => {
    expect(gitCloneTargets("git clone")).toEqual([]);
    expect(
      gitCloneTargets("# git clone https://github.com/owner/repo.git"),
    ).toEqual([]);
    expect(
      gitCloneTargets("echo git clone https://github.com/owner/repo.git"),
    ).toEqual([]);
  });
});

describe("cloneRepositoryName", () => {
  it("names the repository in a clone target", () => {
    expect(
      cloneRepositoryName("https://github.com/qubitquilt/chore-tracker.git"),
    ).toBe("chore-tracker");
    expect(
      cloneRepositoryName("https://github.com/qubitquilt/chore-tracker"),
    ).toBe("chore-tracker");
    expect(
      cloneRepositoryName("git@github.com:qubitquilt/chore-tracker.git"),
    ).toBe("chore-tracker");
    expect(cloneRepositoryName("../chore-tracker")).toBe("chore-tracker");
    expect(cloneRepositoryName("chore-tracker.git")).toBe("chore-tracker");
  });

  it("names no repository for a placeholder or variable target", () => {
    expect(cloneRepositoryName("<repo-url>")).toBeNull();
    expect(cloneRepositoryName("$REPO")).toBeNull();
    expect(cloneRepositoryName("")).toBeNull();
  });
});

describe("extractCommandLinesWithSource clone scope", () => {
  it("annotates each fenced block with the targets it clones", () => {
    const text = [
      "```bash",
      "git clone https://github.com/your-username/fixture.git",
      "cd fixture",
      "```",
      "",
      "```bash",
      "npm run test:watch",
      "```",
    ].join("\n");
    const entries = extractCommandLinesWithSource(text);
    const cloneEntry = entries.find((e) => e.text.startsWith("git clone"));
    const later = entries.find((e) => e.text === "npm run test:watch");
    expect(cloneEntry?.cloneTargets).toEqual([
      "https://github.com/your-username/fixture.git",
    ]);
    expect(later?.cloneTargets).toEqual([]);
    expect(later?.blockId).not.toBe(cloneEntry?.blockId);
  });

  it("gives inline commands no clone scope", () => {
    const entries = extractCommandLinesWithSource(
      "Run `git clone https://github.com/owner/repo.git` first, then `pnpm run build`.",
    );
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry.blockId).toBeNull();
      expect(entry.cloneTargets).toEqual([]);
    }
  });
});

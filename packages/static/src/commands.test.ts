import { describe, expect, it } from "vitest";
import {
  classifyCommand,
  commandsIn,
  extractCommandLines,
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

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildModel, classifyRepository } from "./index.js";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tempRepo(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aee-model-"));
  tempDirs.push(root);
  for (const [relative, text] of Object.entries(files)) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  return root;
}

function pkg(name: string): string {
  return JSON.stringify({ name, private: true, scripts: { build: "true" } });
}

describe("rootPackageName", () => {
  it("comes from the root package.json", () => {
    const root = tempRepo({
      "package.json": pkg("root-pkg"),
      "packages/sub/package.json": pkg("sub-pkg"),
    });
    expect(buildModel(root).rootPackageName).toBe("root-pkg");
  });

  it("is null when only a sub-package declares a name", () => {
    const root = tempRepo({
      "packages/sub/package.json": pkg("sub-pkg"),
    });
    expect(buildModel(root).rootPackageName).toBeNull();
  });
});

describe("classifyRepository", () => {
  it("classifies a root package alone as a single TypeScript package", () => {
    const root = tempRepo({ "package.json": pkg("solo") });
    expect(classifyRepository(buildModel(root))).toBe(
      "typescript-single-package",
    );
  });

  it("classifies a workspace as a TypeScript monorepo", () => {
    const root = tempRepo({
      "package.json": pkg("root-pkg"),
      "pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n",
      "packages/a/package.json": pkg("a"),
    });
    expect(classifyRepository(buildModel(root))).toBe("typescript-monorepo");
  });

  it("classifies a Go module tree by its root manifest", () => {
    const root = tempRepo({
      "go.mod": "module example.com/x\n",
      "cmd/app/main.go": "package main\n",
    });
    expect(classifyRepository(buildModel(root))).toBe("go-single-package");
  });

  it("classifies shell scripts with no manifest as shell", () => {
    const root = tempRepo({ "install.sh": "#!/bin/sh\n" });
    expect(classifyRepository(buildModel(root))).toBe("shell");
  });

  it("classifies markdown with no code as docs-only", () => {
    const root = tempRepo({ "README.md": "# hi\n" });
    expect(classifyRepository(buildModel(root))).toBe("docs-only");
  });

  it("classifies surfaces only under docs/ as a docs site", () => {
    const root = tempRepo({
      "README.md": "# hi\n",
      "docs/package.json": pkg("docs-site"),
    });
    expect(classifyRepository(buildModel(root))).toBe("docs-site");
  });

  it("ignores a package under a hidden directory", () => {
    const root = tempRepo({
      "README.md": "# hi\n",
      ".opencode/package.json": pkg("tool-config"),
    });
    expect(classifyRepository(buildModel(root))).toBe("docs-only");
  });
});

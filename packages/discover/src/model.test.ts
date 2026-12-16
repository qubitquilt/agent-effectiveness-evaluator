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

  it("does not let one stray nested script flip a docs repo to shell", () => {
    const root = tempRepo({
      "README.md": "# hi\n",
      "notes/run.sh": "echo hi\n",
    });
    expect(classifyRepository(buildModel(root))).toBe("docs-only");
  });

  it("scores ecosystems instead of list order: a root stub loses to three packages", () => {
    const root = tempRepo({
      "go.mod": "module example.com/stub\n",
      "packages/a/package.json": pkg("a"),
      "packages/b/package.json": pkg("b"),
      "packages/c/package.json": pkg("c"),
    });
    expect(classifyRepository(buildModel(root))).toBe("typescript-monorepo");
  });

  it("breaks an ecosystem tie on files under the tied surfaces only", () => {
    const files: Record<string, string> = {
      "svc/go.mod": "module example.com/svc\n",
      "svc/main.go": "package main\n",
      "web/package.json": pkg("web"),
      "web/index.ts": "export {};\n",
    };
    for (let i = 0; i < 50; i++) files[`examples/f${i}.ts`] = "export {};\n";
    const root = tempRepo(files);
    expect(classifyRepository(buildModel(root))).toBe("go-single-package");
  });

  it("does not let a tooling root package.json outrank a Rust service", () => {
    const root = tempRepo({
      "package.json": pkg("tooling"),
      "crates/svc/Cargo.toml": '[package]\nname = "svc"\n',
      "crates/svc/src/main.rs": "fn main() {}\n",
    });
    expect(classifyRepository(buildModel(root))).toBe("rust-single-package");
  });

  it("classifies a Kotlin Gradle service as Java", () => {
    const root = tempRepo({
      "app/build.gradle.kts": 'plugins { kotlin("jvm") }\n',
      "app/src/Main.kt": "fun main() {}\n",
    });
    expect(classifyRepository(buildModel(root))).toBe("java-single-package");
  });

  it("classifies a requirements.txt repository as Python", () => {
    const root = tempRepo({
      "requirements.txt": "requests==2.32\n",
      "app.py": "print('hi')\n",
    });
    expect(classifyRepository(buildModel(root))).toBe("python-single-package");
  });

  it("reads an npm workspaces field as a monorepo signal", () => {
    const root = tempRepo({
      "package.json": JSON.stringify({
        name: "root-ws",
        private: true,
        workspaces: ["packages/*"],
      }),
      "packages/a/package.json": pkg("a"),
    });
    expect(classifyRepository(buildModel(root))).toBe("typescript-monorepo");
  });

  it("reads go.work as a monorepo signal", () => {
    const root = tempRepo({
      "go.work": "go 1.26\nuse ./svc\n",
      "svc/go.mod": "module example.com/svc\n",
      "svc/main.go": "package main\n",
    });
    expect(classifyRepository(buildModel(root))).toBe("go-monorepo");
  });

  it("classifies three or more surfaces as a monorepo without workspace files", () => {
    const root = tempRepo({
      "package.json": pkg("root-pkg"),
      "a/package.json": pkg("a"),
      "b/package.json": pkg("b"),
      "c/package.json": pkg("c"),
    });
    expect(classifyRepository(buildModel(root))).toBe("typescript-monorepo");
  });
});

describe("python environment reads", () => {
  it("reads os.getenv and os.environ.get calls with their defaults", () => {
    const root = tempRepo({
      "pyproject.toml": '[project]\nname = "demo"\n',
      "app/settings.py": [
        "import os",
        'PORT = os.getenv("SERVICE_PORT", "8080")',
        'RETRIES = int(os.environ.get("SERVICE_RETRIES", 3))',
        'DISABLED = os.getenv("SERVICE_DISABLED", False) in ("True", "1")',
        "PORT2 = os.getenv('SERVICE_PORT2', '8081')",
        "RETRIES2 = os.environ.get('SERVICE_RETRIES2', 4)",
        'ACCESS = (os.getenv("SERVICE_ACCESS") or "admins")',
        "DEFAULT_LIMIT = 9",
        'LIMIT = int(os.getenv("SERVICE_LIMIT", str(DEFAULT_LIMIT)))',
      ].join("\n"),
    });
    const model = buildModel(root);
    const byName = new Map(model.configVars.map((v) => [v.name, v]));
    expect(byName.get("SERVICE_PORT")?.fallbacks.map((f) => f.value)).toContain(
      "8080",
    );
    expect(
      byName.get("SERVICE_RETRIES")?.fallbacks.map((f) => f.value),
    ).toContain("3");
    expect(
      byName.get("SERVICE_DISABLED")?.fallbacks.map((f) => f.value),
    ).toContain("false");
    // Single-quoted forms resolve the same way double-quoted ones do.
    expect(
      byName.get("SERVICE_PORT2")?.fallbacks.map((f) => f.value),
    ).toContain("8081");
    expect(
      byName.get("SERVICE_RETRIES2")?.fallbacks.map((f) => f.value),
    ).toContain("4");
    expect(
      byName.get("SERVICE_ACCESS")?.fallbacks.map((f) => f.value),
    ).toContain("admins");
    expect(
      byName.get("SERVICE_LIMIT")?.fallbacks.map((f) => f.value),
    ).toContain("9");
  });
});

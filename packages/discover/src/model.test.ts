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

describe("generated script assignments", () => {
  it("finds variables assigned in a template written to a .sh path", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        "const script = `#!/bin/sh",
        "export GENERATED_RETRIES=3",
        "GENERATED_TIMEOUT=\\${GENERATED_TIMEOUT:-30}",
        "GENERATED_MODE=prod",
        'GENERATED_QUOTED="9" # nine',
        "export HOME=/root",
        "cat > data.txt <<EOF",
        "HEREDOC_RETRIES=9",
        "EOF",
        "`;",
        'fs.writeFileSync("runner.sh", script);',
      ].join("\n"),
    });
    const model = buildModel(root);
    const byName = new Map(model.configVars.map((v) => [v.name, v]));
    expect(byName.get("GENERATED_RETRIES")?.sites[0]?.file).toBe(
      "src/index.ts",
    );
    expect(byName.get("GENERATED_RETRIES")?.sites[0]?.line).toBe(3);
    expect(
      byName.get("GENERATED_RETRIES")?.fallbacks.map((f) => f.value),
    ).toContain("3");
    expect(
      byName.get("GENERATED_TIMEOUT")?.fallbacks.map((f) => f.value),
    ).toContain("30");
    // A bare word is a literal in the shell, not a name in the generator.
    expect(
      byName.get("GENERATED_MODE")?.fallbacks.map((f) => f.value),
    ).toContain("prod");
    // A trailing comment is not part of a quoted value.
    expect(
      byName.get("GENERATED_QUOTED")?.fallbacks.map((f) => f.value),
    ).toContain("9");
    // A variable that belongs to the machine is not application config.
    expect(byName.has("HOME")).toBe(false);
    // A heredoc body in the generated script is data it writes, not a read.
    expect(byName.has("HEREDOC_RETRIES")).toBe(false);
  });

  it("finds a template passed straight to a write through a path variable", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        'const out = "runner.sh";',
        "fs.writeFileSync(out, `#!/bin/sh",
        "export DIRECT_RETRIES=7",
        "`);",
      ].join("\n"),
    });
    const byName = new Map(buildModel(root).configVars.map((v) => [v.name, v]));
    expect(byName.get("DIRECT_RETRIES")?.sites[0]?.line).toBe(4);
    expect(
      byName.get("DIRECT_RETRIES")?.fallbacks.map((f) => f.value),
    ).toContain("7");
  });

  it("finds a template handed to a shell command", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import { execSync } from "node:child_process";',
        "const command = `",
        "export COMMAND_RETRIES=4",
        "`;",
        "execSync(command);",
      ].join("\n"),
    });
    const byName = new Map(buildModel(root).configVars.map((v) => [v.name, v]));
    expect(
      byName.get("COMMAND_RETRIES")?.fallbacks.map((f) => f.value),
    ).toContain("4");
  });

  it("finds assignments in a Python script template written to a .sh path", () => {
    const root = tempRepo({
      "pyproject.toml": '[project]\nname = "demo"\n',
      "app/gen.py": [
        'script = f"""#!/bin/sh',
        "export PYTHON_RETRIES=2",
        "PYTHON_MODE={mode}",
        '"""',
        'open("runner.sh", "w").write(script)',
      ].join("\n"),
    });
    const byName = new Map(buildModel(root).configVars.map((v) => [v.name, v]));
    expect(
      byName.get("PYTHON_RETRIES")?.fallbacks.map((f) => f.value),
    ).toContain("2");
    // An f-string interpolation sets no literal the claim tier can check.
    expect(byName.get("PYTHON_MODE")?.fallbacks[0]?.value).toBeNull();
  });

  it("does not find assignments in a prose template with no script context", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        "const message = `",
        "SERVICE_RETRIES=3",
        "`;",
        "console.log(message);",
      ].join("\n"),
    });
    expect(buildModel(root).configVars).toHaveLength(0);
  });

  it("does not find assignments in a template written to a non-shell path", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        "const note = `",
        "export EXAMPLE_RETRIES=9",
        "`;",
        'fs.writeFileSync("notes.md", note);',
        "const script = `#!/bin/sh",
        "export GENERATED_RETRIES=3",
        "`;",
        'fs.writeFileSync("runner.sh", script);',
      ].join("\n"),
    });
    const names = buildModel(root).configVars.map((v) => v.name);
    expect(names).toContain("GENERATED_RETRIES");
    expect(names).not.toContain("EXAMPLE_RETRIES");
  });

  it("does not find assignments in a shebang template written as documentation", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        "const example = `#!/bin/sh",
        "export EXAMPLE_RETRIES=9",
        "`;",
        'fs.writeFileSync("example.md", example);',
      ].join("\n"),
    });
    expect(buildModel(root).configVars).toHaveLength(0);
  });

  it("does not count a reassigned template or logged prose in a script-building file", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        "let s = `#!/bin/sh",
        "export FIRST_RETRIES=1",
        "`;",
        'fs.writeFileSync("runner.sh", s);',
        "s = `",
        "SECOND_RETRIES=2",
        "`;",
        "console.log(s);",
        "const description = `",
        "export EXAMPLE_RETRIES=9",
        "EXAMPLE_TIMEOUT=30",
        "`;",
        "console.log(description);",
      ].join("\n"),
    });
    expect(buildModel(root).configVars.map((v) => v.name)).toEqual([
      "FIRST_RETRIES",
    ]);
  });

  it("does not count a template written to a non-shell path held in a variable", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        'const mdPath = "notes.md";',
        "const note = `#!/bin/sh",
        "export EXAMPLE_RETRIES=9",
        "`;",
        "fs.writeFileSync(mdPath, note);",
        "const script = `#!/bin/sh",
        "export GENERATED_RETRIES=3",
        "`;",
        'fs.writeFileSync("runner.sh", script);',
      ].join("\n"),
    });
    expect(buildModel(root).configVars.map((v) => v.name)).toEqual([
      "GENERATED_RETRIES",
    ]);
  });

  it("resolves a plain interpolation of a constant as the fallback", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        'const GENERATED_RETRIES = "3";',
        "const script = `#!/bin/sh",
        "export GENERATED_RETRIES=${GENERATED_RETRIES}",
        "`;",
        'fs.writeFileSync("runner.sh", script);',
      ].join("\n"),
    });
    const variable = buildModel(root).configVars.find(
      (v) => v.name === "GENERATED_RETRIES",
    );
    expect(variable?.sites.filter((s) => s.isRead)[0]?.line).toBe(4);
    expect(variable?.fallbacks.map((f) => f.value)).toContain("3");
  });

  it("seeds a default only for the variable the expansion names", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        "const script = `#!/bin/sh",
        "export MY_TIMEOUT=\\${OTHER_TIMEOUT:-30}",
        "export OWN_TIMEOUT=\\${OWN_TIMEOUT:-30}",
        "`;",
        'fs.writeFileSync("runner.sh", script);',
      ].join("\n"),
    });
    const byName = new Map(buildModel(root).configVars.map((v) => [v.name, v]));
    expect(byName.get("MY_TIMEOUT")?.fallbacks[0]?.value).toBeNull();
    expect(byName.get("OWN_TIMEOUT")?.fallbacks.map((f) => f.value)).toContain(
      "30",
    );
  });

  it("finds assignments in a quoted string built into a script, on its source line", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        'const script = "#!/bin/sh\\n" + "export QUOTED_RETRIES=5\\n";',
        'fs.writeFileSync("runner.sh", script);',
      ].join("\n"),
    });
    const variable = buildModel(root).configVars.find(
      (v) => v.name === "QUOTED_RETRIES",
    );
    expect(variable?.sites.filter((s) => s.isRead)[0]?.line).toBe(2);
    expect(variable?.fallbacks.map((f) => f.value)).toContain("5");
  });

  it("bounds Python call context to its own statement", () => {
    const root = tempRepo({
      "pyproject.toml": '[project]\nname = "demo"\n',
      "app/gen.py": [
        "import subprocess",
        'subprocess.run(["bash", "-c", "echo hi"])',
        'note = """',
        "export EXAMPLE_RETRIES=9",
        '"""',
        "subprocess.call(note)",
        'script = """#!/bin/sh',
        "export PYTHON_RETRIES=2",
        '"""',
        'open("runner.sh", "w").write(script)',
      ].join("\n"),
    });
    expect(buildModel(root).configVars.map((v) => v.name)).toEqual([
      "PYTHON_RETRIES",
    ]);
  });

  it("finds assignments in a Go string written with os.WriteFile", () => {
    const root = tempRepo({
      "go.mod": "module example.com/gen\n",
      "main.go": [
        "package main",
        "",
        'import "os"',
        "",
        "func main() {",
        '\tscript := "export GO_RETRIES=6\\n"',
        '\tos.WriteFile("runner.sh", []byte(script), 0o644)',
        "}",
      ].join("\n"),
    });
    const byName = new Map(buildModel(root).configVars.map((v) => [v.name, v]));
    expect(byName.get("GO_RETRIES")?.fallbacks.map((f) => f.value)).toContain(
      "6",
    );
  });

  it("classifies a reused path variable by the assignment in effect at each write", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        'let p = "notes.md";',
        "const note = `#!/bin/sh",
        "export EXAMPLE_RETRIES=9",
        "`;",
        "fs.writeFileSync(p, note);",
        'p = "runner.sh";',
        "const script = `#!/bin/sh",
        "export GENERATED_RETRIES=3",
        "`;",
        "fs.writeFileSync(p, script);",
      ].join("\n"),
    });
    expect(buildModel(root).configVars.map((v) => v.name)).toEqual([
      "GENERATED_RETRIES",
    ]);
  });

  it("classifies a path reassigned in a braceless branch or later on the same line", () => {
    for (const assignment of [
      'if (process.env.X) p = "notes.md";',
      'let p = "runner.sh"; p = "notes.md";',
    ]) {
      const root = tempRepo({
        "package.json": pkg("gen"),
        "src/index.ts": [
          'import fs from "node:fs";',
          'let p = "runner.sh";',
          assignment,
          "const note = `#!/bin/sh",
          "export EXAMPLE_RETRIES=9",
          "`;",
          "fs.writeFileSync(p, note);",
        ].join("\n"),
      });
      expect(
        buildModel(root)
          .configVars.map((v) => v.name)
          .filter((name) => name === "EXAMPLE_RETRIES"),
      ).toEqual([]);
    }
  });

  it("bounds call context at a newline in semicolon-free JavaScript", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs"',
        "const script = `#!/bin/sh",
        "export GENERATED_RETRIES=3",
        "`",
        'fs.writeFileSync("runner.sh", script)',
        'const mdPath = "notes.md"',
        "const note = `#!/bin/sh",
        "export EXAMPLE_RETRIES=9",
        "`",
        "fs.writeFileSync(mdPath, note)",
      ].join("\n"),
    });
    expect(buildModel(root).configVars.map((v) => v.name)).toEqual([
      "GENERATED_RETRIES",
    ]);
  });

  it("does not count a template passed to a non-shell Go command, but counts sh -c", () => {
    const root = tempRepo({
      "go.mod": "module example.com/gen\n",
      "main.go": [
        "package main",
        "",
        'import "os/exec"',
        "",
        "func main() {",
        '\tscript := "export GO_RETRIES=6\\n"',
        '\texec.Command("git", "config", script).Run()',
        '\tother := "export GO_SHELL=1\\n"',
        '\texec.Command("sh", "-c", other).Run()',
        "}",
      ].join("\n"),
    });
    expect(buildModel(root).configVars.map((v) => v.name)).toEqual([
      "GO_SHELL",
    ]);
  });

  it("finds a Go template when a comment inside the write call holds a paren", () => {
    const root = tempRepo({
      "go.mod": "module example.com/gen\n",
      "main.go": [
        "package main",
        "",
        'import "os"',
        "",
        "func main() {",
        '\tscript := "export GO_RETRIES=6\\n"',
        '\tos.WriteFile("runner.sh", // the data )',
        "\t\t[]byte(script), 0o644)",
        "}",
      ].join("\n"),
    });
    const byName = new Map(buildModel(root).configVars.map((v) => [v.name, v]));
    expect(byName.get("GO_RETRIES")?.fallbacks.map((f) => f.value)).toContain(
      "6",
    );
  });

  it("finds an owner assigned after a semicolon on the same line", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        'const out = "runner.sh"; const script = "export A=1";',
        "fs.writeFileSync(out, script);",
      ].join("\n"),
    });
    expect(buildModel(root).configVars.map((v) => v.name)).toEqual(["A"]);
  });

  it("owns a comma declarator by the declarator that holds the template", () => {
    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import fs from "node:fs";',
        'const out = "runner.sh", note = "export NOTE_A=1";',
        'fs.writeFileSync(out, "other");',
      ].join("\n"),
    });
    expect(buildModel(root).configVars).toHaveLength(0);
  });

  it("does not count a -c flag without an interpreter, but counts cp.exec", () => {
    const goRoot = tempRepo({
      "go.mod": "module example.com/gen\n",
      "main.go": [
        "package main",
        "",
        'import "os/exec"',
        "",
        "func main() {",
        '\ts := "export GO_RETRIES=6\\n"',
        '\texec.Command("python3", "-c", s).Run()',
        "}",
      ].join("\n"),
    });
    expect(buildModel(goRoot).configVars).toHaveLength(0);

    const root = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        'import cp from "node:child_process";',
        "const command = `",
        "export COMMAND_RETRIES=4",
        "`;",
        "cp.exec(command);",
      ].join("\n"),
    });
    expect(buildModel(root).configVars.map((v) => v.name)).toEqual([
      "COMMAND_RETRIES",
    ]);
  });

  it("counts a shebang only at the start of a template, not embedded in prose", () => {
    const embedded = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        "const doc = `Add this to CI:",
        "",
        "#!/bin/sh",
        "export DOC_A=2",
        "`;",
        "console.log(doc);",
      ].join("\n"),
    });
    expect(buildModel(embedded).configVars).toHaveLength(0);

    const leading = tempRepo({
      "package.json": pkg("gen"),
      "src/index.ts": [
        "const script = `",
        "#!/bin/sh",
        "export DOC_A=2",
        "`;",
        "console.log(script);",
      ].join("\n"),
    });
    expect(buildModel(leading).configVars.map((v) => v.name)).toEqual([
      "DOC_A",
    ]);
  });
});

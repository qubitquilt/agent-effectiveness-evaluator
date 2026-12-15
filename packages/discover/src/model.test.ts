import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildModel } from "./index.js";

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

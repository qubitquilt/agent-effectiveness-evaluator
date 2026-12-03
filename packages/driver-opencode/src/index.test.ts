import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  SESSION_ENVIRONMENT,
  measurementEnvironment,
  safeFileName,
  sameDirectory,
} from "./index.js";

describe("measurementEnvironment", () => {
  it("removes the variables that bind a run to the surrounding session", () => {
    const env = measurementEnvironment(
      {
        PATH: "/usr/bin",
        OPENCODE_CONFIG: "/managed.json",
        OPENCODE_SESSION_ID: "x",
      },
      {},
    );
    expect(env.OPENCODE_CONFIG).toBeUndefined();
    expect(env.OPENCODE_SESSION_ID).toBeUndefined();
    expect(env.PATH).toBe("/usr/bin");
  });

  it("keeps the provider key when one is given", () => {
    const env = measurementEnvironment({}, { OPENROUTER_API_KEY: "secret" });
    expect(env.OPENROUTER_API_KEY).toBe("secret");
  });

  it("lists only variables that exist to be removed", () => {
    for (const name of SESSION_ENVIRONMENT) expect(name).toMatch(/^OPEN/);
  });
});

describe("safeFileName", () => {
  it("reduces a probe id to something a file system accepts", () => {
    expect(safeFileName("entry-point:apps/runner")).toBe(
      "entry-point-apps-runner",
    );
    expect(safeFileName("command-test")).toBe("command-test");
  });

  it("never returns an empty name", () => {
    expect(safeFileName("///")).toBe("probe");
  });
});

describe("sameDirectory", () => {
  it("treats a symlinked path and its target as the same directory", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "aee-symlink-"));
    const target = path.join(base, "target");
    const link = path.join(base, "link");
    fs.mkdirSync(target);
    fs.symlinkSync(target, link);
    try {
      expect(sameDirectory(link, target)).toBe(true);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  it("separates two different directories", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "aee-paths-"));
    const first = path.join(base, "first");
    const second = path.join(base, "second");
    fs.mkdirSync(first);
    fs.mkdirSync(second);
    try {
      expect(sameDirectory(first, second)).toBe(false);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseModel,
  printedDirectory,
  safeFileName,
  sameDirectory,
} from "./index.js";

describe("parseModel", () => {
  it("splits the provider from the model", () => {
    expect(parseModel("openrouter/~deepseek/deepseek-flash-latest")).toEqual({
      providerID: "openrouter",
      id: "~deepseek/deepseek-flash-latest",
    });
  });

  it("reads a variant", () => {
    expect(parseModel("openrouter/qwen/qwen4-35b-a3b#high")).toEqual({
      providerID: "openrouter",
      id: "qwen/qwen4-35b-a3b",
      variant: "high",
    });
  });

  it("refuses a model with no provider", () => {
    expect(() => parseModel("deepseek")).toThrow(/provider\/model/);
  });

  it("refuses a model with no model", () => {
    expect(() => parseModel("openrouter/")).toThrow(/provider\/model/);
  });
});

describe("printedDirectory", () => {
  it("takes the path the agent printed", () => {
    expect(printedDirectory("/repo\n")).toBe("/repo");
  });

  it("skips the fence the agent wrapped it in", () => {
    expect(printedDirectory("```\n/repo\n```\n")).toBe("/repo");
  });

  it("returns nothing when the agent printed nothing", () => {
    expect(printedDirectory("\n\n")).toBeNull();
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

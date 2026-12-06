import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openCodeAuthKey, openRouterApiKey } from "./credentials.js";

function storeWith(contents: unknown): { home: string; cleanup: () => void } {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "aee-credentials-"));
  const dir = path.join(home, ".local", "share", "opencode");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "auth.json"), JSON.stringify(contents));
  return { home, cleanup: () => fs.rmSync(home, { recursive: true }) };
}

describe("openRouterApiKey", () => {
  it("takes the key from the environment first", () => {
    const { home, cleanup } = storeWith({
      openrouter: { type: "api", key: "from-store" },
    });
    try {
      expect(
        openRouterApiKey({ HOME: home, OPENROUTER_API_KEY: "from-env" }),
      ).toBe("from-env");
    } finally {
      cleanup();
    }
  });

  it("falls back to the OpenCode auth store", () => {
    const { home, cleanup } = storeWith({
      openrouter: { type: "api", key: "from-store" },
    });
    try {
      expect(openRouterApiKey({ HOME: home })).toBe("from-store");
    } finally {
      cleanup();
    }
  });

  it("returns nothing when there is no credential", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "aee-credentials-"));
    try {
      expect(openRouterApiKey({ HOME: home })).toBeNull();
    } finally {
      fs.rmSync(home, { recursive: true });
    }
  });
});

describe("openCodeAuthKey", () => {
  it("ignores a store without an OpenRouter entry", () => {
    const { home, cleanup } = storeWith({
      opencode: { type: "api", key: "x" },
    });
    try {
      expect(openCodeAuthKey({ HOME: home })).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("ignores a store that is not readable", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "aee-credentials-"));
    try {
      expect(openCodeAuthKey({ HOME: home })).toBeNull();
    } finally {
      fs.rmSync(home, { recursive: true });
    }
  });
});

import { describe, expect, it } from "vitest";
import { isPathShaped } from "./index.js";

describe("isPathShaped", () => {
  it("accepts a repository relative path", () => {
    expect(isPathShaped("src/index.ts")).toBe(true);
    expect(isPathShaped("apps/receiver/cmd/main.go")).toBe(true);
    expect(isPathShaped("docs/architecture.md")).toBe(true);
  });

  it("rejects glob patterns", () => {
    expect(isPathShaped("packages/*/README.md")).toBe(false);
    expect(isPathShaped("apps/web-*")).toBe(false);
  });

  it("rejects URL routes", () => {
    expect(isPathShaped("/api/v1/users")).toBe(false);
    expect(isPathShaped("/dashboard/*")).toBe(false);
  });

  it("rejects absolute paths and package names", () => {
    expect(isPathShaped("/etc/hosts")).toBe(false);
    expect(isPathShaped("@acme/design-system")).toBe(false);
    expect(isPathShaped("qubitquilt/boop")).toBe(false);
  });

  it("rejects placeholder values", () => {
    expect(isPathShaped("apps/<name>/index.ts")).toBe(false);
    expect(isPathShaped("wave-state-<date>.json")).toBe(false);
  });

  it("rejects bracketed routes", () => {
    expect(isPathShaped("app/[id]/page.tsx")).toBe(false);
  });

  it("rejects a bare extension", () => {
    expect(isPathShaped(".js")).toBe(false);
  });

  it("rejects values that are not paths at all", () => {
    expect(isPathShaped("the server")).toBe(false);
    expect(isPathShaped("localhost:8080")).toBe(false);
  });
});

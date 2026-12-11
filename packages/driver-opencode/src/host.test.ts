import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  measurementDatabasePath,
  scrubSessionEnvironment,
  SESSION_ENVIRONMENT,
} from "./host.js";
import { openCodePaths } from "./paths.js";

describe("the measurement database", () => {
  it("is never the user's database", () => {
    const paths = openCodePaths({ HOME: "/home/user" } as NodeJS.ProcessEnv);
    const user = path.join(paths.data, "opencode.db");
    const measurement = measurementDatabasePath("/tmp/measurement");
    expect(measurement).not.toBe(user);
    expect(measurement.startsWith("/tmp/measurement")).toBe(true);
  });
});

describe("openCodePaths", () => {
  it("finds the directories OpenCode keeps", () => {
    const paths = openCodePaths({ HOME: "/home/user" } as NodeJS.ProcessEnv);
    expect(paths.config).toBe("/home/user/.config/opencode");
    expect(paths.cache).toBe("/home/user/.cache/opencode");
    expect(paths.data).toBe("/home/user/.local/share/opencode");
  });

  it("honours the variables OpenCode honours", () => {
    const paths = openCodePaths({
      HOME: "/home/user",
      XDG_CONFIG_HOME: "/cfg",
      XDG_CACHE_HOME: "/cache",
      XDG_DATA_HOME: "/data",
      OPENCODE_CONFIG_DIR: "/cfg/opencode-elsewhere",
    } as NodeJS.ProcessEnv);
    expect(paths.config).toBe("/cfg/opencode-elsewhere");
    expect(paths.cache).toBe("/cache/opencode");
    expect(paths.data).toBe("/data/opencode");
  });
});

describe("scrubSessionEnvironment", () => {
  it("removes the variables that bind a run to the surrounding session", () => {
    const env = {
      PATH: "/usr/bin",
      OPENCODE_CONFIG_CONTENT: "{}",
      OPENCODE_SESSION_ID: "x",
    } as NodeJS.ProcessEnv;
    scrubSessionEnvironment(env);
    expect(env.OPENCODE_CONFIG_CONTENT).toBeUndefined();
    expect(env.OPENCODE_SESSION_ID).toBeUndefined();
    expect(env.PATH).toBe("/usr/bin");
  });

  it("puts the variables back when the run is over", () => {
    const env = {
      OPENCODE_CONFIG_CONTENT: "{}",
      OPENCODE_SESSION_ID: "x",
    } as NodeJS.ProcessEnv;
    const scrub = scrubSessionEnvironment(env);
    scrub.restore();
    expect(env.OPENCODE_CONFIG_CONTENT).toBe("{}");
    expect(env.OPENCODE_SESSION_ID).toBe("x");
  });

  it("lists only variables that exist to be removed", () => {
    for (const name of SESSION_ENVIRONMENT) expect(name).toMatch(/^OPEN/);
  });
});

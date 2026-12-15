import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  OpenCodeDriver,
  parseModel,
  parseTrajectory,
  printedDirectory,
  safeFileName,
  sameDirectory,
} from "./index.js";
import type {
  ObservationContext,
  ObservationSink,
  Trajectory,
} from "@aee/core";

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

/**
 * The driver's private notification and recording seams, exercised directly.
 * A full run needs a live server; the isolation contract — one bad sink
 * method must not starve the rest — does not.
 */
interface DriverSeams {
  notifyRun(
    observer: ObservationSink | undefined,
    trajectory: Trajectory,
    context: ObservationContext,
  ): void;
  record(
    taskId: string,
    events: never[],
    trajectory: Trajectory,
    context: ObservationContext,
  ): void;
}

const context: ObservationContext = {
  phase: "probe",
  taskId: "probe-1",
  cwd: "/repo",
};

function seams(driver: OpenCodeDriver): DriverSeams {
  return driver as unknown as DriverSeams;
}

function sampleTrajectory(): Trajectory {
  return parseTrajectory(
    [
      {
        type: "session.step.started",
        data: { sessionID: "ses_1", assistantMessageID: "msg_1" },
      },
      {
        type: "session.step.ended",
        data: {
          sessionID: "ses_1",
          assistantMessageID: "msg_1",
          finish: "stop",
          cost: 0.001,
          tokens: { input: 10, output: 2 },
        },
      },
      {
        type: "session.step.started",
        data: { sessionID: "ses_1", assistantMessageID: "msg_2" },
      },
      {
        type: "session.step.ended",
        data: {
          sessionID: "ses_1",
          assistantMessageID: "msg_2",
          finish: "stop",
          cost: 0.001,
          tokens: { input: 10, output: 2 },
        },
      },
    ],
    { taskId: "probe-1", root: "/repo" },
  );
}

describe("observer isolation", () => {
  it("continues past a throwing method and reports it through onError", async () => {
    const driver = new OpenCodeDriver({ model: "openrouter/test/model" });
    try {
      const requests: number[] = [];
      const errors: unknown[] = [];
      let completed = 0;
      const observer: ObservationSink = {
        onRequest: (request) => {
          if (request.index === 0) throw new Error("sink broke");
          requests.push(request.index);
        },
        onRunComplete: () => {
          completed++;
        },
        onError: (error) => {
          errors.push(error);
        },
      };
      seams(driver).notifyRun(observer, sampleTrajectory(), context);
      expect(requests).toEqual([1]);
      expect(completed).toBe(1);
      expect(errors).toHaveLength(1);
      expect(driver.getObservabilityErrors()).toHaveLength(1);
    } finally {
      await driver.stop();
    }
  });

  it("absorbs an async sink rejection through onError", async () => {
    const driver = new OpenCodeDriver({ model: "openrouter/test/model" });
    try {
      const errors: unknown[] = [];
      const observer: ObservationSink = {
        onRequest: async () => {
          throw new Error("async sink broke");
        },
        onError: (error) => {
          errors.push(error);
        },
      };
      seams(driver).notifyRun(observer, sampleTrajectory(), context);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(errors.length).toBeGreaterThanOrEqual(1);
    } finally {
      await driver.stop();
    }
  });
});

describe("recording names", () => {
  it("never overwrites an earlier recording of the same task", async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aee-names-"));
    const driver = new OpenCodeDriver({
      model: "openrouter/test/model",
      recordDir: directory,
    });
    try {
      // A previous process already recorded into this directory. Numbering
      // must resume after it, not restart and overwrite its files.
      fs.writeFileSync(path.join(directory, "probe-1.ndjson"), "{}\n");
      const trajectory = sampleTrajectory();
      const files: string[] = [];
      for (let i = 0; i < 3; i++) {
        seams(driver).record("probe-1", [], trajectory, context);
        files.push(trajectory.observation?.recording?.eventsFile ?? "");
      }
      expect(new Set(files).size).toBe(3);
      for (const file of files) expect(fs.existsSync(file)).toBe(true);
      expect(files[0]).toContain("probe-1-2.ndjson");
      expect(files[2]).toContain("probe-1-4.ndjson");
      expect(
        fs.readFileSync(path.join(directory, "probe-1.ndjson"), "utf8"),
      ).toBe("{}\n");
      // The manifest on disk carries the recording block the caller sees.
      const manifestFile = (files[0] ?? "").replace(".ndjson", ".meta.json");
      const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as {
        observation?: { recording?: { eventsFile?: string } };
      };
      expect(manifest.observation?.recording?.eventsFile).toBe(files[0]);
    } finally {
      await driver.stop();
      fs.rmSync(directory, { recursive: true, force: true });
    }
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

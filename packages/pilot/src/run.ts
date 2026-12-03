import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AgentDriver } from "@aee/core";
import {
  runProbeSuite,
  type ProbeOutcome,
  type ProbeSuite,
  type SuiteMetrics,
} from "@aee/probe";
import { ARMS, prepareArm, type Arm, type ArmName } from "./arms.js";

export interface ArmResult {
  arm: ArmName;
  description: string;
  metrics: SuiteMetrics;
  outcomes: ProbeOutcome[];
}

export interface PilotResult {
  repo: string;
  model: string;
  probes: number;
  arms: ArmResult[];
  /**
   * What the documentation bought, measured as the difference between arms.
   *
   * A positive number means the documentation made the agent measurably
   * better. A number near zero means the agent would have done as well with
   * the documentation removed, whatever the score says.
   */
  contribution: {
    /** The root document alone: full minus no-entry. */
    entryFile: number | null;
    /** The rest of the documentation: no-entry minus no-docs. */
    otherDocs: number | null;
    /** Everything: full minus no-docs. */
    allDocs: number | null;
  };
  cost: number;
  durationMs: number;
}

export interface PilotOptions {
  /** Where the arms are materialised. Defaults to a temporary directory. */
  workDir?: string;
  /** Stop each arm after this many probes. */
  limit?: number;
  onArmStart?: (arm: Arm) => void;
  onArmFinish?: (result: ArmResult) => void;
}

/**
 * Run a probe suite once per arm and report what the documentation bought.
 *
 * The driver is built per arm because the working directory changes. The
 * model, the prompts and the probes are identical across the arms, so the
 * only variable is the documentation.
 */
export async function runPilot(
  repoRoot: string,
  suite: ProbeSuite,
  driver: AgentDriver,
  options: PilotOptions = {},
): Promise<PilotResult> {
  const root = path.resolve(repoRoot);
  const base =
    options.workDir ?? fs.mkdtempSync(path.join(os.tmpdir(), "aee-pilot-"));
  fs.mkdirSync(base, { recursive: true });

  const arms: ArmResult[] = [];
  const started = Date.now();

  for (const arm of ARMS) {
    options.onArmStart?.(arm);
    const workDir = path.join(base, arm.name);
    prepareArm(root, arm, workDir);
    const run = await runProbeSuite(suite, driver, {
      cwd: workDir,
      ...(options.limit ? { limit: options.limit } : {}),
    });
    const result: ArmResult = {
      arm: arm.name,
      description: arm.description,
      metrics: run.metrics,
      outcomes: run.outcomes,
    };
    arms.push(result);
    options.onArmFinish?.(result);
  }

  const byName = new Map(arms.map((a) => [a.arm, a]));
  const full = byName.get("full")?.metrics;
  const noEntry = byName.get("no-entry")?.metrics;
  const noDocs = byName.get("no-docs")?.metrics;

  const difference = (
    a: number | undefined,
    b: number | undefined,
  ): number | null =>
    a === undefined || b === undefined ? null : Number((a - b).toFixed(3));

  return {
    repo: path.basename(root),
    model: driver.model,
    probes: suite.probes.length,
    arms,
    contribution: {
      entryFile: difference(full?.successRate, noEntry?.successRate),
      otherDocs: difference(noEntry?.successRate, noDocs?.successRate),
      allDocs: difference(full?.successRate, noDocs?.successRate),
    },
    cost: arms.reduce((sum, a) => sum + a.metrics.totalCost, 0),
    durationMs: Date.now() - started,
  };
}

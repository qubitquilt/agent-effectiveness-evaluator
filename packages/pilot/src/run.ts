import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AgentDriver } from "@aee/core";
import {
  computeSuiteMetrics,
  runProbeSuite,
  type ProbeOutcome,
  type ProbeSuite,
  type SuiteMetrics,
} from "@aee/probe";
import { ARMS, prepareArm, type Arm, type ArmName } from "./arms.js";

/** What one pass of the suite over one arm produced. */
export interface RepeatSummary {
  index: number;
  successRate: number;
  t50Median: number | null;
  medianGuidanceTokens: number | null;
  cost: number;
  durationMs: number;
}

export interface ArmSpread {
  /** The largest success rate and the smallest, across the repeats. */
  successRateMin: number;
  successRateMax: number;
  /** The largest and smallest median T50, across the repeats. */
  t50Min: number | null;
  t50Max: number | null;
  /** The largest and smallest median guidance token count. */
  guidanceTokensMin: number | null;
  guidanceTokensMax: number | null;
}

export interface ArmResult {
  arm: ArmName;
  description: string;
  /** The metrics over every probe of every repeat, pooled. */
  metrics: SuiteMetrics;
  outcomes: ProbeOutcome[];
  repeats: RepeatSummary[];
  spread: ArmSpread;
}

export interface PilotResult {
  repo: string;
  model: string;
  probes: number;
  /** How many times the suite ran over each arm. */
  repeats: number;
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
  /**
   * How many times the suite runs over each arm.
   *
   * One pass is a point estimate with no interval. Repeating the suite is the
   * only way to say how much of a difference is the repository and how much is
   * the run.
   */
  repeats?: number;
  onArmStart?: (arm: Arm) => void;
  onArmFinish?: (result: ArmResult) => void;
  /** Called after each probe of each arm. */
  onProbeFinish?: (outcome: ProbeOutcome, arm: Arm) => void;
}

function spreadOf(repeats: RepeatSummary[]): ArmSpread {
  const t50 = repeats
    .map((r) => r.t50Median)
    .filter((v): v is number => v !== null);
  const tokens = repeats
    .map((r) => r.medianGuidanceTokens)
    .filter((v): v is number => v !== null);
  const success = repeats.map((r) => r.successRate);
  return {
    successRateMin: success.length > 0 ? Math.min(...success) : 0,
    successRateMax: success.length > 0 ? Math.max(...success) : 0,
    t50Min: t50.length > 0 ? Math.min(...t50) : null,
    t50Max: t50.length > 0 ? Math.max(...t50) : null,
    guidanceTokensMin: tokens.length > 0 ? Math.min(...tokens) : null,
    guidanceTokensMax: tokens.length > 0 ? Math.max(...tokens) : null,
  };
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
  const repeats = Math.max(1, options.repeats ?? 1);

  const arms: ArmResult[] = [];
  const started = Date.now();

  for (const arm of ARMS) {
    options.onArmStart?.(arm);
    const workDir = path.join(base, arm.name);
    prepareArm(root, arm, workDir);

    const outcomes: ProbeOutcome[] = [];
    const summaries: RepeatSummary[] = [];

    for (let index = 0; index < repeats; index++) {
      const run = await runProbeSuite(suite, driver, {
        cwd: workDir,
        ...(options.limit !== undefined ? { limit: options.limit } : {}),
        onFinish: (outcome) => options.onProbeFinish?.(outcome, arm),
      });
      outcomes.push(...run.outcomes);
      summaries.push({
        index,
        successRate: run.metrics.successRate,
        t50Median: run.metrics.t50Median,
        medianGuidanceTokens: run.metrics.medianGuidanceTokens,
        cost: run.metrics.totalCost,
        durationMs: run.metrics.durationMs,
      });
    }

    const result: ArmResult = {
      arm: arm.name,
      description: arm.description,
      metrics: computeSuiteMetrics(outcomes),
      outcomes,
      repeats: summaries,
      spread: spreadOf(summaries),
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
    repeats,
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

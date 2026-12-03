/**
 * Tier 2 contract: the interface an agent adapter implements so AEE can measure
 * how fast an agent reaches correct understanding of a target surface.
 *
 * The scoring code reads trajectories in exactly this shape, so an adapter
 * that produces one can be swapped without touching the maths.
 *
 * A trajectory is a list of steps. One step is one assistant turn: the text it
 * produced, the tool calls it made, and what those calls cost. The step
 * boundary matters because it is the unit an agent actually pays for.
 */

/** One task handed to an agent, with the answer known in advance. */
/**
 * One thing the agent has to get right.
 *
 * A requirement is satisfied when every entity in `all` appears, and at least
 * one entity in `any` appears when `any` is set. The alternatives matter: the
 * right answer to "how do you run the tests" is `pnpm test`, `pnpm run test`
 * or `make test`, and a grader that accepts only one of them measures the
 * wording of the answer rather than the understanding behind it.
 */
export interface GoldRequirement {
  /** Every entity here must appear. */
  all?: string[];
  /** At least one entity here must appear. */
  any?: string[];
}

export interface ProbeTask {
  id: string;
  /** The area of the repository the task is about. */
  surface: string;
  /** The instruction given to the agent. */
  prompt: string;
  /**
   * What the agent has to get right. Each requirement is one thing, and the
   * requirements come from the code, never from the documentation, because
   * the documentation is what is under test.
   */
  gold: GoldRequirement[];
  /** Entities that indicate the agent believed something false. */
  forbiddenEntities: string[];
  /** Files the agent must read to answer. Used for the oracle gap. */
  requiredReads: string[];
  maxTurns: number;
}

export interface ToolCall {
  tool: string;
  /** The arguments the agent passed. */
  input: unknown;
  /** What the tool returned. */
  output: string;
  status: string;
  /**
   * The directory the tool ran in, when the tool reports one.
   *
   * This is how a run proves which repository it measured. The agent decides
   * where to wander, so a tool that ran outside the target is the agent
   * choosing to, not the harness being wrong.
   */
  workdir: string | null;
}

export interface StepTokens {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface TrajectoryTurn {
  index: number;
  /** The text the assistant produced in this step. */
  text: string;
  /** The tool calls the assistant made in this step. */
  toolCalls: ToolCall[];
  /** Repository-relative paths the agent read in this step. */
  filesRead: string[];
  tokens: StepTokens | null;
  /** What the step cost, in the provider's currency. */
  cost: number | null;
}

export interface Trajectory {
  taskId: string;
  turns: TrajectoryTurn[];
  finalAnswer: string;
  /** Wall-clock duration in milliseconds. */
  durationMs: number;
  /** Tokens consumed, when the adapter reports them. */
  tokens?: number;
  /** The provider's total cost for the run. */
  cost?: number;
  /** Set when the run did not finish cleanly. */
  error?: string;
  /**
   * Whether the run is known to have measured the target repository.
   *
   * A run whose first tool call ran somewhere else did not measure what it
   * claims to have measured, and it is excluded rather than averaged in.
   */
  rootVerified: boolean;
  /** The directory the first tool call ran in. */
  firstWorkdir: string | null;
}

export interface DriverOptions {
  cwd: string;
  signal?: AbortSignal;
  /** Provider key. Never logged, never written to the repository. */
  apiKey?: string;
}

export interface AgentDriver {
  readonly name: string;
  readonly model: string;
  run(task: ProbeTask, options: DriverOptions): Promise<Trajectory>;
  /** Release whatever the driver holds open. */
  stop?(): void;
}

/** The text an agent produced across the whole trajectory. */
export function statedText(trajectory: Trajectory): string {
  return trajectory.turns.map((turn) => turn.text).join("\n");
}

/** Everything the agent read across the whole trajectory. */
export function readText(trajectory: Trajectory): string {
  return trajectory.turns
    .flatMap((turn) => turn.toolCalls.map((call) => call.output))
    .join("\n");
}

/**
 * Fraction of gold entities present after each step.
 *
 * Two curves are worth keeping apart:
 *
 * - `read`    the entity appeared in something the agent read
 * - `stated`  the agent put the entity into its own words
 *
 * The gap between them is the "saw it, did not use it" signal: guidance that
 * exists but does not land. It is the single most actionable number AEE
 * produces.
 */
export function understandingCurve(
  trajectory: Trajectory,
  gold: GoldRequirement[],
  source: "read" | "stated" = "stated",
): number[] {
  if (gold.length === 0) return [];
  const satisfied = new Set<number>();
  const curve: number[] = [];
  for (const turn of trajectory.turns) {
    const text = normalize(source === "read" ? readStep(turn) : turn.text);
    gold.forEach((requirement, index) => {
      if (satisfied.has(index)) return;
      if (requirementSatisfied(requirement, text)) satisfied.add(index);
    });
    curve.push(satisfied.size / gold.length);
  }
  return curve;
}

/** Whether one requirement is met by the text seen so far. */
export function requirementSatisfied(
  requirement: GoldRequirement,
  text: string,
): boolean {
  const all = requirement.all ?? [];
  if (all.length > 0 && !all.every((entity) => containsEntity(text, entity)))
    return false;
  const any = requirement.any ?? [];
  if (any.length > 0 && !any.some((entity) => containsEntity(text, entity)))
    return false;
  return all.length > 0 || any.length > 0;
}

/** First step index at which the curve reaches the threshold, or null. */
export function timeToUnderstanding(
  curve: number[],
  threshold: number,
): number | null {
  for (let i = 0; i < curve.length; i++) {
    if ((curve[i] as number) >= threshold) return i;
  }
  return null;
}

/** Entities the agent mentioned but that gold says are false. */
export function trips(
  trajectory: Trajectory,
  forbiddenEntities: string[],
): { entity: string; turn: number }[] {
  const found: { entity: string; turn: number }[] = [];
  for (const turn of trajectory.turns) {
    const text = normalize(turn.text);
    for (const entity of forbiddenEntities) {
      if (containsEntity(text, entity))
        found.push({ entity, turn: turn.index });
    }
  }
  return found;
}

/**
 * Files the agent read that contributed no gold entity.
 *
 * A high value means the agent paid context for guidance that did not help.
 * Attribution is per step: every file read in a step that produced no new
 * entity is marked, because the tool output does not say which file carried
 * which fact.
 */
export function wastedReads(
  trajectory: Trajectory,
  gold: GoldRequirement[],
): string[] {
  const understood = new Set<number>();
  const wasted: string[] = [];
  for (const turn of trajectory.turns) {
    const text = normalize(`${turn.text}\n${readStep(turn)}`);
    let added = 0;
    gold.forEach((requirement, index) => {
      if (understood.has(index)) return;
      if (requirementSatisfied(requirement, text)) {
        understood.add(index);
        added++;
      }
    });
    if (added > 0) continue;
    for (const file of turn.filesRead) {
      if (!wasted.includes(file)) wasted.push(file);
    }
  }
  return wasted;
}

/** Total tokens the trajectory consumed, counting cache reads once. */
export function totalTokens(trajectory: Trajectory): number {
  return trajectory.turns.reduce((sum, turn) => {
    if (!turn.tokens) return sum;
    return sum + turn.tokens.input + turn.tokens.output + turn.tokens.reasoning;
  }, 0);
}

/**
 * The context the agent started with.
 *
 * The first step carries the system prompt and the repository context, which
 * no repository controls. Steps after it are where the repository's own
 * guidance is paid for, so the difference is what the documentation cost.
 */
export function baselineTokens(trajectory: Trajectory): number {
  const first = trajectory.turns[0];
  if (!first?.tokens) return 0;
  return first.tokens.input + first.tokens.output + first.tokens.reasoning;
}

function readStep(turn: TrajectoryTurn): string {
  return turn.toolCalls.map((call) => call.output).join("\n");
}

function normalize(text: string): string {
  return text.replace(/\\/g, "/").toLowerCase();
}

function containsEntity(haystack: string, entity: string): boolean {
  const needle = normalize(entity);
  if (needle.length === 0) return false;
  return haystack.includes(needle);
}

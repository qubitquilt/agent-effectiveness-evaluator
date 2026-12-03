/**
 * Tier 2 contract: the interface an agent adapter implements so AEE can measure
 * how fast an agent reaches correct understanding of a target surface.
 *
 * The interface ships in v1 unimplemented. Defining it now means Tier 2 does
 * not force a refactor of the scoring code, which reads trajectories in exactly
 * this shape.
 */

/** One task handed to an agent, with the answer known in advance. */
export interface ProbeTask {
  id: string;
  /** The area of the repository the task is about. */
  surface: string;
  /** The instruction given to the agent. */
  prompt: string;
  /**
   * Entities that must appear for the agent to be correct. These come from the
   * code, never from the documentation, because the documentation is what is
   * under test.
   */
  goldEntities: string[];
  /** Entities that indicate the agent believed something false. */
  forbiddenEntities: string[];
  /** Files the agent must read to answer. Used for the oracle gap. */
  requiredReads: string[];
  maxTurns: number;
}

export interface TrajectoryTurn {
  index: number;
  role: "assistant" | "tool";
  text: string;
  /** Repository-relative paths the agent read during this turn. */
  filesRead: string[];
}

export interface Trajectory {
  taskId: string;
  turns: TrajectoryTurn[];
  finalAnswer: string;
  /** Wall-clock duration in milliseconds. */
  durationMs: number;
  /** Tokens consumed, when the adapter reports them. */
  tokens?: number;
}

export interface DriverOptions {
  cwd: string;
  signal?: AbortSignal;
  /** OpenRouter key. Never logged, never written to the repository. */
  apiKey: string;
}

export interface AgentDriver {
  readonly name: string;
  readonly model: string;
  run(task: ProbeTask, options: DriverOptions): Promise<Trajectory>;
}

/**
 * Fraction of gold entities present after each turn.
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
  goldEntities: string[],
  role: "read" | "stated" = "stated",
): number[] {
  if (goldEntities.length === 0) return [];
  const wanted = role === "read" ? "tool" : "assistant";
  const curve: number[] = [];
  const seen = new Set<string>();
  for (const turn of trajectory.turns) {
    if (turn.role === wanted) {
      const text = normalize(turn.text);
      for (const entity of goldEntities) {
        if (!seen.has(entity) && containsEntity(text, entity)) seen.add(entity);
      }
    }
    curve.push(seen.size / goldEntities.length);
  }
  return curve;
}

/** First turn index at which the curve reaches the threshold, or null. */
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
    if (turn.role !== "assistant") continue;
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
 */
export function wastedReads(
  trajectory: Trajectory,
  goldEntities: string[],
): string[] {
  const understood = new Set<string>();
  const wasted: string[] = [];
  for (const turn of trajectory.turns) {
    const text = normalize(turn.text);
    let added = 0;
    for (const entity of goldEntities) {
      if (!understood.has(entity) && containsEntity(text, entity)) {
        understood.add(entity);
        added++;
      }
    }
    // Files read in a turn that produced no new gold entity cost context for
    // nothing. Attribution is per turn, so every file in that turn is marked.
    if (added === 0) {
      for (const file of turn.filesRead) {
        if (!wasted.includes(file)) wasted.push(file);
      }
    }
  }
  return wasted;
}

function normalize(text: string): string {
  return text.replace(/\\/g, "/").toLowerCase();
}

function containsEntity(haystack: string, entity: string): boolean {
  const needle = normalize(entity);
  if (needle.length === 0) return false;
  return haystack.includes(needle);
}

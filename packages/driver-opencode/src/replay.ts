import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  isSecretKey,
  type Trajectory,
  type TrajectoryObservation,
} from "@aee/core";
import type { RecordingManifest } from "./observe.js";
import { parseTrajectory } from "./parse.js";
import type { StreamEvent } from "./session.js";

/**
 * Reading a recording back.
 *
 * A recording is only worth replaying if it is the stream the run produced.
 * The manifest carries the SHA-256 of the NDJSON file, its byte count and its
 * event count, and every one of them is checked before an event reaches the
 * parser. A file that does not match its manifest is refused, not replayed:
 * a score from a stream that changed is a score of something that never ran.
 */

/** A recording the reader will not replay. */
export class RecordingRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecordingRefusedError";
  }
}

export interface Recording {
  taskId: string;
  eventsFile: string;
  manifestFile: string;
  manifest: RecordingManifest;
  events: StreamEvent[];
  /**
   * Values the recording replaced, by key name.
   *
   * The manifest says how many fields were redacted; this says which keys
   * they travelled under, so a replay can name the reason a number moved
   * instead of calling every difference "redaction".
   */
  redactedKeys: Record<string, number>;
}

export interface ReadRecordingOptions {
  /** The manifest. Defaults to the NDJSON file's sibling `<name>.meta.json`. */
  manifestFile?: string;
}

const REDACTED = "[redacted]";

/** The manifest that belongs to an events file. */
export function manifestFor(eventsFile: string): string {
  if (eventsFile.endsWith(".ndjson")) {
    return `${eventsFile.slice(0, -".ndjson".length)}.meta.json`;
  }
  return `${eventsFile}.meta.json`;
}

function readManifest(manifestFile: string): RecordingManifest {
  let text: string;
  try {
    text = fs.readFileSync(manifestFile, "utf8");
  } catch {
    throw new RecordingRefusedError(
      `no manifest at ${manifestFile}: a recording without one cannot be verified`,
    );
  }
  let manifest: RecordingManifest;
  try {
    manifest = JSON.parse(text) as RecordingManifest;
  } catch {
    throw new RecordingRefusedError(`the manifest ${manifestFile} is not JSON`);
  }
  if (manifest.schema !== "aee-recording/v1") {
    throw new RecordingRefusedError(
      `the manifest ${manifestFile} has schema ${String(manifest.schema)}, expected aee-recording/v1`,
    );
  }
  if (
    !manifest.events ||
    typeof manifest.events.file !== "string" ||
    manifest.events.file.length === 0 ||
    typeof manifest.events.sha256 !== "string" ||
    typeof manifest.events.bytes !== "number" ||
    typeof manifest.events.count !== "number"
  ) {
    throw new RecordingRefusedError(
      `the manifest ${manifestFile} does not describe its event stream`,
    );
  }
  if (typeof manifest.taskId !== "string" || manifest.taskId.length === 0) {
    throw new RecordingRefusedError(
      `the manifest ${manifestFile} names no task`,
    );
  }
  return manifest;
}

/** The keys whose values a recorded event had replaced, counted by name. */
function redactedKeysOf(
  events: readonly StreamEvent[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  const seen = new WeakSet<object>();
  const walk = (value: unknown, key: string | undefined): void => {
    if (key !== undefined && isSecretKey(key) && value === REDACTED) {
      counts[key] = (counts[key] ?? 0) + 1;
    }
    if (value === null || typeof value !== "object") return;
    if (seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const item of value) walk(item, undefined);
    } else {
      for (const [childKey, childValue] of Object.entries(value)) {
        walk(childValue, childKey);
      }
    }
    seen.delete(value);
  };
  for (const event of events) walk(event, undefined);
  return counts;
}

/**
 * Read one recording and verify it against its manifest.
 *
 * The hash is taken over the file's bytes, which is what the writer hashed:
 * it wrote the NDJSON text and hashed the same UTF-8 encoding.
 */
export function readRecording(
  eventsFile: string,
  options: ReadRecordingOptions = {},
): Recording {
  const manifestFile = options.manifestFile ?? manifestFor(eventsFile);
  const manifest = readManifest(manifestFile);

  let body: Buffer;
  try {
    body = fs.readFileSync(eventsFile);
  } catch {
    throw new RecordingRefusedError(`no events file at ${eventsFile}`);
  }

  const digest = createHash("sha256").update(body).digest("hex");
  if (digest !== manifest.events.sha256) {
    throw new RecordingRefusedError(
      `the recording ${eventsFile} does not match its manifest: ` +
        `sha256 ${digest}, manifest ${manifest.events.sha256}. ` +
        "The stream changed after it was recorded, so it is refused.",
    );
  }
  if (body.length !== manifest.events.bytes) {
    throw new RecordingRefusedError(
      `the recording ${eventsFile} is ${body.length} bytes and its manifest says ${manifest.events.bytes}`,
    );
  }

  const lines = body
    .toString("utf8")
    .split("\n")
    .filter((line) => line.length > 0);
  if (lines.length !== manifest.events.count) {
    throw new RecordingRefusedError(
      `the recording ${eventsFile} holds ${lines.length} events and its manifest says ${manifest.events.count}`,
    );
  }

  const events: StreamEvent[] = [];
  for (const [index, line] of lines.entries()) {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      throw new RecordingRefusedError(
        `the recording ${eventsFile} is not NDJSON: line ${index + 1} is not JSON`,
      );
    }
    if (
      event === null ||
      typeof event !== "object" ||
      typeof (event as { type?: unknown }).type !== "string"
    ) {
      throw new RecordingRefusedError(
        `the recording ${eventsFile} line ${index + 1} is not an event`,
      );
    }
    events.push(event as StreamEvent);
  }

  return {
    taskId: manifest.taskId,
    eventsFile,
    manifestFile,
    manifest,
    events,
    redactedKeys: redactedKeysOf(events),
  };
}

/**
 * Every recording named by a file or a directory.
 *
 * A file may be the NDJSON stream or its manifest. A directory is read
 * through its manifests, so a stray NDJSON file with no manifest beside it is
 * not silently replayed: it is simply not a recording.
 */
export function readRecordings(
  target: string,
  options: ReadRecordingOptions = {},
): Recording[] {
  const resolved = path.resolve(target);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new RecordingRefusedError(`no recording at ${resolved}`);
  }
  if (!stat.isDirectory()) {
    if (resolved.endsWith(".meta.json")) {
      if (
        options.manifestFile &&
        path.resolve(options.manifestFile) !== resolved
      ) {
        throw new RecordingRefusedError(
          `--manifest names ${options.manifestFile}, and the recording ${resolved} is already a manifest. Pass one.`,
        );
      }
      const manifest = readManifest(resolved);
      return [
        readRecording(path.join(path.dirname(resolved), manifest.events.file), {
          manifestFile: resolved,
        }),
      ];
    }
    return [readRecording(resolved, options)];
  }
  if (options.manifestFile) {
    throw new RecordingRefusedError(
      `--manifest names one recording's manifest, and ${resolved} is a directory. ` +
        "Pass the events file instead.",
    );
  }
  const manifests = fs
    .readdirSync(resolved)
    .filter((name) => name.endsWith(".meta.json"))
    .sort();
  if (manifests.length === 0) {
    throw new RecordingRefusedError(
      `no recordings in ${resolved}: a recording is an NDJSON stream beside a .meta.json manifest`,
    );
  }
  return manifests.map((name) => {
    const manifestFile = path.join(resolved, name);
    const manifest = readManifest(manifestFile);
    const eventsFile = path.join(resolved, manifest.events.file);
    return readRecording(eventsFile, { manifestFile });
  });
}

/** The wall clock a recorded observation measured, when it measured one. */
export function observationDurationMs(
  observation: TrajectoryObservation | undefined,
): number | undefined {
  if (
    observation?.startedAt === undefined ||
    observation.endedAt === undefined
  ) {
    return undefined;
  }
  const span = observation.endedAt - observation.startedAt;
  return span >= 0 ? span : undefined;
}

export interface ReplayTrajectoryOptions {
  /** The repository the recorded run measured. Paths in the stream resolve against it. */
  root: string;
  /** The probe id to score under. Defaults to the recording's task id. */
  taskId?: string;
}

/**
 * The trajectory a recording replays to.
 *
 * Pure: the verified events go through the same parser a live run uses, so a
 * replay and a live run are scored by exactly the same code. The duration is
 * the recorded observation's span, because the events carry no wall clock of
 * their own and a stream's timing is not a model measurement anyway.
 */
export function replayTrajectory(
  recording: Recording,
  options: ReplayTrajectoryOptions,
): Trajectory {
  const durationMs = observationDurationMs(recording.manifest.observation);
  return parseTrajectory(recording.events, {
    taskId: options.taskId ?? recording.taskId,
    root: options.root,
    ...(durationMs !== undefined ? { durationMs } : {}),
  });
}

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  isSecretKey,
  utf8Bytes,
  type Trajectory,
  type TrajectoryObservation,
} from "@aee/core";
import type { StreamEvent } from "./session.js";

/**
 * A file name a probe id can be written under.
 *
 * A probe id carries the surface it is about, and a surface path carries
 * colons on some systems. The recording is a convenience, so the name is
 * reduced rather than the probe.
 */
export function safeFileName(id: string): string {
  return (
    id.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "probe"
  );
}

/**
 * Recording a run so it can be replayed, audited or billed after the fact.
 *
 * The recorded stream is redacted by default. A run's events carry tool
 * inputs and outputs, which is to say file contents and command lines, and
 * they can carry credentials the agent was handed. Redaction replaces the
 * values of secret-named keys, and truncation replaces an over-long string
 * with its size, its hash and a short preview, so the payload is measured
 * exactly even where it is not stored in full.
 */

export interface RecordingOptions {
  /** Replace secret values and truncate long strings. Defaults to true. */
  redact?: boolean;
  /**
   * Strings longer than this many UTF-8 bytes are truncated in the
   * recording. Defaults to 16384. Ignored when `redact` is false.
   */
  maxFieldBytes?: number;
  /**
   * The file base to write under, instead of the task id's. A driver that
   * records the same task more than once (pilot arms, repeats, one directory
   * check per arm) passes a fresh base per run so recordings never overwrite
   * each other.
   */
  fileBase?: string;
}

export interface RedactionReport {
  redactedFields: number;
  truncatedFields: number;
}

const DEFAULT_MAX_FIELD_BYTES = 16_384;
const PREVIEW_BYTES = 200;
const REDACTED = "[redacted]";

/** The SHA-256 of a string, hex encoded. The identity of a payload whose full text was not kept. */
export function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

interface TruncatedString {
  $truncated: true;
  bytes: number;
  sha256: string;
  preview: string;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function truncateString(text: string, maxBytes: number): TruncatedString {
  // The preview is measured in bytes, like the cap: slicing by characters
  // would let multibyte text sit under the character count and over the
  // byte cap at the same time.
  const limit = Math.min(PREVIEW_BYTES, maxBytes);
  const preview = textDecoder.decode(
    textEncoder.encode(text).subarray(0, limit),
  );
  return {
    $truncated: true,
    bytes: utf8Bytes(text),
    sha256: sha256(text),
    preview,
  };
}

/**
 * A redacted, size-capped copy of a value, plus what was done to it.
 *
 * The copy is deep: the caller's events are never mutated, because the same
 * events feed the trajectory parser after the recording is written.
 */
export function redactPayload<T>(
  value: T,
  options: RecordingOptions = {},
): { value: T; report: RedactionReport } {
  const report: RedactionReport = { redactedFields: 0, truncatedFields: 0 };
  if (options.redact === false) return { value, report };
  const maxBytes = options.maxFieldBytes ?? DEFAULT_MAX_FIELD_BYTES;

  const seen = new WeakSet<object>();
  const walk = (current: unknown, key: string | undefined): unknown => {
    if (key !== undefined && isSecretKey(key)) {
      report.redactedFields++;
      return REDACTED;
    }
    if (typeof current === "string") {
      if (utf8Bytes(current) > maxBytes) {
        report.truncatedFields++;
        return truncateString(current, maxBytes);
      }
      return current;
    }
    if (current !== null && typeof current === "object") {
      // Events off the wire are JSON and cannot cycle, but a caller-built
      // payload can. A cycle truncates to a marker instead of losing the
      // whole recording to a stack overflow.
      if (seen.has(current)) return "[circular]";
      seen.add(current);
      let out: unknown;
      if (Array.isArray(current)) {
        out = current.map((item) => walk(item, undefined));
      } else {
        const record: Record<string, unknown> = {};
        for (const [childKey, childValue] of Object.entries(
          current as Record<string, unknown>,
        )) {
          record[childKey] = walk(childValue, childKey);
        }
        out = record;
      }
      seen.delete(current);
      return out;
    }
    return current;
  };

  return { value: walk(value, undefined) as T, report };
}

/** The sidecar a recording writes next to its event stream. */
export interface RecordingManifest {
  schema: "aee-recording/v1";
  taskId: string;
  recordedAt: string;
  redacted: boolean;
  maxFieldBytes: number | null;
  events: {
    file: string;
    count: number;
    bytes: number;
    sha256: string;
  };
  redaction: RedactionReport;
  observation?: TrajectoryObservation;
}

export interface RecordingResult {
  eventsFile: string;
  manifestFile: string;
  eventsSha256: string;
  report: RedactionReport;
}

/**
 * Write one run's events as NDJSON plus a manifest, and say where they went.
 *
 * One line per event, redacted as configured. The manifest carries the
 * run's observation, the redaction report and the hash of the events file,
 * so a recording can be verified against the run that produced it without
 * re-reading the stream.
 */
export function writeRecording(
  directory: string,
  taskId: string,
  events: readonly StreamEvent[],
  trajectory: Trajectory,
  options: RecordingOptions = {},
): RecordingResult {
  fs.mkdirSync(directory, { recursive: true });
  const base = options.fileBase
    ? safeFileName(options.fileBase)
    : safeFileName(taskId);
  const eventsFile = path.join(directory, `${base}.ndjson`);
  const manifestFile = path.join(directory, `${base}.meta.json`);

  const total: RedactionReport = { redactedFields: 0, truncatedFields: 0 };
  const lines = events.map((event) => {
    const { value, report } = redactPayload(event, options);
    total.redactedFields += report.redactedFields;
    total.truncatedFields += report.truncatedFields;
    return JSON.stringify(value);
  });
  const body = lines.length > 0 ? `${lines.join("\n")}\n` : "";
  fs.writeFileSync(eventsFile, body);
  const digest = sha256(body);

  const manifest: RecordingManifest = {
    schema: "aee-recording/v1",
    taskId,
    recordedAt: new Date().toISOString(),
    redacted: options.redact !== false,
    maxFieldBytes:
      options.redact === false
        ? null
        : (options.maxFieldBytes ?? DEFAULT_MAX_FIELD_BYTES),
    events: {
      file: path.basename(eventsFile),
      count: events.length,
      bytes: utf8Bytes(body),
      sha256: digest,
    },
    redaction: total,
    ...(trajectory.observation ? { observation: trajectory.observation } : {}),
  };
  fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);

  return {
    eventsFile,
    manifestFile,
    eventsSha256: digest,
    report: total,
  };
}

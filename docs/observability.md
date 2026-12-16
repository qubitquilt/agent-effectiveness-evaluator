# Observability

A trajectory answers what the agent understood. An observation answers what
the run cost to produce that understanding. This document describes what a
probe run captures beyond the trajectory, and how to read it.

## What is captured

Every event the OpenCode server publishes for a probe's session is captured,
in arrival order, with the server's own envelope (`id`, `created`, durable
sequence) and a receive timestamp from the pump. The parser interprets the
event family the server sends today:

| Event                                                | Captured as                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `session.step.started`                               | a model request opens: agent, model, start time                                                   |
| `session.step.first-token`, `.streamed`              | time to first token for that request                                                              |
| `session.text.*`                                     | the assistant's words, per step                                                                   |
| `session.reasoning.*`                                | the assistant's reasoning, per step (kept apart from text)                                        |
| `session.tool.input.*`, `.called`                    | the call, its raw input text and its parsed input                                                 |
| `session.tool.progress`                              | tool metadata as it accrues                                                                       |
| `session.tool.success`, `.failed`                    | output, metadata, structured error, wall clock                                                    |
| `session.step.ended`                                 | finish reason, tokens by kind, cost                                                               |
| `session.step.failed`                                | the same, plus the structured error                                                               |
| `session.retry.scheduled`                            | attempt number, scheduled time, the error that caused it                                          |
| `session.compaction.*`                               | a harness model call: tokens, cost, summary size, duration                                        |
| `session.usage.recorded`                             | a billed background call (title, compaction, generate): a request record with its tokens and cost |
| `session.usage.updated`                              | the server's own running totals, counted and kept                                                 |
| execution started / succeeded / failed / interrupted | the run's edges and its first error                                                               |

Anything else the server publishes is counted by type and listed under
`unknownEventTypes`. It is never dropped silently, so a server upgrade that
starts publishing new events shows up in the observation instead of vanishing.

## Tokens, per request

Tokens are reported per model request (one step, or one compaction), split
by kind: `input`, `output`, `reasoning`, `cacheRead`, `cacheWrite`. The
`total` is input plus output plus reasoning. Cache reads and writes are
reported separately and are never folded into that total, which is the same
definition `totalTokens` has always used for a trajectory. A run that reads
a 15,000-token cached prefix on every step therefore reports a small total
and a large `cacheRead`, and both numbers are true.

The baseline matters for the same reason. The first step carries the system
prompt and the repository context no repository controls. `baselineTokens`
names that cost, and guidance tokens are what came after it.

Files read are credited only from tool calls that completed and executed.
The file list a step reports carries no per-file outcome, so it proves
neither a read nor its absence and is not credited.

Scope of the totals: the token breakdown sums step requests. Cost sums
every billed request, including compactions and background calls, whose
tokens are on their own request records. A suite's `totalCost` and its
token totals therefore cover different sets by design, and each request
record says which set it belongs to through its `kind`.

## Payloads

`totalPayloadBytes` is the size of every captured event serialised as JSON:
what actually moved between the server and the driver, including the events
the trajectory discards. Per tool call, `inputBytes` and `outputBytes` split
the payload by direction. Per request, `textBytes` and `reasoningBytes`
measure what the model produced.

## Recording a run

```sh
aee probe <repo> --record ./records --observe
aee pilot <repo> --record ./records
```

`--record <dir>` writes, per task, two files:

- `<task>.ndjson`: one captured event per line.
- `<task>.meta.json`: the run's observation, the redaction report, and the
  byte count and SHA-256 of the NDJSON file, so a recording can be verified
  against the run that produced it.

The directory check the driver runs before the first probe in a directory is
a real agent run with real tokens. It is recorded as `directory-probe` and
reported separately, never folded into a probe's numbers.

### Redaction and truncation

Recordings are redacted and size-capped by default:

- The value of any key that names a secret (`apiKey`, `access_token`,
  `authorization`, `password`, `client_secret`, and the like, at any depth)
  is replaced with `[redacted]`.
- A string longer than 16,384 UTF-8 bytes is replaced with its byte count,
  its SHA-256 and a preview of at most 200 characters (never more than the
  cap itself). The payload is measured exactly even where it is not stored
  in full.

`--record-raw` turns both off and records payloads verbatim. It is an
explicit choice, because a verbatim recording can carry credentials and
anything else the agent was handed.

A recording failure never costs the measurement. It is caught, and it is
reported: on the run's `observation.recording.error`, in the driver's
`getObservabilityErrors()`, and in the `observability` block of the probe
and pilot reports.

### Replaying a recording

`aee replay <repo> --recording <file-or-dir> --suite <file>` reads a recording
back and re-scores it without a model. The NDJSON is verified against the
manifest's SHA-256, byte count and event count first; a stream that changed is
refused rather than scored. `--against <aee-probe-report.json>` compares the
replay with the live report. The replay report names every difference and the
measured reason for it (redaction, truncation, the wall clock, events dropped
before recording); an unexplained difference fails the command. See
[probe-tier.md](probe-tier.md#replaying-a-recorded-run) for the full picture.

## Live monitoring

`--observe` prints one line per finished probe:

```text
probe-3: requests=4 in=15230 out=410 reasoning=96 cacheRead=30120 cacheWrite=0 tools=6 toolErrors=1 retries=1 payload=88213B cost=$0.0042 8200ms ttft=640ms
```

Programmatically, pass an `observer` to the driver (or per run, through
`DriverOptions.observer`). It receives every event as it arrives
(`onEvent`), every closed model request (`onRequest`), every tool call
(`onToolCall`), and the completed run with its observation
(`onRunComplete`), tagged with a context that says whether the run was a
probe or the directory check. A sink that throws never costs the run; the
failure is collected and reported through `onError`.

## Where the numbers land

- `Trajectory.observation`: the full per-run record, in memory.
- Probe and pilot reports: an `observability` block per outcome (token
  breakdown, requests, tool calls and errors, retries, payload bytes,
  median time to first token, event counts by type, unknown types,
  compactions, usage snapshots, errors) and suite totals by token kind.
- Recordings: the NDJSON stream and its manifest, as above.

A driver that implements only the trajectory contract still gets a token
breakdown derived from its turns. Its requests, retries and payload bytes
stay at zero: unmeasured, rather than invented.

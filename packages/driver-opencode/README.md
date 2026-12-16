# @aee/driver-opencode

Runs OpenCode and turns its event stream into a trajectory.

OpenCode is the agent. AEE does not reimplement an agent loop, and does not
ask the model to describe what it did. The measurement is of the agent that
actually ran.

## What it holds

- `src/paths.ts` - the directories the user's own OpenCode keeps.
- `src/host.ts` - the OpenCode server, inside this process, against a
  database that belongs to the measurement.
- `src/session.ts` - one probe: a session, a prompt, and the events it
  produced.
- `src/parse.ts` - the event stream as a trajectory with its observation.
  Pure, so it is tested against a recorded stream without running an agent.
- `src/observe.ts` - recordings: redaction, truncation, the NDJSON stream
  and its manifest.
- `src/replay.ts` - reading a recording back: verification against its
  manifest, and the trajectory a verified stream replays to.
- `src/index.ts` - the driver, and the checks it makes.

## The measurement does not write to the user's OpenCode

The OpenCode CLI keeps its sessions in a database under the user's data
directory. A probe is a session, and a measurement that wrote to that
database left one single prompt session behind for every probe it ran. The
session list filled with runs that were never a conversation, and the
measurement was the reason.

The driver runs the server through the OpenCode SDK, inside the measuring
process, against a database of its own. The sessions live there and are
removed when the probe ends. The user's database is not opened for writing
and the user's session list does not change.

The credential store is still read, because the agent under measurement is
the agent the user runs. The key comes from the user's own OpenCode store and
never leaves the process.

## Four things are pinned, and each was found by running a measurement

**The model catalog comes from the user's cache.** A server without it has
no route to any model, and every run fails with `provider.no-route` before
the agent has said anything.

**The configuration is the user's own.** The model defaults and the
permissions live in the global configuration. A measurement that used another
agent's configuration would measure another agent.

**The session environment is stripped.** A session that runs inside another
agent carries that agent's configuration and its project directory. The
variables are removed from the process for as long as the server is alive
and put back when it closes.

**The directory is the location of the session.** The session is created in
the directory under test, so the run starts there. The OpenCode CLI used to
take the directory as a trailing argument, and in the current CLI that
argument is part of the message, which told the agent where to look before it
had looked.

## Proving what was measured

The agent is asked, once per directory, to print its working directory, and
a run whose answer is not the directory under test is refused rather than
recorded against the wrong repository.

The shell tool names the directory it ran in. The first tool call that names
a directory is the proof, and it lands on the trajectory as `rootVerified`.
A run that cannot be shown to have measured the target repository is excluded
from the metrics rather than averaged in, because a harness fault is not a
finding about the repository.

## Observability

A run produces more than a trajectory. The parser keeps every model request
with its tokens by kind, its timing and its time to first token, the
reasoning the assistant produced, tool timing and payload bytes, retries,
compactions, the server's usage snapshots, and a count of every event type
it does not interpret. The result rides on the trajectory as `observation`;
the contract and the monitoring sink live in `@aee/core`
(`src/observability.ts` there).

`recordDir` writes the captured stream per task as redacted NDJSON beside a
`<task>.meta.json` manifest carrying that observation and the stream's
hash. Set `recordRaw` to record payloads verbatim. The directory check is a
run too: it is recorded and reported under the `directory-probe` phase, and
its observation is available from `directoryProbeObservation(cwd)`.
Recording and observer failures never cost a measurement; they are reported
on the observation and through `getObservabilityErrors()`.

See [docs/observability.md](../../docs/observability.md) for the full
picture.

## What a failed read is not

A read that failed is not a file the agent opened. Counting it would turn a
wrong path into a cost the agent never paid.

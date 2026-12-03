# @aee/driver-opencode

Runs the OpenCode CLI and turns its event stream into a trajectory.

The CLI is the agent. AEE does not reimplement an agent loop, and does not ask
the model to describe what it did. The measurement is of the agent that
actually ran.

## What it holds

- `src/parse.ts` - the event stream as a trajectory. Pure, so it is tested against
  a recorded stream without spawning anything.
- `src/server.ts` - a private OpenCode server, rooted in one directory.
- `src/index.ts` - the driver, the environment it runs in, and the checks it makes.

## Three things that decide whether a measurement is worth anything

All three were found by running the driver against a real repository, and all
three fail silently: the run succeeds and records the wrong thing.

**The directory is a positional argument.** `opencode run` takes the directory
after the message. Left out, the agent works in whatever directory the
surrounding session happens to be in.

**The session environment must not be inherited.** A session running inside
another agent carries that agent's configuration and its project directory.
`measurementEnvironment` removes `OPENCODE_CONFIG`, the `OPENCHAMBER_*`
variables and the session identifiers, which restores the user's own OpenCode
configuration.

**The driver owns its server.** The CLI has a background service that
outlives a command. A run that attaches to it works in the wrong directory
while reporting success. The driver starts a private server with a password
it generates for that one server.

## Proving what was measured

The shell tool records the directory it ran in. The first tool call that names
a directory is the proof, and it lands on the trajectory as `rootVerified`.
A run that cannot be shown to have measured the target repository is excluded
from the metrics rather than averaged in, because a harness fault is not a
finding about the repository.

## What a failed read is not

A read that failed is not a file the agent opened. Counting it would turn a
wrong path into a cost the agent never paid.

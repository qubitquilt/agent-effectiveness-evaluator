# The probe tier

The static tier says whether the documentation is true. The probe tier says
what an agent does with it: how many steps to correct understanding, what it
believes that is false, and what the documentation bought.

## What a probe is

A probe is a task with a known answer. The agent is asked a question about the
repository, and the answer is checked against a gold set.

```json
{
  "id": "guidance:session-secrets",
  "kind": "convention",
  "surface": ".",
  "prompt": "In this repository, which two session secrets must be kept separate from each other? Name the environment variable names.",
  "gold": [
    { "all": ["BOOP_SESSION_JWT_SECRET"] },
    { "all": ["BOOP_ADMIN_SESSION_JWT_SECRET"] }
  ],
  "forbiddenEntities": [],
  "requiredReads": [],
  "maxTurns": 12,
  "origin": "seeded"
}
```

Each entry in `gold` is one requirement. A requirement is satisfied when every
entity in `all` appears and, where `any` is set, at least one of them appears.
The alternatives matter: the right answer to "how do you run the tests" is
`pnpm test`, `pnpm run test` or `make test`, and a grader that accepts only
one of them measures the wording of the answer rather than the understanding
behind it.

**The gold comes from the code, never from the documentation.** A probe whose
answer lives in the docs would grade the documentation against itself. A
derived probe asks which command runs the tests, and the gold is the script
name in `package.json`. A seeded probe asks which files are generated, and the
gold is the set of files a generator script in the repository produces.

## The two curves

For every step, AEE records what the agent has understood.

- **The stated curve** is the share of requirements the agent has put into its
  own words.
- **The read curve** is the share of requirements that appeared in something
  the agent read.

The gap between them is the "saw it, did not use it" signal: guidance the
agent read and did not act on. A large gap means the documentation is present,
read, and ignored.

Two more numbers come from the same run:

- **T50** and **T90**: the step at which half and ninety percent of the
  requirements were met.
- **Guidance tokens**: the tokens spent after the baseline context. The first
  step carries the system prompt and the repository context, which no
  repository controls. The rest is what the documentation cost.

## Why the arms exist

A single run cannot tell whether an agent answered well because the
documentation was good or because the model was capable. The agent can read
`package.json` and know that `pnpm test` runs the tests, with no
documentation in sight. A score from one arm measures the model.

The pilot runs the same suite against three arms, which differ only in what
documentation is present:

| Arm        | What is present                                               |
| ---------- | ------------------------------------------------------------- |
| `full`     | The repository as it is committed                             |
| `no-entry` | The repository without the root document an agent loads first |
| `no-docs`  | The repository without a single documentation file            |

`full` minus `no-entry` is what the entry document bought. `no-entry` minus
`no-docs` is what the rest of the documentation bought.

Each arm is materialised from the committed tree with `git archive`, so every
arm of every repository is the same bytes, and a rerun reproduces the
measurement.

## The driver

The driver runs the OpenCode CLI and reads the event stream it prints. AEE does
not reimplement an agent loop and does not ask the model to describe what it
did. The measurement is of the agent that actually ran.

Three things about the harness decide whether a measurement is worth
anything, and all three were found by running it against a real repository.

**The directory is a positional argument.** `opencode run` takes the directory
after the message. Left out, the agent works in whatever directory the
surrounding session happens to be in. The run succeeds and records the wrong
repository.

**The session environment must not be inherited.** A session running inside
another agent carries that agent's configuration and its project directory.
The driver strips `OPENCODE_CONFIG`, the `OPENCHAMBER_*` variables and the
session identifiers, which restores the user's own OpenCode configuration.

**The driver owns its server.** The CLI has a background service that
outlives a command. A run that attaches to it works in the wrong directory
while reporting success. The driver starts a private server, rooted in the
directory under test, with a password it generates for that one server.

**Every run proves what it measured.** The shell tool records the directory it
ran in. The first tool call that names a directory is the proof. A run whose
first tool call ran elsewhere is excluded from the metrics rather than
averaged in, because a harness fault is not a finding about the repository.

## The metrics

| Metric                 | What it measures                                          |
| ---------------------- | --------------------------------------------------------- |
| `successRate`          | The share of probes the agent answered correctly          |
| `t50Median`            | The median step at which half the requirements were met   |
| `t90Median`            | The median step at which ninety percent were met          |
| `medianGuidanceTokens` | The tokens spent after the baseline context, as a median  |
| `coverage`             | The share of surfaces with a successful probe             |
| `oracleGap`            | The steps taken divided by the steps the probe needs      |
| `guidanceLeverage`     | The share of requirements met per documentation file read |
| `sawButDidNotUse`      | The mean gap between the read curve and the stated curve  |
| `tripRate`             | Trips per probe                                           |
| `unverified`           | Runs excluded because they measured the wrong directory   |

The guidance leverage is the one to watch. A value near zero means the agent
read the documentation and got nothing from it.

## The commands

```sh
aee probe <repo> [--suite <file>] [--model <id>] [--with-derived]
aee pilot <repo> [--suite <file>] [--model <id>] [--with-derived]
```

`probe` runs one suite once. `pilot` runs it once per arm and reports the
contribution. Both write the suite they used, so a run can be repeated
exactly.

## What was measured

A pilot of `boop` with six probes, three arms and three repeats, fifty-four
runs, 821 seconds and $0.161 on a cheap model. The documentation did not
change how fast the agent was in a way the runs disagree about: the median
steps to half the requirements were three to four with the documentation,
four to five without the root documents, and six to seven without any
documentation, and the ranges do not overlap. The correctness effect is
narrower than one run suggested: two failures in eighteen probe runs, both
on the probes only the documentation can answer. The token effect did not
survive the repeats at all. The numbers and the caveats are in
[calibration.md](calibration.md#the-probe-pilot-on-boop).

## What is not built

The driver runs one model on one agent. The suite is hand-written per
repository. There is no corpus of probes, no replay of a recorded run, and no
statistical treatment of the run-to-run variance, which for a single model on
a single repository is the largest source of uncertainty in every number here.

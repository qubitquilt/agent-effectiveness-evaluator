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

The driver runs OpenCode through the OpenCode SDK and reads the event stream
the server publishes. AEE does not reimplement an agent loop and does not ask
the model to describe what it did. The measurement is of the agent that
actually ran.

Four things about the harness decide whether a measurement is worth
anything, and all four were found by running it against a real repository.

**The measurement owns its database.** The OpenCode CLI keeps its sessions in
a database under the user's data directory, and a probe is a session. A
measurement that wrote to that database left one single prompt session behind
for every probe it ran. The driver runs the server against a database of its
own, and removes each session when its probe ends. The user's session list
does not change.

**The session location is the directory.** The session is created in the
directory under test, so the run starts there. The OpenCode CLI used to take
the directory as a trailing argument; in the current CLI that argument is
part of the message, which told the agent where to look before it had looked.

**The session environment must not be inherited.** A session running inside
another agent carries that agent's configuration and its project directory.
The driver strips the `OPENCHAMBER_*` variables, the `OPENCODE_*` session
identifiers, and the inline configuration, which restores the user's own
OpenCode configuration.

**The model's catalog must be reachable.** A server without the catalog has
no route to any model, and every run fails before the agent has said
anything.

**Every run proves what it measured.** The shell tool records the directory
it ran in. The first tool call that names a directory is the proof, and it
lands on the trajectory as `rootVerified`. A run whose first tool call ran
elsewhere is excluded from the metrics rather than averaged in, because a
harness fault is not a finding about the repository.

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

A pilot of `boop` with six probes, three arms and three repeats, run against
three models: 162 runs, $3.40. Every model is fastest with the
documentation present, and the effect is the one finding that travels. The
root documents are never needed for correctness, in any of the three models.
The correctness effect of the rest of the documentation is real for two
models and absent for the third, and the report does not say which is right.
The numbers and the caveats are in
[calibration.md](calibration.md#the-probe-pilot-on-boop).

## What is not built

The driver runs one model on one agent. The suite is hand-written per
repository. There is no corpus of probes, no replay of a recorded run, and no
statistical treatment of the run-to-run variance, which for a single model on
a single repository is the largest source of uncertainty in every number here.

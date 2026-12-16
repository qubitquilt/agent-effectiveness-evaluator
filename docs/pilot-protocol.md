# The documentation pilot

The pilot runs. `aee pilot <repo>` materialises three copies of a repository, runs the same probe suite against each copy, and reports what the documentation bought. This file describes the arms, how each one is materialised, the probes, the metrics, and the limits of what the result supports.

The static tier says whether the documentation is true. The pilot says what an agent does with it: how many steps it takes to reach correct understanding, what it believes that the code says is false, and how much of the result the repository's own documents produced.

## The question the pilot answers

An agent's result on a repository mixes two causes. The model may be capable and the documentation may be good. The model may be capable and the documentation may be worth nothing. A single run cannot separate the two, because both are present in the same result.

The pilot separates them by removing the documentation and running the same work again. The difference between the two runs is the documentation.

## The three arms

| Arm        | What is present                                                | What is removed                                                                |
| ---------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `full`     | The repository as it is committed                              | Nothing                                                                        |
| `no-entry` | The repository without the root documents an agent loads first | `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules` and the root `README.md` |
| `no-docs`  | The repository without a single documentation file             | Every `.md` and `.mdx` file in the tree                                        |

The arms differ in one respect only: what documentation is present. The same model, the same prompts and the same probes run in all three. The arms are declared in `packages/pilot/src/arms.ts`, and the run is `packages/pilot/src/run.ts`.

### Why one arm cannot answer the question

An agent can read `package.json` and know that `pnpm test` runs the tests, with no documentation in sight. A score from one arm measures the model. The difference between arms measures the documentation.

That is why the pilot runs three arms and not one. A repository that scores well on `full` and on `no-docs` has documentation that did not help. A repository that scores well on `full` and badly on `no-entry` has an entry document doing work the rest of the tree does not.

## How an arm is materialised

`prepareArm` writes each arm into its own directory.

**The committed tree, not the working tree.** The tree is exported with `git archive HEAD` and untarred into the arm directory. Every arm of every repository is then the same bytes, and a rerun reproduces the measurement. A repository that is not under git falls back to a copy of the working tree, which skips `.git`, `node_modules`, `dist`, `build`, `.next` and `target`.

**`no-docs` removes every document.** The rule is the file name: anything ending in `.md` or `.mdx` is deleted, at any depth.

**`no-entry` removes the root documents an agent loads before it reads anything else.** `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules` and the root `README.md`, at the root only. The root README belongs in this arm because the band model treats it as always loaded, and an arm that kept it would not have removed the always-loaded guidance it is meant to remove.

Each arm gets its own directory, and every probe of that arm runs in a session created in the arm under test. The three arms of one pilot never share a directory, and the session for a probe is removed when the probe ends.

## The probe suite

A suite is a JSON file with the schema `aee-probes/v1`. It holds a repository name and a list of probes. `aee pilot` writes the suite it used to `aee-probes.json`, so a run can be repeated exactly.

Each probe carries:

| Field               | What it holds                                                                |
| ------------------- | ---------------------------------------------------------------------------- |
| `id`                | The probe identifier                                                         |
| `kind`              | One of `navigation`, `entry-point`, `command`, `convention`, `cross-surface` |
| `surface`           | The area of the repository the probe is about                                |
| `prompt`            | The instruction handed to the agent                                          |
| `gold`              | The requirements the answer has to meet                                      |
| `forbiddenEntities` | Entities that mean the agent believed something false                        |
| `requiredReads`     | The files the agent must read                                                |
| `maxTurns`          | The turn budget                                                              |
| `origin`            | `derived` or `seeded`                                                        |

A gold requirement is satisfied when every entity in `all` appears, and at least one entity in `any` appears where `any` is set. The alternatives are part of the gold: the right answer to "how do you run the tests" is `pnpm test`, `pnpm run test` or `make test`, and a grader that accepts only one of them measures the wording of the answer rather than the understanding behind it.

### Derived probes

Derived probes come from the code and the configuration, never from the documentation. `deriveProbes` in `packages/probe/src/generate.ts` builds them.

- A command probe asks how the tests, the build or the linter are run. The gold is the script name, Makefile target, just recipe or turbo task the repository declares, together with the accepted spellings of it.
- An entry point probe asks which file is the entry point of a surface. The gold is the file, found by searching the surface for a known entry file name, shallowest match first.

A derived probe exists because a probe whose answer lives in the documentation would grade the documentation against itself. A derived probe can be answered from the code, so it measures the agent's navigation, and it stays valid when the documentation is removed.

### Seeded probes

Seeded probes are written by a person. They ask things only the documentation answers: which document an agent must read before it changes anything, which files are generated, which two environment variables must stay separate.

The gold entities of a seeded probe are still verified in the code. A seeded probe names `types.gen.ts` because a generator in the repository produces that file, not because a document claims it. When the documentation is wrong, the seeded probe fails, and the failure is the finding.

## The suite metrics

`computeSuiteMetrics` folds the outcomes of a suite into eleven numbers.

| Metric               | What it measures                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `successRate`        | The share of probes the agent answered correctly                                                                          |
| `t50Median`          | The median step at which half the requirements were met                                                                   |
| `t90Median`          | The median step at which ninety percent were met                                                                          |
| `meanGuidanceTokens` | The tokens spent after the baseline context. The code takes the median of the per-probe figures; the field name says mean |
| `coverage`           | The share of surfaces with at least one successful probe                                                                  |
| `oracleGap`          | The steps taken divided by the steps the probe needs                                                                      |
| `guidanceLeverage`   | The requirements met per documentation file read                                                                          |
| `tripRate`           | Trips per probe                                                                                                           |
| `sawButDidNotUse`    | The gap between the read curve and the stated curve: guidance the agent read and did not act on                           |
| `unverified`         | Runs excluded because they could not be shown to have measured the target repository                                      |
| `variance`           | Per-probe spread of success, T50 and trips across repeats, or null when nothing repeated                                  |

A run that measured the wrong repository is not a low score. It is not a measurement, so it is dropped from the metrics and counted in `unverified`. Counting it would turn a fault in the harness into a finding about the repository.

The figure to watch is the requirements met per documentation file read. A value near zero means the agent read the documentation and got nothing from it.

## The contribution report

The pilot reports what the documentation bought as a difference between arms. Each measure is a difference in success rate.

| Measure     | Definition                 | Reads as                                  |
| ----------- | -------------------------- | ----------------------------------------- |
| `entryFile` | `full` minus `no-entry`    | What the root entry document bought       |
| `otherDocs` | `no-entry` minus `no-docs` | What the rest of the documentation bought |
| `allDocs`   | `full` minus `no-docs`     | What all of the documentation bought      |

A positive number means the documentation made the agent measurably better. A number near zero means the agent would have done as well with the documentation removed, whatever the score says.

These are contributions, not exposure weights. A contribution says what removing a document changed for one model; an exposure weight says how likely a task is to load it. The two are not interchangeable, and the pilot's arms only measure the first.

## Token accounting

Two token figures are reported for every probe, and they are reported separately on purpose.

| Figure           | What it is                                                                             | Who controls it                                                                             |
| ---------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `baselineTokens` | The context the agent starts with: the first step's input, output and reasoning tokens | Nobody in the repository. It carries the system prompt and the context the harness supplies |
| `guidanceTokens` | The tokens spent after the baseline, which is the rest of the trajectory               | The repository, through the size of its documents and how many of them the agent reads      |

A combined number hides the difference between a repository with a small baseline and a large guidance cost, and a repository with a large baseline and a small guidance cost. Those are different problems, and the second one is not the repository's fault.

## Running it

```sh
aee probe <repo> [--suite <file>] [--corpus <file>] [--repo-name <name>] [--model <id>] [--repeat <n>] [--json <file>] [--out <file>] [--record <dir>] [--limit <n>] [--timeout <ms>]
aee pilot <repo> [--suite <file>] [--corpus <file>] [--repo-name <name>] [--model <id>] [--repeat <n>] [--with-derived] [--json <file>] [--out <file>] [--record <dir>] [--limit <n>] [--timeout <ms>]
```

`probe` runs one suite once. `pilot` runs it once per arm and reports the contribution. Both write the suite they used, so a run can be repeated exactly. The default model is `openrouter/~deepseek/deepseek-flash-latest`.

The pilot report holds the numbers, not the trajectories. A trajectory carries the contents of every file the agent read, which is the whole repository.

## What the pilot cannot answer

- **One agent, one model.** The result is a property of this agent on this repository. A different agent reads different files.
- **One repository per run.** The command takes a single repository path. A study over a set of repositories is a loop over the command, and the tool does not compute the aggregate.
- **A corpus with repeats on one repository.** `probes/corpus.json` holds template probes across repositories, but only boop has repeated committed runs. The per-probe spread of the other repositories is unmeasured, and `probes/variance.json` says so.
- **Documentation as a whole.** The arms differ in what documentation is present, so the result says the documentation bought something. It cannot attribute the difference to a document.

## The band weights are policy, not pilot outputs

The band weights in `packages/core/src/score.ts` are policy values, each with its reason in the report:

```text
BAND_WEIGHTS.surface = 0.40  (policy)
BAND_WEIGHTS.active  = 0.25  (policy)
BAND_WEIGHTS.archive = 0.05  (policy)
```

The pilot that runs today measures the contribution of the documentation as a whole. It cannot replace these weights. An arm removes documentation, and the difference between arms is a contribution, conditional on the model; a weight is the probability that a task loads a document in the band. Per-band ablation arms would produce five more model-dependent contributions, not five load probabilities.

The estimator that would measure a load probability is `P(document loaded | band, task kind, surface touched)`, counted over the files read per turn in recorded trajectories (#44) with bootstrap intervals. It needs a trajectory corpus that is not committed yet. Until one exists, the weights stay policy, and the report names the estimator without promising that the pilot will replace them.

The score from a scan is therefore a statement about the documentation, weighted by an estimate of exposure. It is not a measurement of how an agent behaves on that documentation.

The same holds for the three checks that gate readiness level 5. `probe-coverage`, `probe-success` and `trip-rate` have identifiers and gate definitions, but the scorecard does not consume a probe result, so level 5 is still never granted and the report still names the three gates as not evaluated in this tier. The comprehension pillar stays excluded from the composite for the same reason.

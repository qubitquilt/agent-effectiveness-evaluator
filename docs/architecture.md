# Architecture

The tool is a pipeline with one reading of the filesystem and one place where a score is computed. The static tier scans a repository and scores its documentation. The agent tier runs an agent against the same repository and measures what it did. This file describes the package layout, the data flow, the report and baseline schemas, the command surface, and the design decisions behind them.

## Package layout

| Package                    | Owns                                                                                                       | Depends on                         | Why it is separate                                                                                                                                                                                                                                                           |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`            | Types, score maths, the Tier 2 driver contract                                                             | nothing                            | The vocabulary every other package speaks, and the arithmetic that turns check results into a score and a level. It touches no filesystem and no Node API that a browser could not run, so the rules can be read, tested, and reused without pulling in a repository reader. |
| `packages/discover`        | The repository model: surfaces, services, commands, configuration variables, documents, the name index     | `core`                             | Everything downstream reads the model rather than the filesystem. A check never walks a repository a second time with a different set of rules.                                                                                                                              |
| `packages/static`          | The analyzers, and the path, command, and link grammars                                                    | `core`, `discover`                 | The grammars are the part that has to be corrected most often, and each correction is a false positive that was measured. Keeping them apart from the model means a grammar fix does not touch the walk.                                                                     |
| `packages/report`          | Scorecard assembly and rendering                                                                           | `core`, `discover`, `static`       | The report is a contract with a schema version of its own. It can change without changing the analysis, and the analysis can change without changing what a reader sees first.                                                                                               |
| `packages/probe`           | The probe schema, the derived probe generators, the suite metrics, and the suite runner                    | `core`, `discover`                 | A probe is a contract with a schema of its own, and the metrics are the numbers the score would eventually read. Keeping the package apart from the static tier means the tier that runs on every repository stays free of a model, an API key, and a network call.          |
| `packages/driver-opencode` | The agent adapter: OpenCode, through the OpenCode SDK, as a source of trajectories                         | `core`, the OpenCode SDK           | The adapter is the package that gets swapped for another agent. It depends on `core` alone among the packages of this repository, so a second adapter does not drag the probe tier or the pilot along with it.                                                               |
| `packages/pilot`           | The experiment: the three documentation arms, the materialisation of each arm, and the contribution report | `core`, `probe`, `driver-opencode` | The pilot is an experiment over a repository rather than an analysis of it. It sits above the tier it drives, and it owns the arms, so the definition of an arm cannot drift from the way an arm is built.                                                                   |
| `packages/decisions`       | The decision client, the deterministic baseline, the measurement, and the router                           | `core`, `discover`                 | The decision tier needs a model and an API key, so it sits beside the static tier rather than inside it. It also needs a deterministic opponent: the baseline is the part that has to be right, and it belongs next to the question it answers.                              |
| `packages/cli`             | The command line surface                                                                                   | all of the above                   | The only package that knows about argument parsing and files on disk.                                                                                                                                                                                                        |
| `evals`                    | The fixture suite and the thresholds                                                                       | all of the above                   | The harness is a consumer of the same code path the CLI runs, so the number a human reads in a terminal and the number CI enforces are the same number.                                                                                                                      |

The dependency direction is one way. `core` knows nothing. `discover` knows `core`. `static` knows `core` and `discover`. `report` knows the first three. `probe` knows `core` and `discover`. `driver-opencode` knows `core` and the OpenCode SDK, and nothing else of this repository. `pilot` knows `core`, `probe` and `driver-opencode`. `decisions` knows `core` and `discover`. The CLI and the eval harness sit on top of all of them. Nothing in `core` imports a filesystem call, and nothing below `report` knows the report format.

The three agent-tier packages sit beside the static tier rather than inside it. A scan runs without a model, an API key, a network call, or a running agent, so a repository is measured the same way whether or not the agent tier is used.

## Data flow

```text
repository path
  -> buildModel(root)                  packages/discover/src/model.ts
  -> RepoModel
  -> runStaticAnalysis(repo, thresholds)   packages/static/src/checks.ts
  -> { checks, findings, coverage }
  -> buildScorecard({ repo, analysis, thresholds, ... })   packages/report/src/scorecard.ts
  -> Scorecard
  -> renderMarkdown(scorecard)         packages/report/src/markdown.ts
  -> report text
```

**Step 1, the model.** `buildModel` walks the repository once with `walkFiles`, which returns the files in sorted order and skips build output, dependency trees, VCS data, and nested checkouts. The walk collects documents (Markdown and MDX, skipping the vendored tool prefixes and the test data directories), package surfaces and their scripts, Makefile targets, justfile recipes, turbo tasks, compose services, Dockerfiles, environment example files, and the root agent entry files. A second pass reads the code files to find the configuration variables, skipping the ambient ones and the reads inside test files. The model ends with the inventories, a basename index for the path resolver, and the concatenated documentation text used by the cross-document checks.

The root path is resolved once, at the start of the model, and every comparison in the model and the analyzers uses that absolute path. A relative path in a report is computed from it at the end.

**Step 2, the analysis.** `runStaticAnalysis` walks the model's documents and extracts links, path claims, and command claims. A compound command line is split into its segments, so `cd repo && pnpm run build` is two claims and each one is verified on its own. The analysis then evaluates the 18 checks in a fixed order: the link and anchor checks, the path checks, the command checks, the entry file checks, the configuration check, the actionability checks, and the coverage checks. Each check produces one `CheckResult` with its findings.

**Step 3, the scorecard.** `buildScorecard` merges the static checks with any extra checks a later tier supplies, computes the pillar scores and the composite, computes the blockers, computes the gated level, builds the calibration block and overwrites its sensitivity figure with the measured one, counts the coverage, lists the pillars that were not measured, and computes the input digest.

**Step 4, the rendering.** `renderMarkdown` prints the verdict, then the checks that block the next level, then the pillars, then the checks, then the findings, then the coverage, then what was not measured, then the calibration block, then the thresholds, and then what the decision and claim tiers measured when they were merged in. The findings section lists the failing checks only; the JSON scorecard carries every finding, including the ones on a passing check. The order is deliberate: the verdict, then what blocks it, then the evidence. Nothing that does not change a decision appears above the blocking list.

### The decision tier flow

The decision tier is a third pipeline over the same model. It asks a model a question about one configuration variable at a time, and it produces an artifact the scorecard reads.

```text
repository path
  -> buildModel(root)                    packages/discover/src/model.ts
  -> RepoModel
  -> configVariables(repo)               packages/cli/src/decide.ts
  -> one question per variable, with the evidence of that variable
  -> a decision report                   packages/decisions/src/types.ts
  -> decisionChecksFromReport(report, repo)   packages/report/src/decisions.ts
  -> the env-required-documented check
  -> merged into the scorecard
```

The artifact is read, not recomputed, so a scan is reproducible and a decision costs money once. The artifact carries the verdicts, the answerer, and how the answerer was chosen, because a verdict without an answerer is not a measurement.

The claim tier flow is the same shape with a different artifact. `aee claims` extracts the documented claims, the deterministic baseline compares each documented default with the value the code uses, and the verdicts are written under their own schema (`aee-claims/v1`), never in the config-requirement shape. `claimChecksFromReport` merges the contradicted defaults into the `env-defaults-accurate` check. The baseline answers the default decision, so the flow costs nothing per repository.

The optional claim is the one place where the two tiers meet on the claim path. A document that calls a variable optional is checked against the config-requirement decision, which already says whether the code can run without it, so `claimChecksFromReport` takes the merged decision evidence as well and fills `env-optional-accurate`. The check is not applicable when no decision report was merged: the claim artifact alone records what the documents claim, not whether the code agrees. The optional claim's own baseline was measured on the labelled set and was wrong on both cases it called required, which is why it does not gate.

### The agent tier flow

The agent tier is a second pipeline over the same model. It reads the repository, it runs an agent, and it produces numbers rather than a scorecard.

```text
repository path
  -> buildModel(root)                    packages/discover/src/model.ts
  -> RepoModel
  -> deriveProbes(repo)                  packages/probe/src/generate.ts
  -> ProbeSuite
  -> prepareArm(root, arm, workDir)      packages/pilot/src/arms.ts
  -> arm working directory
  -> OpenCodeDriver.run(probe, { cwd })  packages/driver-opencode/src/index.ts
  -> raw OpenCode event stream
  -> parseTrajectory(events, options)     packages/driver-opencode/src/parse.ts
  -> Trajectory
  -> scoreTrajectory(probe, trajectory)  packages/probe/src/metrics.ts
  -> ProbeOutcome
  -> computeSuiteMetrics(outcomes)       packages/probe/src/metrics.ts
  -> SuiteMetrics
  -> runPilot(...)                       packages/pilot/src/run.ts
  -> contribution report
```

**Step 1, the model and the probes.** `buildModel` produces the same `RepoModel` the static tier reads. `deriveProbes` turns it into probes whose gold answers come from the code and the configuration, never from the documentation.

**Step 2, the arms.** `prepareArm` writes the repository into a directory of its own for each arm, using the committed tree so every arm is the same bytes. The `no-entry` arm drops the root agent entry files, and the `no-docs` arm drops every Markdown file.

**Step 3, the run.** The driver runs OpenCode inside the measuring process, through the OpenCode SDK, against a database of its own. It checks that the agent is in the directory under test, and runs the probe. The event stream the server publishes is parsed into a trajectory. The parser is pure, so it is tested against a recorded stream without running an agent.

**Step 4, the metrics.** Each trajectory is scored against its probe, and the outcomes are folded into the suite metrics. A run that cannot be shown to have measured the target repository is excluded from the metrics and counted, because a harness fault is not a finding about the repository.

**Step 5, the contribution.** The pilot runs the whole suite once per arm and reports the difference between the arms. The difference is what the documentation bought.

### The input digest

The digest is a SHA-256 over the documentation text, the inventories, the thresholds, and the tool version, truncated to 32 hex characters. It excludes timestamps and file modification times on purpose.

The same repository content must produce the same score, and the digest is how a reader checks that claim. The evaluation suite makes the same claim from the other side: it scans every fixture three times and fails on any score spread, with a permitted spread of zero.

## The report schema

The scorecard carries the schema identifier `aee-report/v1`.

| Field               | Type              | Meaning                                                                                                                                                                                                 |
| ------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema`            | `"aee-report/v1"` | The format version.                                                                                                                                                                                     |
| `repo`              | `RepoSummary`     | Root path, name, and the counts of files, documents, surfaces, services, commands, and configuration variables.                                                                                         |
| `inputDigest`       | string            | The digest described above.                                                                                                                                                                             |
| `score`             | number            | The composite score, an integer from 0 to 100.                                                                                                                                                          |
| `level`             | 1 to 5            | The gated readiness level.                                                                                                                                                                              |
| `levelName`         | string            | The name of that level.                                                                                                                                                                                 |
| `blockingNextLevel` | `CheckId[]`       | The checks that stand between this repository and the next level.                                                                                                                                       |
| `blockers`          | `CheckId[]`       | The checks that make the repository unfit for agentic work as it stands.                                                                                                                                |
| `pillars`           | `PillarScore[]`   | One entry per pillar: the score, the weight, the number of applicable checks, the number that passed, and a note when the pillar was not measured.                                                      |
| `checks`            | `CheckResult[]`   | Every check that ran, with its result, detail, and findings.                                                                                                                                            |
| `findings`          | `Finding[]`       | Every finding the scan produced, including the ones on a passing check.                                                                                                                                 |
| `notMeasured`       | objects           | The pillars and checks that were not measured, each with a reason.                                                                                                                                      |
| `coverage`          | `CoverageStats`   | What was actually examined: files, documents, links, anchors, path claims, commands, configuration variables, services, packages, checks applied, and the findings per band.                            |
| `thresholds`        | `ThresholdSet`    | The thresholds in force, with a provenance string per threshold.                                                                                                                                        |
| `calibration`       | `CalibrationInfo` | The calibration set and size, the basis of every band weight (policy with a reason, or measured with provenance), the estimator that would measure load probability, and the weight sensitivity points. |

One field carries a known gap. `RepoSummary.commands` reads `RepoModel.counts.commands`, which is initialised to zero and never updated, so it always reports zero. The real number of commands is in `coverage.commands`.

## The baseline schema

The baseline is a smaller file, with the schema identifier `aee-baseline/v1`. It holds the repository name, the input digest, the score, the level, the blockers, and the pillar scores. The digest travels with it so a diff can tell a content change from a tool change. It also holds `evidence`: the identity of the artifacts the baseline was built from (the probe models and repeat count, and the decision model, answerer, and routing, or `null` per tier). A diff whose scan was built from different evidence is refused rather than compared, so a measurement change is never reported as a repository change. Baselines written before `evidence` was recorded are read as built with no probe or decision evidence.

## The command surface

| Command       | Arguments                                                                                                                                | Behaviour                                                                                                                                                                                                                                                                                                                                                            | Exit code                                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `scan`        | `<repo> [--json <file>] [--md <file>] [--quiet] [--probe <file>] [--decisions <file>]`                                                   | Scans the repository, writes the scorecard and optionally the Markdown report, and prints the Markdown unless `--quiet` is set. With `--quiet` it prints the name, the score, and the level. `--probe` merges a pilot report and `--decisions` merges a decision report.                                                                                             | 0                                                                                                            |
| `report`      | `<report.json> [--md <file>]`                                                                                                            | Re-renders a stored scorecard as Markdown. Useful for re-rendering after a change to the report format.                                                                                                                                                                                                                                                              | 0                                                                                                            |
| `diff`        | `<repo> [--baseline <file>] [--probe <file>] [--decisions <file>]`                                                                       | Scans and compares against the baseline, reading the same `--probe` and `--decisions` artifacts `baseline` records in its evidence. Prints the previous score, the current score, the delta, the level change, the pillar deltas, any pillars not comparable between the two scans, and the new blockers. Refuses when the evidence set differs from the baseline's. | 1 when the score dropped, a new blocker appeared, or the comparison was refused, otherwise 0                 |
| `baseline`    | `<repo> [--out <file>] [--probe <file>] [--decisions <file>]`                                                                            | Writes the baseline file, including the evidence it was built from. The default path is `aee-baseline.json` in the repository root.                                                                                                                                                                                                                                  | 0                                                                                                            |
| `probe`       | `<repo> [--suite <file>] [--model <id>] [--json <file>] [--out <file>] [--record <dir>] [--limit <n>] [--timeout <ms>]`                  | Runs a probe suite once against the repository and writes the metrics, the outcome of every probe, and the suite it used. The default report path is `aee-probe-report.json`.                                                                                                                                                                                        | 1 when the suite holds no probes, otherwise 0                                                                |
| `pilot`       | `<repo> [--suite <file>] [--model <id>] [--with-derived] [--json <file>] [--out <file>] [--record <dir>] [--limit <n>] [--timeout <ms>]` | Runs the suite once per documentation arm and reports what the documentation bought. The default report path is `aee-pilot-report.json`.                                                                                                                                                                                                                             | 1 when the suite holds no probes, otherwise 0                                                                |
| `replay`      | `<repo> --recording <path> [--manifest <file>] [--suite <file>] [--against <file>] [--json <file>] [--limit <n>]`                        | Verifies each recording against its manifest, re-parses and re-scores it with no model, and compares the result with the recorded observation and, with `--against`, a live probe report. Prints every difference with its measured reason; writes the replay report with `--json`.                                                                                  | 1 when nothing could be replayed, a recording was refused, or an unexplained difference remains, otherwise 0 |
| `decide`      | `<repo> [--json <file>] [--out <file>] [--labels <file>] [--repo <name=path>] [--model <id>] [--limit <n>]`                              | Decides which configuration variables the code cannot run without, and writes the decision report. With `--labels` the labelled set is measured first and the router picks the answerer.                                                                                                                                                                             | 0                                                                                                            |
| `decide-eval` | `--labels <file> --repo <name=path> [--split <name>] [--model <id>]`                                                                     | Measures the decision model against the deterministic baseline on a labelled set, and writes the evaluation report.                                                                                                                                                                                                                                                  | 0                                                                                                            |
| `eval`        | `[--fixtures <dir>]`                                                                                                                     | Runs the fixture suite. The default fixture directory is `evals/fixtures`.                                                                                                                                                                                                                                                                                           | 0 when the suite passes, otherwise 1                                                                         |

`--help` prints the usage and exits 0. No arguments prints the usage and exits 1. An unknown command prints the usage on stderr and exits 1.

The `diff` exit code is the one worth wiring into a pull request check. It answers one question: did this change make the repository harder for an agent?

## The evaluation harness

`evals/src/suite.ts` runs a fixture directory that holds a synthetic repository and a `gold.json` file. The gold file names the expected result for each check (`pass`, `fail`, or `n/a`), the findings the scan must produce, the findings it must never produce, and optionally an expected score.

The harness computes four things per fixture.

| Measure            | Definition                                                                                      | Threshold         |
| ------------------ | ----------------------------------------------------------------------------------------------- | ----------------- |
| Recall             | The share of expected findings the scan produced, counting only findings that are not cosmetic. | At least 0.90     |
| Precision          | The share of reported findings that were expected.                                              | At least 0.85     |
| Score deviation    | The distance between the score and the expected score.                                          | At most 12 points |
| Determinism spread | The difference between the highest and lowest score across three repeated scans.                | 0                 |

The fixture thresholds are permissive on purpose: a fixture asserts what the tool must find, not what it must never mention. The forbidden-findings list is the exception, and it is where the false positive rules are pinned down. The `no-false-positives` fixture holds a glob, a URL route, an absolute path, a package name, a bracketed route, a placeholder, a bare extension, a repeated name, and two commands in non-shell code fences at once, so a change to either grammar that lets one through fails the suite.

## Design decisions

### Findings are aggregated by root cause, not emitted per instance

A finding is a root cause. Forty undocumented configuration variables are one finding about a missing document, not forty findings about forty variables. An agent trips once, on the missing document.

The code carries this in two places. `makeCheck` in `packages/static/src/checks.ts` produces one `CheckResult` per check id per repository, and keeps the individual instances in the `findings` array beside it. The rate checks go further and turn counts into densities: `path-missing-rate` and `path-ambiguous-rate` divide by the total number of path claims, so the score tracks how far the documentation has drifted from the tree rather than how much text the repository contains.

The reason is a scoring decision, not a tidiness one. A score that counted instances would rank a repository with one broken document in a large tree below a repository with the same defect in a small tree. That is the wrong signal: what matters is the probability that the agent hits the defect, not how many places the defect appears.

Three checks have no single file to point at, because they are about the repository as a whole: `env-documented`, `service-documented`, and `surface-documented`. They report counts in the detail string instead of a file and a line.

### The score is renormalised over the pillars that were measured

An unmeasured pillar is missing evidence, not a defect. `computeScore` excludes a pillar with no applicable check from the composite and renormalises the weights that remain, then names the exclusion in `notMeasured` so the report says what it did not measure.

The alternative is worse in a specific way. Counting an unmeasured pillar as zero makes the score a statement about the tool's coverage rather than about the repository. Every repository that has not run the agent tier would look worse than every repository that has, and improving the score would mean measuring more rather than fixing more. The exclusion keeps the number a statement about the evidence that exists.

In practice the divisor is 0.90, because the comprehension pillar carries a weight of 0.10 and has no checks in Tier 0. The pillar still appears in the report with the note "no checks defined", so the reader can see the gap.

### A gate that was never evaluated blocks its level

`computeLevel` grants the highest level whose gates all cleared. A gate the tool did not measure is not a cleared gate, so a required check that is absent from the check list blocks the level it belongs to. A gate that is present but not applicable does not block, because a repository without services does not have a service documentation defect.

The rule is what keeps a score honest across tiers. Tier 0 cannot reach level 5, because `probe-coverage`, `probe-success`, and `trip-rate` gate it and have no implementation. The report names them in the blocking list with the note "not evaluated in this tier", so a reader can see that the level was not granted because the tool did not measure it, not because the repository failed.

The mirror of this rule is in the scoring: a pillar that was not measured is excluded from the composite, and the report names it under "Not measured".

### A decision model is gated behind an evaluation against the deterministic baseline

The current model is additive. Each check contributes its band weight when it passes and nothing when it fails, the pillar weights are fixed policy, and the composite is a weighted mean. That model is explainable: every point of the score traces to a named check and a named band.

A decision model makes the cost of a defect depend on the state that produced it. Under that model a wrong path in an always-loaded document costs more in a repository that is otherwise strong than in one that is already broken, which is closer to how an agent actually fails: a small error in a well-organised repository propagates further than the same error in a broken one.

That model is gated. The gate is an evaluation against the deterministic baseline, which is the current model plus the fixture suite. The candidate model has to reproduce the decisions the current model makes on every fixture, and it must not move any fixture's expected outcome. If it cannot clear that gate, it does not ship. The reason for the gate is that the current model is reproducible and the candidate is not yet, and a scoring change that cannot be shown to preserve the existing decisions is a silent change of what the score means.

The tier ships. `packages/decisions` holds the client, the baseline, the measurement and the router, and the measurement is in [decision-tier.md](decision-tier.md). The router is what the gate became: the decision model answers only when it measurably beats the deterministic baseline on a labelled set, and the artifact records who answered and how that was decided. A decision report that does not say who answered is not a measurement.

The tier reaches the scorecard through one check, `env-required-documented`. The static tier counts the configuration variables and says how many are undocumented; the decision tier says which of them the code cannot run without. The check is the difference between the two numbers, and it names the variables and the files that read them, which the static check cannot do because it cannot tell a required variable from an optional one.

### The decision tier is measured on a split the model has not seen

The labelled set has three splits, and the split field says what each case is for. The development split is the one the evidence rules were written against. The held-out split is the one the model had already been run on. The fresh split is the one from repositories the model had never seen, and it is the only figure that was measured once on untouched code.

A label that changed after the model had already answered the case is marked in the labelled file, named in the evaluation report, and listed in the doc with what it was and what it is. The rule is in `AGENTS.md`: a label is set by reading every site of the thing, not the first file, and a guess is not a measurement.

### The driver contract ships with its first adapter

`packages/core/src/driver.ts` defines the shape a trajectory has to have so the scoring code can read one: `ProbeTask`, `GoldRequirement`, `Trajectory`, `TrajectoryTurn`, `ToolCall`, `DriverOptions`, and `AgentDriver`, plus the curve maths, the trip detection, the wasted-read attribution, and the token accounting.

The contract shipped before the adapter, and that order mattered. The maths that reads a trajectory already existed, and it reads a specific shape. Writing the contract first means an adapter is an adapter, not a refactor of the scoring code. Designing the shape when the first adapter was built would have let the adapter dictate a shape that the maths then had to be bent to fit.

The second reason was to keep the static tier clean. No network calls, no API keys, no rate limits, no nondeterminism in the tier that most runs use. The driver contract is a file of types and pure functions over them.

The first adapter is `packages/driver-opencode`. It runs OpenCode through the OpenCode SDK and reads the event stream the server publishes. AEE does not reimplement an agent loop, and it does not ask the model to describe what it did. The measurement is of the agent that actually ran.

The driver options carry the API key as a field. It is an OpenRouter key, and the contract says it is never logged and never written to the repository.

### The measurement owns its database

The OpenCode CLI keeps its sessions in a database under the user's data directory, and a probe is a session. A measurement that wrote to that database left one single prompt session behind for every probe it ran, and the user's session list filled with runs that were never a conversation.

The driver runs the server through the OpenCode SDK, inside the measuring process, against a database of its own. `createMeasurementHost` in `packages/driver-opencode/src/host.ts` points the server at that database, and every session is removed when its probe ends. The user's database is not opened for writing, and the credential store is still read, because the agent under measurement is the agent the user runs.

Two more things are pinned with it. The model catalog is read from the user's cache, because a server without the catalog has no route to any model and every run fails with `provider.no-route`. The configuration directory is the user's own, because the model defaults and the permissions live there.

### The session environment is stripped

A session that runs inside another agent carries that agent's configuration and its project directory. A measurement run that inherits them runs the agent under measurement in the wrong directory and records the wrong repository.

`scrubSessionEnvironment` in `packages/driver-opencode/src/host.ts` removes the session bindings for as long as the server is alive: the `OPENCHAMBER_*` variables, the `OPENCODE_*` session identifiers, the database override, and the inline configuration. The variables are put back when the server closes, because the process they run in belongs to somebody else and the run is not its owner.

### The location of the session is the directory

The session is created in the directory under test, so the run starts there. The OpenCode CLI used to take the directory as a trailing argument, and in the current CLI that argument is part of the message, which told the agent where to look before it had looked.

The driver creates one session per probe, in the directory the probe is about. The three arms of a pilot are three directories, and the sessions are created in the arm under test.

### A run records the working directory of its first tool call

The shell tool names the directory it ran in, and when the agent did not name one the tool ran in the directory of the session. The first tool call that names a directory is the proof of which repository the run measured. An agent that wanders outside the target later is making a choice, and the choice is part of what is being measured, so only the first call counts.

The result lands on the trajectory as `rootVerified` and `firstWorkdir`. A run that cannot be shown to have measured the target is excluded from the suite metrics and counted in `unverified`, because a harness fault is not a finding about the repository.

### Surfaces are detected beyond package.json

The repository model found surfaces through `package.json` alone. A repository that ships only Go, Rust, Python, Maven, Gradle, or Helm was invisible to it, and a probe that never reaches those directories reports coverage it does not have.

`SURFACE_MANIFESTS` in `packages/discover/src/model.ts` now marks a directory as a surface when it holds a `go.mod`, a `Cargo.toml`, a `pyproject.toml`, a `setup.py`, a `pom.xml`, a `build.gradle`, or a `Chart.yaml`. The manifest decides that a directory is a surface of its own. The scripts, targets, and recipes still come from the files that declare them.

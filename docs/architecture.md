# Architecture

The tool is a pipeline with one reading of the filesystem and one place where a score is computed. This file describes the package layout, the data flow, the report and baseline schemas, the command surface, and the design decisions behind them.

## Package layout

| Package             | Owns                                                                                                   | Depends on                   | Why it is separate                                                                                                                                                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------ | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`     | Types, score maths, the Tier 2 driver contract                                                         | nothing                      | The vocabulary every other package speaks, and the arithmetic that turns check results into a score and a level. It touches no filesystem and no Node API that a browser could not run, so the rules can be read, tested, and reused without pulling in a repository reader. |
| `packages/discover` | The repository model: surfaces, services, commands, configuration variables, documents, the name index | `core`                       | Everything downstream reads the model rather than the filesystem. A check never walks a repository a second time with a different set of rules.                                                                                                                              |
| `packages/static`   | The analyzers, and the path, command, and link grammars                                                | `core`, `discover`           | The grammars are the part that has to be corrected most often, and each correction is a false positive that was measured. Keeping them apart from the model means a grammar fix does not touch the walk.                                                                     |
| `packages/report`   | Scorecard assembly and rendering                                                                       | `core`, `discover`, `static` | The report is a contract with a schema version of its own. It can change without changing the analysis, and the analysis can change without changing what a reader sees first.                                                                                               |
| `packages/cli`      | The command line surface                                                                               | all of the above             | The only package that knows about argument parsing and files on disk.                                                                                                                                                                                                        |
| `evals`             | The fixture suite and the thresholds                                                                   | all of the above             | The harness is a consumer of the same code path the CLI runs, so the number a human reads in a terminal and the number CI enforces are the same number.                                                                                                                      |

The dependency direction is one way: `core` knows nothing, `discover` knows `core`, `static` knows both, `report` knows the first three, and the CLI and the eval harness sit on top. Nothing in `core` imports a filesystem call, and nothing below `report` knows the report format.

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

**Step 4, the rendering.** `renderMarkdown` prints the verdict, then the checks that block the next level, then the pillars, then the checks, then the findings, then the coverage, then what was not measured, then the calibration block, then the thresholds. The findings section lists the failing checks only; the JSON scorecard carries every finding, including the ones on a passing check. The order is deliberate: the verdict, then what blocks it, then the evidence. Nothing that does not change a decision appears above the blocking list.

### The input digest

The digest is a SHA-256 over the documentation text, the inventories, the thresholds, and the tool version, truncated to 32 hex characters. It excludes timestamps and file modification times on purpose.

The same repository content must produce the same score, and the digest is how a reader checks that claim. The evaluation suite makes the same claim from the other side: it scans every fixture three times and fails on any score spread, with a permitted spread of zero.

## The report schema

The scorecard carries the schema identifier `aee-report/v1`.

| Field               | Type              | Meaning                                                                                                                                                                      |
| ------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema`            | `"aee-report/v1"` | The format version.                                                                                                                                                          |
| `repo`              | `RepoSummary`     | Root path, name, and the counts of files, documents, surfaces, services, commands, and configuration variables.                                                              |
| `inputDigest`       | string            | The digest described above.                                                                                                                                                  |
| `score`             | number            | The composite score, an integer from 0 to 100.                                                                                                                               |
| `level`             | 1 to 5            | The gated readiness level.                                                                                                                                                   |
| `levelName`         | string            | The name of that level.                                                                                                                                                      |
| `blockingNextLevel` | `CheckId[]`       | The checks that stand between this repository and the next level.                                                                                                            |
| `blockers`          | `CheckId[]`       | The checks that make the repository unfit for agentic work as it stands.                                                                                                     |
| `pillars`           | `PillarScore[]`   | One entry per pillar: the score, the weight, the number of applicable checks, the number that passed, and a note when the pillar was not measured.                           |
| `checks`            | `CheckResult[]`   | Every check that ran, with its result, detail, and findings.                                                                                                                 |
| `findings`          | `Finding[]`       | Every finding the scan produced, including the ones on a passing check.                                                                                                      |
| `notMeasured`       | objects           | The pillars and checks that were not measured, each with a reason.                                                                                                           |
| `coverage`          | `CoverageStats`   | What was actually examined: files, documents, links, anchors, path claims, commands, configuration variables, services, packages, checks applied, and the findings per band. |
| `thresholds`        | `ThresholdSet`    | The thresholds in force, with a provenance string per threshold.                                                                                                             |
| `calibration`       | `CalibrationInfo` | The calibration set and size, the priors with the experiment that replaces each one, and the weight sensitivity points.                                                      |

One field carries a known gap. `RepoSummary.commands` reads `RepoModel.counts.commands`, which is initialised to zero and never updated, so it always reports zero. The real number of commands is in `coverage.commands`.

## The baseline schema

The baseline is a smaller file, with the schema identifier `aee-baseline/v1`. It holds the repository name, the input digest, the score, the level, the blockers, and the pillar scores. The digest travels with it so a diff can tell a content change from a tool change.

## The command surface

| Command    | Arguments                                        | Behaviour                                                                                                                                                                                    | Exit code                             |
| ---------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `scan`     | `<repo> [--json <file>] [--md <file>] [--quiet]` | Scans the repository, writes the scorecard and optionally the Markdown report, and prints the Markdown unless `--quiet` is set. With `--quiet` it prints the name, the score, and the level. | 0                                     |
| `report`   | `<report.json> [--md <file>]`                    | Re-renders a stored scorecard as Markdown. Useful for re-rendering after a change to the report format.                                                                                      | 0                                     |
| `diff`     | `<repo> [--baseline <file>]`                     | Scans and compares against the baseline. Prints the previous score, the current score, the delta, the level change, the pillar deltas, and the new blockers.                                 | 1 when the score dropped, otherwise 0 |
| `baseline` | `<repo> [--out <file>]`                          | Writes the baseline file. The default path is `aee-baseline.json` in the repository root.                                                                                                    | 0                                     |
| `eval`     | `[--fixtures <dir>]`                             | Runs the fixture suite. The default fixture directory is `evals/fixtures`.                                                                                                                   | 0 when the suite passes, otherwise 1  |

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

### A decision model is planned for Tier 1, and is gated behind an evaluation against the deterministic baseline

The current model is additive. Each check contributes its band weight when it passes and nothing when it fails, the pillar weights are fixed policy, and the composite is a weighted mean. That model is explainable: every point of the score traces to a named check and a named band.

A decision model makes the cost of a defect depend on the state that produced it. Under that model a wrong path in an always-loaded document costs more in a repository that is otherwise strong than in one that is already broken, which is closer to how an agent actually fails: a small error in a well-organised repository propagates further than the same error in a broken one.

That model is gated. The gate is an evaluation against the deterministic baseline, which is the current model plus the fixture suite. The candidate model has to reproduce the decisions the current model makes on every fixture, and it must not move any fixture's expected outcome. If it cannot clear that gate, it does not ship. The reason for the gate is that the current model is reproducible and the candidate is not yet, and a scoring change that cannot be shown to preserve the existing decisions is a silent change of what the score means.

No code implements a decision model. The tier is described in the root README as Tier 1, designed but not built. The name Jev does not appear in the source tree, and the specific formulation is not pinned down; what is pinned down is the gate.

### The AgentDriver interface ships unimplemented in v1

`packages/core/src/driver.ts` defines the shape a trajectory has to have so the scoring code can read one: `ProbeTask`, `Trajectory`, `TrajectoryTurn`, `DriverOptions`, and `AgentDriver`, plus the curve maths, the trip detection, and the wasted-read attribution.

The interface ships now for two reasons.

The first is that the consumer fixes the shape. The maths that reads a trajectory already exists, and it reads a specific shape. Writing the interface now means adding an agent adapter later is an adapter, not a refactor of the scoring code. Designing the shape when the first adapter is built would let the adapter dictate a shape that the maths then has to be bent to fit.

The second is that the static tier stays clean. No network calls, no API keys, no rate limits, no nondeterminism in the tier that most runs use. The driver contract is a file of types and pure functions over them.

The driver options carry the API key as a field. It is an OpenRouter key, and the contract says it is never logged and never written to the repository.

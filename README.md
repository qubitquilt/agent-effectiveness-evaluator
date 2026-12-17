# AEE, the agent effectiveness evaluator

AEE measures how much of a repository an AI agent can correctly understand,
how fast, and where it trips. It produces a readiness score, a gated readiness
level, and the specific lines of guidance that cause an agent to fail.

Most repositories have documentation. Far fewer have documentation an agent can
use. AEE tells the difference, and names the fix.

## What it measures

The unit of measurement is a **check result**: one boolean per check, with the
document band it examined attached. The bands carry the exposure weight, so the
same defect costs more when it sits in a document an agent loads on every task.

| Band      | Documents                                                | Weight |
| --------- | -------------------------------------------------------- | ------ |
| `always`  | `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, root `README.md`  | 1.00   |
| `repo`    | repository-wide facts: configuration, services, packages | 1.00   |
| `surface` | a surface `README.md`                                    | 0.40   |
| `active`  | other current documentation                              | 0.25   |
| `archive` | plans, ADRs, retros, audits                              | 0.05   |

Five pillars. The composite is a weighted pass rate over the pillars that were
actually measured, renormalised over their weights.

| Pillar        | Weight | What it asks                                       |
| ------------- | ------ | -------------------------------------------------- |
| Orientation   | 20%    | Can an agent find where to start?                  |
| Accuracy      | 35%    | Is the documentation true?                         |
| Actionability | 20%    | Can an agent do the work?                          |
| Coverage      | 15%    | Is everything described?                           |
| Comprehension | 10%    | Does the guidance land? (Tier 2, not measured yet) |

## The checks

| Check                    | What it catches                                                                 |
| ------------------------ | ------------------------------------------------------------------------------- |
| `entry-present`          | No document at the repository root for an agent to load                         |
| `agent-entry-file`       | No dedicated `AGENTS.md`, `CLAUDE.md`, or `GEMINI.md`                           |
| `entry-size`             | An entry file too small to be useful or too large to read                       |
| `entry-duplication`      | The same guidance under two names, where a fix to one silently misses the other |
| `entry-reachability`     | Load-bearing documents no agent can reach                                       |
| `link-integrity-always`  | Broken links in a document every task loads                                     |
| `link-anchor-always`     | Anchors that broke when a heading was renamed                                   |
| `path-missing-always`    | Documented paths that do not exist                                              |
| `command-claim-always`   | Documented commands that cannot run                                             |
| `path-missing-rate`      | Missing paths across the rest of the documentation                              |
| `path-ambiguous-rate`    | Paths that only resolve if the reader guesses the root                          |
| `env-documented`         | Configuration the code reads and nobody declares                                |
| `setup-commands-resolve` | Any unresolvable command anywhere in the documentation                          |
| `build-test-targets`     | No build target, or no test target                                              |
| `lint-command-declared`  | No lint or format target                                                        |
| `service-documented`     | A service nobody describes                                                      |
| `surface-documented`     | A package nobody describes                                                      |
| `assumption-register`    | No declared assumptions or known gaps                                           |

## Use it

```sh
pnpm install
pnpm build

node packages/cli/dist/index.js scan /path/to/repo --quiet
node packages/cli/dist/index.js scan /path/to/repo --md report.md --json report.json
node packages/cli/dist/index.js scan /path/to/repo --probe aee-pilot-report.json
node packages/cli/dist/index.js eval

node packages/cli/dist/index.js probe /path/to/repo --with-derived
node packages/cli/dist/index.js pilot /path/to/repo --with-derived
node packages/cli/dist/index.js decide /path/to/repo --json aee-decisions.json
node packages/cli/dist/index.js scan /path/to/repo --decisions aee-decisions.json
node packages/cli/dist/index.js claims /path/to/repo
node packages/cli/dist/index.js claims /path/to/repo --json aee-claims.json
node packages/cli/dist/index.js scan /path/to/repo --claims aee-claims.json
```

`scan` writes a scorecard. With `--probe` it merges a pilot report into it,
which fills the comprehension pillar with what an agent actually did. With
`--decisions` it merges a decision report, which names the configuration
variables the code cannot run without and that no document covers. With
`--claims` it merges a claim report, which names the documented defaults the
code contradicts. The claim report also carries variables a document calls
optional, and with a decision report merged too, one the code cannot run
without fills the `env-optional-accurate` check. `eval` runs the fixture suite and reports per
fixture recall, precision, and determinism. `probe` runs a suite of tasks with
known answers against a real agent and measures how many steps it took to
reach correct understanding. `pilot` runs that suite three times, once with
the documentation and twice without it, and reports what the documentation
bought. `decide` asks a model which configuration variables a repository
cannot run without, and writes the artifact that `scan` reads. `claims`
compares the documented defaults with the values the code uses, answered by
the deterministic baseline at no cost, and writes the artifact that
`scan --claims` reads.

## What it found on real repositories

Measured across 18 `qubitquilt` repositories on 2026-12-05:

- **SupaControl** documents `make test-backend` and `make test-controller` in
  both `CLAUDE.md` and `GEMINI.md`. The Makefile has neither target.
- **boop** lists seven review skill files in
  `apps/k8s/base/runner-config/README.md`. None of the seven exist.
- **boop** has five links to `#output-format`. The heading is
  `## Output format (what the model must emit)`, so every anchor is stale.
- **chore-tracker** documents `npm run test:watch` and `npm run test:coverage`.
  The package declares no `test` script at all.
- **SupaControl** keeps `CLAUDE.md` and `GEMINI.md` at 97 percent identical.

## Levels

A level is granted only when it and every level below it clear, so the report
names the next thing to fix instead of a number alone.

| Level | Name        | Gate                                                           |
| ----- | ----------- | -------------------------------------------------------------- |
| 1     | Oriented    | A root document exists                                         |
| 2     | Navigable   | Links and paths in always-loaded documents resolve             |
| 3     | Actionable  | Commands resolve, build and test targets exist                 |
| 4     | Complete    | Services and packages are described, documents are reachable   |
| 5     | Trustworthy | No blockers, anchors and configuration verified, probes passed |

## How it is validated

The tool is measured against a fixture suite of eight synthetic repositories,
each with a gold file naming the findings it must produce and the findings it
must never produce. The suite gates on:

- recall at least 0.90 and precision at least 0.85 per fixture
- a score deviation of at most 12 points from the gold score
- a score spread of zero across three repeated runs

Thresholds in `evals/thresholds.json` are the 75th percentile of the measured
distribution across the calibration set, with a provenance string recording
where each number came from. The calibration set is 24 repositories from four
organisations across six language/layout classes, so the thresholds still
carry sampling bias (see `docs/calibration.md` for the per-class split and the
stability ranges) and are re-derived as the set grows.

## Documentation

- [docs/methodology.md](docs/methodology.md) - how the measurement works
- [docs/probe-tier.md](docs/probe-tier.md) - the probe tier: the probe format, the two curves, the arms, the driver
- [docs/checks.md](docs/checks.md) - the contract of every check
- [docs/calibration.md](docs/calibration.md) - the calibration set and thresholds
- [docs/architecture.md](docs/architecture.md) - the package layout and the decisions behind it
- [docs/pilot-protocol.md](docs/pilot-protocol.md) - the Tier 2 experiment: the documentation arms, the probes, and what the pilot can and cannot attribute
- [docs/tickets.md](docs/tickets.md) - the work that is not done, ordered by what blocks the rest
- [AGENTS.md](AGENTS.md) - the rules for working in this repository

## Configuration

The decision tier reads one environment variable:

| Variable             | What it is                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPENROUTER_API_KEY` | The credential for the decisions endpoint. The decision tier is the only part of the tool that needs one, and only the `aee decide`, `aee decide-eval` and `aee claim-eval` commands read it. The static tier, the probe tier and the evaluation suite all run without it. When the variable is not set, the tool reads the OpenRouter credential from the OpenCode auth store, which is where the probe tier already gets its own. |

The probe tier runs OpenCode through the OpenCode SDK, inside the measuring
process. It reads the user's own OpenCode configuration, for the model
defaults and the permissions, and the user's credential store, for the key. It
writes to neither: every probe runs against a database of its own, and the
session it creates is removed when the probe ends, so the user's session list
does not change.

## Status

Tier 0 ships and runs: the score is a statement about the documentation.
Tier 2 ships and runs: the OpenCode driver, the probe format, the derived and
seeded probe generators, the suite metrics, and the three documentation arms
that isolate what the documentation contributes. See
[docs/probe-tier.md](docs/probe-tier.md).

Tier 1, the decision model tier, ships: the client, the deterministic
baseline it has to beat, the measurement, and the router that picks between
them. On seventy labelled cases across sixteen repositories it was wrong on
none of the twenty-three cases from repositories it had never seen, and the
baseline was wrong on seven of them. The decision report merges into the
scorecard as the `env-required-documented` check, which names the variables
the code cannot run without and that no document covers. See
[docs/decision-tier.md](docs/decision-tier.md).

The tier asks a second question, whether the documented defaults agree with
the code, and the model lost that one. The deterministic baseline compares
the values and the model reads them, and comparing them is what the question
needs. The router therefore answers with the baseline and the repository
costs nothing. The contradicted defaults merge into the scorecard as the
`env-defaults-accurate` check. The same artifact carries the variables a
document calls optional, and the config-requirement decision answers whether
the code agrees; that check is `env-optional-accurate`. See
[docs/claim-truth.md](docs/claim-truth.md).

The band weights in `packages/core/src/score.ts` are policy values with stated
reasons. The pilot measures the documentation's contribution and cannot
replace them. The report names the load-probability estimator that could, and
no trajectory corpus is committed yet to run it.

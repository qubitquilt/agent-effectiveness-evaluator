# AEE Agent Guide

## Purpose

AEE measures how much of a repository an AI agent can correctly understand,
how fast, and where it trips. It scans the documentation, the code, and the
configuration of a repository, then reports a readiness score, a gated
readiness level, and the specific lines of guidance that cause an agent to
fail.

This file holds the always-on rules for working in this repository.

## Read before editing

1. This file.
2. [docs/methodology.md](docs/methodology.md) for what the tool measures and
   why the measurement is shaped the way it is.
3. [docs/checks.md](docs/checks.md) for the contract of every check.
4. The README of the package you are changing:
   [core](packages/core/README.md),
   [discover](packages/discover/README.md),
   [static](packages/static/README.md),
   [report](packages/report/README.md),
   [probe](packages/probe/README.md),
   [driver-opencode](packages/driver-opencode/README.md),
   [pilot](packages/pilot/README.md),
   [decisions](packages/decisions/README.md),
   [cli](packages/cli/README.md).

## Boundaries

| Package                    | Owns                                                                          | Depends on                   |
| -------------------------- | ----------------------------------------------------------------------------- | ---------------------------- |
| `packages/core`            | Types, score maths, the Tier 2 driver contract                                | nothing                      |
| `packages/discover`        | The repository model: surfaces, services, commands, configuration variables   | `core`                       |
| `packages/static`          | The analyzers and the path and command grammars                               | `core`, `discover`           |
| `packages/report`          | Scorecard assembly and rendering                                              | `core`, `discover`, `static` |
| `packages/probe`           | The probe format, the probe generators, the suite metrics                     | `core`, `discover`           |
| `packages/driver-opencode` | The agent adapter: OpenCode, through the OpenCode SDK, as a trajectory source | `core`, the OpenCode SDK     |
| `packages/pilot`           | The documentation arms and the contribution report                            | `core`, `probe`, `driver`    |
| `packages/decisions`       | The decision client, the deterministic baseline, the measurement, the router  | `core`, `discover`           |
| `packages/cli`             | The command line surface                                                      | everything above             |
| `evals`                    | The fixture suite and the thresholds                                          | everything above             |

`core` depends on nothing. Do not put a Node API into it that a browser could
not run.

## Rules

- **Zero runtime dependencies, with one exception.** The published tool uses
  only the Node standard library. Everything else is a development dependency.
  The exception is the agent driver: it depends on the OpenCode SDK, because
  the agent under measurement is OpenCode and the SDK is how it is run. Every
  other package, `core` above all, stays free of it.
- **A finding is a root cause, not an instance.** Forty undocumented
  environment variables are one finding with forty names in it, not forty
  findings. An agent trips once, on the missing document.
- **A check that cannot run is not a failure.** Mark it not applicable and say
  so in the report. Do not score a missing capability as a defect.
- **Thresholds are calibration outputs.** They live in `evals/thresholds.json`
  with a provenance string. Do not change a number without changing the
  calibration set that produced it, and do not invent a threshold.
- **Never measure anything twice by hand.** If a number appears in the report,
  the code computed it.
- **A measurement that ran in the wrong repository is not a finding.** A probe
  run that cannot be shown to have measured the target is excluded from the
  metrics, and the count of excluded runs is reported.
- **A decision model earns its seat or loses it.** The decision tier answers
  only when it beats the deterministic baseline on a labelled set, and the
  report says which one answered. The claim truth decision was measured and
  the model lost it, so the baseline answers and the repository costs
  nothing. That is the rule working, not the rule failing.
- **A label is set by reading every site of the thing, not the first file.**
  The labelling standard for the decision tier is in
  [docs/decision-tier.md](docs/decision-tier.md), and it says what the code
  does on every path. A label that was read off the first file is a guess,
  and a guess is not a measurement.
- **A label that changed after the model answered it is disclosed.** The
  labelled file marks those cases, the report names them, and the doc lists
  what they were and what they are.
- **The gold answer of a probe comes from the code.** A probe whose answer
  lives in the documentation would grade the documentation against itself.
- **A probe question has exactly one defensible answer.** A question with two
  measures the wording of the question, not the repository. The
  `change-discipline` probe asked which document an agent must read before
  it edits, and the agent guide and the document the guide points to are both
  defensible. One model answered one way and the other answered the other
  way, and the arms disagreed for a reason that had nothing to do with the
  documentation.

## Correctness invariants

- The same repository state produces the same score. The report carries an
  input digest; the evaluation suite scans every fixture three times and fails
  on any spread.
- A pillar that was not measured is excluded from the composite and named in
  the report. It is never scored as zero.
- A gated level is only granted when it and every level below it clear. A gate
  that was never evaluated blocks the level it belongs to.
- The path grammar never reports a glob, a URL route, an absolute path, a
  package name, a bracketed route, a placeholder, or a name repeated inside
  one document. Those exclusions are covered by the `no-false-positives`
  fixture.

## Validation

Run these before opening a pull request:

```sh
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm eval
pnpm format:check
```

`pnpm eval` is the gate that matters most. It runs the fixture suite, reports
per-fixture recall and precision, and fails when a fixture drifts.

## Working on the tool

- The calibration set is 24 repositories from four organisations
  (`multi-org-24`), stratified by language/layout class. When you add one,
  re-derive the thresholds with `pnpm calibrate --write`, which updates
  `evals/thresholds.json` and regenerates the built-in defaults in
  `packages/core/src/threshold-defaults.ts` from the same measurement. A
  test asserts the two agree; update both only through the calibration.
- The Tier 2 pilot has run on one repository (`boop`). The band weights in
  `packages/core/src/score.ts` are policy values with stated reasons, not
  pilot outputs: an arm measures the contribution of removing documentation,
  not the probability that a task loads a document. The report names the
  estimator that would measure load probability. See
  [docs/pilot-protocol.md](docs/pilot-protocol.md) and
  [docs/methodology.md](docs/methodology.md).

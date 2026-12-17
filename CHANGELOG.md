# Changelog

All notable changes to this project are documented here. The format follows
Keep a Changelog, and the project uses semantic versioning.

## [Unreleased]

### Changed

- The calibration set grew from 18 `qubitquilt` repositories to 24 across four
  organisations and six language/layout classes (`multi-org-24`), stratified
  by a class derived from each repository model. Thresholds were re-derived
  over the full set (`pathMissingPer1k` 320 to 200, `pathAmbiguousPer1k`
  held at 114) with leave-one-out and bootstrap stability ranges published
  beside them in `evals/thresholds.json` and every scorecard. The per-class
  distribution is reported before pooling; the pooled missing-path line sits
  well below the `typescript-monorepo` class percentile, which
  `docs/calibration.md` now states plainly.
- The built-in threshold defaults are generated from the same calibration
  output as `evals/thresholds.json` (`pnpm calibrate --write` rewrites both),
  a test asserts the two agree including provenance, and a scan that falls
  back to the defaults names the fallback in its scorecard
  (`thresholdSource: "built-in-defaults"`).
- The probe thresholds are re-derived from five committed runs on three
  repositories (boop pilots plus new openchamber and palletsmith probe runs)
  instead of three runs on one. Every run measured full success and
  coverage with no trips, so the values stay at 1/1/0 until a run measures
  less.
- Band weights are stated policy, not priors. Every band carries a reason in
  the scorecard: `always` and `repo` are certain exposure, and `surface`,
  `active` and `archive` are policy estimates. The report names the estimator
  that would measure load probability
  (`P(document loaded | band, task kind, surface touched)`, counted from the
  files read per turn in recorded trajectories with bootstrap intervals) and
  says the pilot's ablation arms are not that estimator. The scorecard field
  `calibration.priors` is replaced by `calibration.bandWeights` and
  `calibration.bandWeightEstimator`.

### Added

- A shared template probe corpus. `probes/corpus.json` uses the
  `aee-probe-corpus/v1` schema: one prompt per template, a gold per
  repository, alternatives in `any`, and a `verifiedIn` line for every fact
  saying where the code decides it. `aee probe` and `aee pilot` expand it for
  one repository with `--corpus <file>` (`--repo-name` when the checkout
  directory is not the corpus key), and `probes/README.md` documents how to
  add a repository.
- Single-probe variance. `computeSuiteMetrics` reports the per-probe spread
  of success, T50 and trips as `variance`, and `null` when nothing repeated
  rather than a spread of zero. `aee probe --repeat <n>` runs the suite n
  times, `aee pilot --repeat <n>` already did, and `pnpm variance --write`
  publishes `probes/variance.json` from the committed pilot and probe
  reports: 15 repeated probe rows over the corpus probes, three models on
  boop, with a T50 spread of up to 6 steps for the same probe and model.
- Full run observability for the OpenCode driver. The parser now keeps every
  model request with its tokens by kind (cache reported separately, never
  folded into the total), timing and time to first token, the assistant's
  reasoning, tool timing and payload bytes, retries, compactions, usage
  snapshots, and a count of every event type it does not interpret. The
  result rides on the trajectory as `observation`, and probe and pilot
  reports carry per-probe and suite totals by token kind.
- An `ObservationSink` contract in `@aee/core`: a driver reports every
  event, request, tool call and completed run to a monitoring hook,
  including the directory check, which is a billable run of its own.
- Recordings with manifests. `--record <dir>` writes each run's event
  stream as redacted, size-capped NDJSON beside a manifest carrying the
  observation and the stream's SHA-256; `--record-raw` records payloads
  verbatim. `--observe` prints per-probe token, request and payload lines
  live. See `docs/observability.md`.
- Replay of a recorded run. `aee replay` re-reads a recording, verifies the
  NDJSON against its manifest's hash, byte count and event count, then
  re-parses and re-scores it with no model call and no API key. It compares
  the result with the recorded observation and, with `--against`, the live
  probe report, and reports every difference with its measured reason; an
  unexplained difference fails the command. Raw recordings replay exactly,
  and the divergence of redacted ones is characterised rather than hidden.
  See `docs/probe-tier.md`.
- The optional claim. `aee claims` now also reads a document that calls a
  configuration variable optional, and `env-optional-accurate` checks it
  against the config-requirement decision, which already answers whether the
  code can run without it. The check needs both artifacts merged into the
  scan. The labelled set is `evals/decisions/claim-optional.json`, and
  `pnpm claim-optional` measures it: 150 cases from the eleven claim
  repositories, every extracted claim read, precision 1.00.

## [0.1.0] - 2026-12-03

### Added

- The repository model: surfaces, services, command targets, configuration
  variables, documents, and a name index.
- Eighteen checks across four pillars, each with a pass condition, a band, and
  a documented meaning for an agent.
- The path resolution cascade and its exclusion rules, and the command
  grammar, both written to hold precision against a measured false positive
  rate.
- The score engine: a weighted pass rate per pillar, renormalised over the
  pillars that were measured, plus five gated readiness levels.
- The scorecard, in JSON under the schema `aee-report/v1`, and the Markdown
  report.
- The command line: `scan`, `report`, `diff`, `baseline`, `eval`.
- The evaluation suite: eight synthetic repositories with gold files, gating
  on recall, on precision, on the score, and on a spread of zero across
  repeated runs.
- The calibration thresholds, taken at the 75th percentile of the measured
  distribution across 18 repositories, with a provenance string per threshold.
- The Tier 2 agent driver contract, shipped unimplemented so the scoring code
  can read a trajectory without a refactor.

[Unreleased]: https://github.com/qubitquilt/agent-effectiveness-evaluator/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/qubitquilt/agent-effectiveness-evaluator/releases/tag/v0.1.0

# Changelog

All notable changes to this project are documented here. The format follows
Keep a Changelog, and the project uses semantic versioning.

## [Unreleased]

### Added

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

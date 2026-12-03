# AEE documentation

AEE (agent effectiveness evaluator) measures how much of a repository an AI agent can correctly understand, how fast it reaches that understanding, and where it trips. It reads the repository, runs a fixed set of checks over the documentation and the code, weights every defect by how likely an agent is to load the document that holds it, and produces a score from 0 to 100 with a gated readiness level. The output is a JSON scorecard (`aee-report/v1`) and a Markdown report. The intent is to replace a reading of "the docs are fine" with a measurement of "an agent can complete a task in this repository, at this speed, without asserting something false".

| Document                               | What it covers                                                                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [methodology.md](methodology.md)       | The unit of measurement, the understanding curve, probes, trips, the exposure band model, the score equation, level gating, and the calibration block.              |
| [checks.md](checks.md)                 | One section per check: pillar, band, exact pass condition, denominator, and what a failure means for an agent. Also the resolution cascade and the exclusion rules. |
| [calibration.md](calibration.md)       | The 18-repository calibration set, how thresholds are derived, the current values with their provenance, the measured scores, and the limits of the set.            |
| [pilot-protocol.md](pilot-protocol.md) | The Tier 2 agent pilot that replaces the band-weight priors with measured exposure probabilities.                                                                   |
| [decision-api.md](decision-api.md)     | The Tier 1 decision tier: the verified API, the measured cost, the calibration evidence, and the rule that governs it.                                              |
| [architecture.md](architecture.md)     | Package layout, data flow, report schema, CLI surface, and the design decisions behind them.                                                                        |

## What works today

| Area               | State                                                                                                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository walk    | Built. Skips build output, dependency trees, VCS data and nested checkouts, skips documentation that belongs to a vendored tool, and skips test data directories.            |
| Repository model   | Built. Collects documents, package surfaces, services, command targets, configuration variables, and a basename index.                                                       |
| Static checks      | Built. 18 checks across four pillars: orientation, accuracy, actionability, coverage.                                                                                        |
| Band assignment    | Built. Every document and every finding carries one of five exposure bands.                                                                                                  |
| Scoring            | Built. Weighted pass rate per pillar, renormalised over the measured pillars, reported as an integer from 0 to 100.                                                          |
| Readiness level    | Built. Five gated levels, plus the list of checks that block the next level up.                                                                                              |
| Blockers           | Built. `entry-present` and `setup-commands-resolve` are registered blockers, and `env-documented` becomes one when most of the configuration surface is undocumented.        |
| Scorecard          | Built. JSON with schema `aee-report/v1`, carrying the pillars, the checks, the findings, the coverage counters, the thresholds with provenance, and the calibration block.   |
| Markdown report    | Built. The verdict first, then the blocking list, then the evidence.                                                                                                         |
| CLI                | Built. `scan`, `report`, `diff`, `baseline`, `eval`.                                                                                                                         |
| Evaluation harness | Built. Fixture suite with expected checks, expected findings, forbidden findings, optional expected score, recall, precision, and a determinism spread across repeated runs. |
| Thresholds         | Built. Shipped in `evals/thresholds.json` with a provenance string per threshold.                                                                                            |
| Weight sensitivity | Built. Every scorecard reports the largest score change caused by moving any single pillar weight by 20 percent in either direction.                                         |

## What is not built yet

| Item                                           | State              | Note                                                                                                                                                                                                                              |
| ---------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent driver                                   | Interface only     | `AgentDriver` in `packages/core/src/driver.ts` has no adapter. No code calls a model.                                                                                                                                             |
| Probe runner                                   | Not started        | Nothing builds `ProbeTask` objects or runs trajectories.                                                                                                                                                                          |
| Comprehension pillar                           | Not measured       | The pillar carries a weight of 0.10 but has no checks, so it is excluded from the composite and listed under "Not measured" in every report.                                                                                      |
| `probe-coverage`, `probe-success`, `trip-rate` | Not evaluated      | These three checks gate readiness level 5. They never appear in a check list, and a gate that was never evaluated blocks its level, so level 5 is never granted in Tier 0. The report names them as "not evaluated in this tier". |
| Band weights                                   | Priors             | `surface` 0.40, `active` 0.25, and `archive` 0.05 are estimates. The report prints each one as a prior and names the experiment that will replace it. See [pilot-protocol.md](pilot-protocol.md).                                 |
| Decision model                                 | API verified       | The endpoint, the model id, the request and answer shapes, and the cost are measured in [decision-api.md](decision-api.md). No client, cache, or fallback logic exists yet.                                                       |
| Calibration set beyond one organisation        | Not started        | The 18 repositories all come from a single organisation. See [calibration.md](calibration.md).                                                                                                                                    |
| Command count in the repository summary        | Always zero        | `RepoModel.counts.commands` is initialised to zero and never updated, so the summary reports `commands: 0` even when the scan extracted commands. The coverage counters in the report carry the real number.                      |
| Threshold fallback                             | Divergent defaults | `defaultThresholds()` in `packages/core/src/score.ts` holds 273 and 15 for the two rate thresholds. The shipped `evals/thresholds.json` holds 320 and 114 and wins whenever the file is present, which is the normal case.        |

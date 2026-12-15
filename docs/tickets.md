# The ticket list

The work that is not done. Each item is a GitHub issue with the measurement
behind it, the work, and how to know it is finished.

The list is ordered by what blocks the rest. Triaged on 2026-12-15 against
the code at the time: issues whose evidence predated the observability work
(#44), the private-repository removal (#40) or the decision-tier merge were
corrected, split, folded or closed, as recorded at the end of this file.

## What blocks the measurements

| Issue                                                                        | What it is                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#37](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/37) | A document that contains `git clone` is treated as operating on another repository, so every command claim in it is cosmetic. Seven of eighteen calibration scores move when it is fixed.                                                     |
| [#30](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/30) | The calibration set is eighteen repositories from one organisation, and the thresholds carry the selection bias. Absorbs the single-source threshold fix (#34, closed) and the calibration re-measurement (#24, closed); re-derive after #37. |
| [#22](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/22) | The band weights are priors. Decide policy with reasons, or estimate P(document loaded \| band, task) from recorded trajectories; per-band ablation measures contribution, not load probability. Absorbs the severity half of #28 (closed).   |
| [#21](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/21) | The claim truth labelled set has 31 of its 32 cases on one label, and no zero in the fresh split, so it cannot tell a good extractor from a mediocre one.                                                                                     |
| [#45](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/45) | Replay a recorded run and re-score it without a model. Recording shipped in #44; replay blocks cheap variance work (#46) and trip labels at scale (#47).                                                                                      |

## What the tiers do not yet do

| Issue                                                                        | What it is                                                                                                                                                                             |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#25](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/25) | `aee diff` does not read the probe or decision artifacts, and baselines do not record them, so a diff can compare two different measurements. Blocks #39.                              |
| [#39](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/39) | The self-scan job reports the score but never fails on a drop or a new blocker. Land #37 and #25 first, so the committed baseline does not churn and the gate compares like with like. |
| [#33](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/33) | The fixture suite does not cover the checks the decision tier added, and the harness has no merged-evidence plumbing. Blocks #26.                                                      |
| [#26](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/26) | The claim truth findings do not reach the scorecard. Add a separate `--claims` artifact and check; do not reuse `--decisions`. Blocked by #33.                                         |
| [#27](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/27) | The claim grammar finds documented defaults and nothing else. Required variables first, then permitted values, then ports. Blocked by #26 and #33.                                     |
| [#29](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/29) | The scanner misses a variable written into a generated script, so the claim it answers cannot be checked. Re-scoped to a synthetic fixture after #40.                                  |
| [#47](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/47) | The trip root cause decision is not built. Split from #28 (closed); blocked by the replay driver #45 for labels at scale.                                                              |
| [#46](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/46) | No shared template probe corpus and no single-probe variance measurement. Split from #31 (closed); blocked by #45.                                                                     |

## What the documents say wrong

| Issue                                                                        | What it is                                                                                                                                                                                                       |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#23](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/23) | Stale present-tense claims about shipped features across `docs/README.md`, `docs/architecture.md`, `docs/pilot-protocol.md`, `docs/decision-tier.md` and `docs/calibration.md`. Whole-set audit, not three rows. |

## Closed in the 2026-12-15 triage

| Issue                                                                        | Disposition                                                                                                                                                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#24](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/24) | Closed, folded into #30. The higharc half is obsolete (#40 removed the document); the calibration half is #30's full re-scan.                                                   |
| [#34](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/34) | Closed, folded into #30. Its 273/15 fallback numbers were stale docs; `defaultThresholds()` has held 320/114 since 2026-12-03. The single-source/provenance fix remains in #30. |
| [#28](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/28) | Closed, split. Finding severity folded into #22; trip root cause continues as #47.                                                                                              |
| [#31](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/31) | Closed, split. Recording shipped as #44; replay continues as #45; corpus and variance continue as #46.                                                                          |
| [#32](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/32) | Closed, deferred. A dashboard history would chart incomparable scores until #25 records evidence per baseline and #30 stabilises calibration. Revisit with a multi-run store.   |

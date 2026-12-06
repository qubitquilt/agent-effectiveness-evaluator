# The ticket list

The work that is not done. Each item is a GitHub issue with the measurement
behind it, the work, and how to know it is finished.

The list is ordered by what blocks the rest.

## What blocks the measurements

| Issue                                                                        | What it is                                                                                                                                                                         |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#21](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/21) | The claim truth labelled set has 41 of its 43 cases on one label, so it cannot tell a good extractor from a mediocre one. Needs more cases whose answer is zero.                   |
| [#22](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/22) | The band weights are priors, and the pilot that was meant to replace them cannot: the effect of the entry documents depends on the model and is not the same sign for one of them. |
| [#30](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/30) | The calibration set is eighteen repositories from one organisation, and the thresholds carry the selection bias.                                                                   |
| [#34](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/34) | The built-in threshold fallback holds numbers no calibration produced, so a scan from an installed package is scored with unmeasured thresholds.                                   |
| [#31](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/31) | There is no shared probe corpus and no recorded run can be replayed.                                                                                                               |

## What the tiers do not yet do

| Issue                                                                        | What it is                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#25](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/25) | `aee diff` and `aee baseline` do not read the probe or decision artifacts, so a diff can compare two different measurements.                                                                                                        |
| [#26](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/26) | The claim truth findings do not reach the scorecard. A repository that contradicts its own documentation scores as if it did not.                                                                                                   |
| [#27](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/27) | The claim grammar finds documented defaults and nothing else. Permitted values, required variables and ports are claims too.                                                                                                        |
| [#28](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/28) | The finding severity and trip root cause decisions are not built.                                                                                                                                                                   |
| [#29](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/29) | The scanner misses a variable written into a generated script, so the claim it answers cannot be checked.                                                                                                                           |
| [#33](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/33) | The fixture suite does not cover the checks the decision tier added.                                                                                                                                                                |
| [#37](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/37) | A document that contains `git clone` is treated as operating on another repository, so every command claim in it is cosmetic. Seven of the eighteen calibration repositories carry a `git clone` line in an always-loaded document. |
| [#39](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/39) | The self-scan job reports the score but never fails on a drop, so a change that makes this repository harder for an agent lands silently. The gate is built and running in `qubitquilt/boop`.                                       |

## What the documents say wrong

| Issue                                                                        | What it is                                                                                           |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [#23](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/23) | Three rows of the not-built table in `docs/README.md` describe features that ship.                   |
| [#24](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/24) | The higharc and calibration documents carry the configuration counts from before the scanner change. |

## What is wanted but not owed

| Issue                                                                        | What it is                                                                                                           |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| [#32](https://github.com/qubitquilt/agent-effectiveness-evaluator/issues/32) | A dashboard over the scorecard. The scorecard is machine readable already, and the history is in the baseline files. |

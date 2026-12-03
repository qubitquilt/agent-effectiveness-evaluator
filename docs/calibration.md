# Calibration

Every number AEE reports is either a measured value or a policy value with a named source. This file records where the measured values come from, how the thresholds are derived, and what the calibration set can and cannot support.

## The calibration set

The calibration set is 18 repositories from the `qubitquilt` organisation, measured on 2026-12-03. Every scan carries the tag `qubitquilt-18` and the size 18 in its calibration block, so a report always names the set its thresholds came from.

The set is not a random sample of software. It is the set of repositories the organisation writes and maintains, which means it over-represents TypeScript and Node monorepos, it over-represents agent guide files at the root, and it under-represents projects written in other languages and other layouts. That bias is the reason the limitation below exists.

## How thresholds are derived

A threshold answers "when does this defect class become a failure". Setting that line by opinion produces a number that measures the opinion. The thresholds are therefore derived from the measured distribution across the calibration set.

The rule for rate thresholds is the **75th percentile of the measured distribution**. A threshold at the 75th percentile means roughly a quarter of the calibration set falls below it on that measure, so the check flags the weaker tail without flagging the typical repository.

Two thresholds are not percentiles, because no distribution is the right source for them.

| Threshold                      | Source                                                  | Reason                                                                                                                         |
| ------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Entry file size bounds         | The measured root document sizes of the calibration set | A bound on a document's length is a property of the corpus, not a percentile of a defect rate.                                 |
| Entry duplicate ratio          | One measured pair                                       | The ratio was set from a pair that was measured at 99.3 percent identical, so the threshold catches that case and near misses. |
| Environment blocker percentage | Policy                                                  | The threshold encodes a judgement, not a measurement, so its provenance string says so.                                        |

## The current thresholds

These are the values in `evals/thresholds.json`, with the provenance string the file carries for each.

| Threshold             | Value | Provenance                                                                                  |
| --------------------- | ----- | ------------------------------------------------------------------------------------------- |
| `pathMissingPer1k`    | 320   | p75 of the measured distribution across 18 qubitquilt repositories (2026-12-03)             |
| `pathAmbiguousPer1k`  | 114   | p75 of the measured distribution across 18 qubitquilt repositories (2026-12-03)             |
| `entryMinLines`       | 15    | measured root document sizes: median 107 lines, largest 300 across the calibration set      |
| `entryMaxLines`       | 300   | measured root document sizes: median 107 lines, largest 300 across the calibration set      |
| `entryDuplicateRatio` | 0.9   | overlap coefficient; SupaControl CLAUDE.md and GEMINI.md measured at 99.3 percent identical |
| `envBlockerPercent`   | 50    | policy: an undocumented majority of configuration makes setup impossible                    |

The two entry line bounds share one provenance key, `entryLines`, and the Markdown report prints them as one row.

The CLI reads this file through `loadThresholds` in `packages/cli/src/thresholds.ts`, which merges the file over the built-in defaults from `defaultThresholds()` in `packages/core/src/score.ts`. The built-in defaults hold 273 and 15 for the two rate thresholds, and they apply only when `evals/thresholds.json` is missing. The shipped file wins in every normal run, which means the built-in numbers are a fallback, not a second calibration.

## The measured scores

These are the scores the 18 calibration repositories scored on 2026-12-03, with the thresholds in the table above in force.

| Repository               | Score | Level |
| ------------------------ | ----- | ----- |
| boop                     | 78    | L1    |
| wave-1-finding-identity  | 78    | L1    |
| pixel-quest              | 77    | L1    |
| openchamber-booppr       | 76    | L4    |
| openchamber-kaneo        | 76    | L4    |
| qubit-quillt-web         | 72    | L2    |
| SupaControl              | 69    | L2    |
| GitLucky                 | 69    | L3    |
| pr-viewer                | 69    | L4    |
| booppr-web               | 65    | L1    |
| career-canvas            | 65    | L2    |
| ai-investment-calculator | 61    | L1    |
| dayone-monorepo          | 58    | L2    |
| chore-tracker            | 57    | L1    |
| runpacks                 | 56    | L2    |
| mindful-mosaic           | 54    | L1    |
| nvr-backup               | 54    | L1    |
| simple-scavenger-hunt    | 43    | L1    |

Derived from the table above: the lowest score is 43, the highest is 78, the mean is 65.4, and the median is 67. The spread matters more than the mean. A 35-point gap means the tool separates a well-documented repository from a poorly documented one, which is the behaviour it needs to rank work.

The score is a statement about the documentation, not about how an agent behaves on it. The agent behaviour tier has not run. See [pilot-protocol.md](pilot-protocol.md).

## The probe pilot on boop

Six probes, three arms, eighteen runs, one model
(`openrouter/~deepseek/deepseek-flash-latest`), 285 seconds, $0.045. The
probes are the five seeded probes in `probes/boop.json` and one derived
probe.

| Arm        | Success | T50, median steps | Guidance tokens, median |
| ---------- | ------- | ----------------- | ----------------------- |
| `full`     | 1.000   | 3                 | 6,844                   |
| `no-entry` | 1.000   | 4.5               | 6,296                   |
| `no-docs`  | 0.667   | 7.5               | 13,890                  |

Contribution: the entry document bought 0.000 of success rate, the rest of
the documentation bought 0.333.

### What the arms say

**The two probes that failed without the documentation are the two whose
answers live only in the documentation.** `guidance:change-discipline` and
`guidance:ticket-discipline` ask which document an agent must read before
it edits. Without the documentation the answer does not exist. Every other
probe passed in every arm, because the code and the configuration answer
them.

**The documentation changed the cost, not the correctness.** The agent
reached the answer in three steps with the documentation and in seven and a
half without it, and spent twice the tokens: 13,890 against 6,844 after the
baseline context. Removing the root documents cost one and a half steps on
the median probe and nothing at all in correctness.

**The stale skill files did not cause a trip.** The static tier reports that
`apps/k8s/base/runner-config/README.md` names seven review skill files that
do not exist. Asked which agent files the catalog really contains, the agent
listed the three that exist, in every arm, and named none of the seven
stale ones. It checked the directory rather than repeating the README. The
static finding is still worth fixing, because the agent spent steps finding
out, but it is not the trap a score would suggest.

### What this does not show

One model, one repository, six probes, eighteen runs. The run to run
variance of a single model on a single repository is not characterised, and
every number above is a point estimate without an interval. The suite is
small enough that one lucky run moves the success rate by 0.167. Nothing
here is a threshold and nothing here should be used as one.

## What the calibration run found

The calibration run produced the concrete findings that the thresholds were derived against, and several of them are the reason the tool exists.

| Repository    | Measured finding                                                                                                                        |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| SupaControl   | Documents `make test-backend` and `make test-controller` in both `CLAUDE.md` and `GEMINI.md`. The Makefile has neither target.          |
| SupaControl   | Keeps `CLAUDE.md` and `GEMINI.md` at 99.3 percent identical.                                                                            |
| boop          | Lists seven review skill files in `apps/k8s/base/runner-config/README.md`. Three skill files exist.                                     |
| boop          | Has nine links to `#output-format`. The heading was renamed to `## Output format (what the model must emit)`, so every anchor is stale. |
| chore-tracker | Documents `npm run test:watch`, `npm run test:coverage`, and `turbo run test`. None of them exist.                                      |

Each of these is a case where an agent following the documentation does something the documentation does not describe. The finding that set the duplicate threshold is the SupaControl pair, and the anchor case is the boop rename.

## The re-derivation rule

Thresholds are calibration outputs. They live in `evals/thresholds.json` with a provenance string, and they are re-derived as the calibration set grows.

The rule in practice:

1. Add the new repository to the set and scan it with the current thresholds.
2. Recompute the measured distribution over the full set.
3. Re-derive each percentile threshold from the new distribution.
4. Update `evals/thresholds.json`, including the provenance string, which names the set and the date.
5. Re-scan the whole set, because a changed threshold changes every score that depends on it.
6. Update the score table above.

A threshold may not change without the calibration set that produced it changing. A threshold may not be added without a measurement behind it.

The same rule applies to the pillar weights and the band weights. They live in `packages/core/src/score.ts` and are policy, but they are measured for sensitivity. The measurement is in [methodology.md](methodology.md): moving any single pillar weight by plus or minus 20 percent changes the score by at most 4 points on this set. If a weight changes, that measurement is re-run and this file is updated.

## The known limitation

The calibration set is 18 repositories from one organisation. The thresholds carry selection bias because of it.

What the bias means concretely:

- The repositories share a house style. Root `AGENTS.md` files, `CLAUDE.md` plus `GEMINI.md` pairs, and TypeScript packages with `README.md` per surface are common in the set, so the thresholds describe that style well and describe anything else less well.
- The organisation's documentation practice improves over time, so the set is not a sample of a stable population. The rate distributions are a snapshot of 2026-12-03.
- Eighteen repositories is a small sample for a percentile. The 75th percentile of 18 observations is not a stable statistic, and a single repository entering or leaving the set moves it.

The consequence for use: the thresholds are fit to this organisation and are not yet a general benchmark. **They must be re-derived on a wider set before any of these numbers are quoted outside the organisation.** A threshold fitted on one organisation's repositories and applied to another's will produce failures that say more about the sample than about the repository.

The scores in the table above carry the same caveat. They are valid as a ranking within the set, measured on one day, with one tool version.

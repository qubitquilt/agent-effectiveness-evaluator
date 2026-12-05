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
| `pathMissingPer1k`    | 320   | p75 of the measured distribution across 18 qubitquilt repositories (2026-12-05)             |
| `pathAmbiguousPer1k`  | 114   | p75 of the measured distribution across 18 qubitquilt repositories (2026-12-05)             |
| `entryMinLines`       | 15    | measured root document sizes: median 107 lines, largest 300 across the calibration set      |
| `entryMaxLines`       | 300   | measured root document sizes: median 107 lines, largest 300 across the calibration set      |
| `entryDuplicateRatio` | 0.9   | overlap coefficient; SupaControl CLAUDE.md and GEMINI.md measured at 99.3 percent identical |
| `envBlockerPercent`   | 50    | policy: an undocumented majority of configuration makes setup impossible                    |

The two entry line bounds share one provenance key, `entryLines`, and the Markdown report prints them as one row.

The two rate thresholds were first derived on 2026-12-03 and re-derived on 2026-12-05 after the path label and command group fixes, with the same rule and the same values. `pnpm calibrate` runs the measurement and prints the per-repository distribution, the percentile, and the score of every repository under the thresholds it derives.

The percentile is the value at the rank `floor(0.75 * n)`, one-based, so the threshold is always a value that was measured. With eighteen repositories the rank is the thirteenth, and the threshold is the thirteenth smallest value in the set.

The CLI reads this file through `loadThresholds` in `packages/cli/src/thresholds.ts`, which merges the file over the built-in defaults from `defaultThresholds()` in `packages/core/src/score.ts`. The built-in defaults hold 273 and 15 for the two rate thresholds, and they apply only when `evals/thresholds.json` is missing. The shipped file wins in every normal run, which means the built-in numbers are a fallback, not a second calibration.

## The measured scores

These are the scores the 18 calibration repositories scored on 2026-12-05, with the thresholds in the table above in force.

| Repository               | Score | Level |
| ------------------------ | ----- | ----- |
| boop                     | 87    | L3    |
| wave-1-finding-identity  | 87    | L3    |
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
| chore-tracker            | 57    | L1    |
| runpacks                 | 56    | L2    |
| mindful-mosaic           | 54    | L1    |
| nvr-backup               | 54    | L1    |
| dayone-monorepo          | 53    | L2    |
| simple-scavenger-hunt    | 43    | L1    |

Derived from the table above: the lowest score is 43, the highest is 87, the mean is 66.1, and the median is 67. The spread matters more than the mean. A 44-point gap means the tool separates a well-documented repository from a poorly documented one, which is the behaviour it needs to rank work.

Two repositories moved when the path label and command group fixes landed: `boop` went from 78 to 87 and `wave-1-finding-identity` went from 78 to 87. Both carried the same two false positives, the same defect class in two repositories. The thresholds did not move, because the fixes change the per-repository rates without changing where the distribution falls.

The score is a statement about the documentation, not about how an agent behaves on it. The agent behaviour tier has not run. See [pilot-protocol.md](pilot-protocol.md).

## The probe pilot on boop

Six probes, three arms, three repeats, eighteen runs per arm, three models.
54 runs per model, 162 in total, $3.40. The runs are committed under
`evals/pilots/`, and the comparison is `evals/pilot-comparison-boop.json`.

| Model                | Input price        | Cost   | Wall clock | Full arm T50 | No-docs arm T50 | No-docs success | Documentation contribution |
| -------------------- | ------------------ | ------ | ---------- | ------------ | --------------- | --------------- | -------------------------- |
| `deepseek-flash`     | $0.02 per million  | $0.145 | 17 min     | 3            | 4.5             | 0.778           | +0.222                     |
| `minimax-m3.1-flash` | $0.075 per million | $0.303 | 14 min     | 3.5          | 8               | 1.000           | 0.000                      |
| `gpt-6.2-sol`        | $2.00 per million  | $2.956 | 8 min      | 3            | 4               | 0.778           | +0.222                     |

### What every model agrees on

**The documentation buys speed.** Every model is fastest in the full arm, and
the median steps to half the requirements rise when the documentation goes.
The size of the effect varies: one and a half times for `deepseek-flash`, two
and a third for `minimax-m3.1-flash`, one and a third for `gpt-6.2-sol`. This
is the finding that travels.

**The root documents are never needed for correctness.** In all three models
the arm without `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules` and the
root `README.md` scored exactly the same as the full arm, on every metric.
Removing the entry documents cost time, never an answer.

### What the models disagree on

**The correctness effect of the rest of the documentation depends on the
model.** Two of the three models lost four of eighteen probe runs when the
documentation was removed. The third lost none.

| Model                | Failures in eighteen probe runs without documentation        |
| -------------------- | ------------------------------------------------------------ |
| `deepseek-flash`     | `ticket-discipline` three times, `review-skill-catalog` once |
| `gpt-6.2-sol`        | `ticket-discipline` three times, `change-discipline` once    |
| `minimax-m3.1-flash` | none                                                         |

The failures are always on the probes whose answers live only in the
documentation. The probes the code answers were answered correctly in every
arm by every model.

### The token counts are not a repository measurement

The same arm cost 193 guidance tokens for `gpt-6.2-sol` and 24,993 for
`minimax-m3.1-flash`. The number measures how the model uses its context, not
what the repository's documentation is worth. It is reported per model and is
not comparable across them, and the single-model token comparison in an
earlier draft of this file was withdrawn for that reason.

### The second model found a flaw in the probe

The first run of `minimax-m3.1-flash` answered the `change-discipline` probe
with the agent guide rather than with the document the guide points to. The
question had two defensible answers and the measurement was grading the
wording of the question. The question now asks which document describes the
change discipline, which only one file does. Every number above was measured
after that change.

This is the third time the harness caught something the number would not have
caught on its own, after the run that measured the wrong directory and the
run that reported the worst of three.

### What this does not show

Three models, one repository, six probes, 162 runs. The spread is
characterised for these models on this repository and nothing else. The
correctness effect is real for two models and absent for the third, and this
report does not say which of the three is right. A repository with more
surfaces, or a suite with more probes, would move every figure here.

## The probe pilot on higharc/product

Ten probes, three arms, three repeats, three models, 270 runs, $5.88. The
runs are committed under `evals/pilots/`, and the comparison is
`evals/pilot-comparison-higharc-product.json`. The repository and its
findings are in [higharc-product.md](higharc-product.md).

| Model                | Full arm         | No-entry arm       | No-docs arm        | Documentation contribution | T50, full | T50, no-docs |
| -------------------- | ---------------- | ------------------ | ------------------ | -------------------------- | --------- | ------------ |
| `deepseek-flash`     | 1.000 (1 to 1)   | 0.931 (0.9 to 1)   | 0.733 (0.7 to 0.8) | +0.267                     | 3         | 9.5          |
| `minimax-m3.1-flash` | 0.967 (0.9 to 1) | 0.630 (0.5 to 0.8) | 0.933 (0.8 to 1)   | +0.034                     | 4         | 9.5          |
| `gpt-6.2-sol`        | 0.933 (0.9 to 1) | 1.000 (1 to 1)     | 0.600 (0.6 to 0.6) | +0.333                     | 2         | 3.5          |

### What every model agrees on

**The documentation buys speed.** Every model is fastest in the full arm, and
for two of the three the arm without documentation is between two and three
times slower. The ranges do not overlap for `deepseek-flash` or
`minimax-m3.1-flash`.

**The documentation buys correctness.** The contribution is positive in all
three models. It ranges from nothing to a third, and the two models that
disagree most are the two whose spreads are widest.

### Which document matters depends on the model

Two models lean on the `docs/` directory and gain nothing from the root
entry documents. One leans the other way: without `AGENTS.md` and the
`README.md`, `minimax-m3.1-flash` fails the three probes about the
repository's own command line tool, because the convention
`yarn higharc test all` is written down in the entry documents and nowhere
else. That arm's spread is the widest of the three, from 0.5 to 0.8, so the
size of that effect is uncertain even though its direction is not.

### The agent found a fault in the probe

The derived command probes assumed a generic convention, `pnpm test` and
`yarn test`. This repository runs its tasks through a plugin command line
tool, and the agent answered `yarn higharc test all`, which the probe marked
wrong. The agent was right, and the probe was grading the convention rather
than the repository. The derived command probes now come from the root
package's scripts, and this repository's suite carries three seeded probes
for its real commands.

### What this does not show

Three models, two repositories, six probes on one and ten on the other, 432
runs in total. The correctness effect is positive in every model on both
repositories, and its size varies from nothing to a third. The spread is
characterised for these models on these repositories and nothing else. The
size of the effect is not something this report claims to know.

## What the calibration run found

The calibration run produced the concrete findings that the thresholds were derived against, and several of them are the reason the tool exists.

| Repository    | Measured finding                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| SupaControl   | Documents `make test-backend` and `make test-controller` in both `CLAUDE.md` and `GEMINI.md`. The Makefile has neither target. |
| SupaControl   | Keeps `CLAUDE.md` and `GEMINI.md` at 97 percent identical.                                                                     |
| boop          | Lists seven review skill files in `apps/k8s/base/runner-config/README.md`. None of the seven exist.                            |
| boop          | Has five links to `#output-format`. The heading is `## Output format (what the model must emit)`, so every anchor is stale.    |
| chore-tracker | Documents `npm run test:watch` and `npm run test:coverage`. The package declares no `test` script at all.                      |

Each of these is a case where an agent following the documentation does something the documentation does not describe. The finding that set the duplicate threshold is the SupaControl pair, and the anchor case is the boop rename.

The chore-tracker case is documented and not reported. Its README carries a `git clone` line, and a document that clones another repository is treated as operating on that repository, so its command claims are cosmetic findings and never fail a check. Seven of the eighteen repositories in the set carry a `git clone` line in an always-loaded document, and the rule silences every command claim in that document. See [tickets.md](tickets.md).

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

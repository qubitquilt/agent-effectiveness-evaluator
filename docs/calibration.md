# Calibration

Every number AEE reports is either a measured value or a policy value with a named source. This file records where the measured values come from, how the thresholds are derived, and what the calibration set can and cannot support.

## The calibration set

The calibration set is 24 repositories from four organisations (`qubitquilt` 18, `michaelruelas` 4, `LukasNiessen` 1, `Crosstalk-Solutions` 1), measured on 2026-12-15. Every scan carries the tag `multi-org-24` and the size 24 in its calibration block, so a report always names the set its thresholds came from.

The set is stratified by language and layout class. The class is read off each repository model by `classifyRepository` in `packages/discover`, never assigned by hand, and the threshold distribution is reported per class before the classes are pooled:

| Class                       | Repositories         | Organisations                                      |
| --------------------------- | -------------------- | -------------------------------------------------- |
| `typescript-monorepo`       | 8                    | qubitquilt, michaelruelas                          |
| `typescript-single-package` | 11                   | qubitquilt, michaelruelas, Crosstalk-Solutions     |
| `go-monorepo`               | 1 (SupaControl)      | qubitquilt                                         |
| `docs-site`                 | 1 (kubernetes-skill) | LukasNiessen                                       |
| `docs-only`                 | 2                    | qubitquilt (runpacks), michaelruelas (i-have-adhd) |
| `shell`                     | 1 (dotfiles)         | michaelruelas                                      |

The set is still not a random sample of software. TypeScript dominates it, four of the six classes hold one or two repositories, and several repositories carry so few path claims that a per-1000 rate moves in coarse steps. The widening removes the single-organisation bias; it does not make the set representative, and the limitation below says what remains.

## How thresholds are derived

A threshold answers "when does this defect class become a failure". Setting that line by opinion produces a number that measures the opinion. The thresholds are therefore derived from the measured distribution across the calibration set.

The rule for rate thresholds is the **75th percentile of the measured distribution**. A threshold at the 75th percentile means roughly a quarter of the calibration set falls below it on that measure, so the check flags the weaker tail without flagging the typical repository.

Two thresholds are not percentiles, because no distribution is the right source for them.

| Threshold                      | Source                                                  | Reason                                                                                                                                                                                                                                                |
| ------------------------------ | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry file size bounds         | The measured root document sizes of the calibration set | A bound on a document's length is a property of the corpus, not a percentile of a defect rate. The bounds are retained, not chased to the largest file: a bound set at the observed maximum would exempt every repository in the set by construction. |
| Entry duplicate ratio          | One measured pair                                       | The ratio was set from a pair that was measured at 99.3 percent identical, so the threshold catches that case and near misses.                                                                                                                        |
| Environment blocker percentage | Policy                                                  | The threshold encodes a judgement, not a measurement, so its provenance string says so.                                                                                                                                                               |

Each derived rate threshold also carries a stability range, published beside the threshold in `evals/thresholds.json` and in every scorecard: the leave-one-out range (the derived threshold recomputed with each single repository removed in turn) and a bootstrap 95% interval over resamples of the set. A threshold that one repository can move is labelled by that range instead of hiding behind a point value.

## The current thresholds

These are the values in `evals/thresholds.json`, with the provenance string the file carries for each.

| Threshold             | Value | Stability (leave-one-out / bootstrap 95%) | Provenance                                                                                                                                                                   |
| --------------------- | ----- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pathMissingPer1k`    | 200   | 200-200 / 133-483                         | p75 of the measured distribution across the multi-org-24 calibration set (2026-12-15)                                                                                        |
| `pathAmbiguousPer1k`  | 114   | 102-114 / 77-286                          | p75 of the measured distribution across the multi-org-24 calibration set (2026-12-15)                                                                                        |
| `entryMinLines`       | 15    | not a percentile                          | measured agent entry sizes across the multi-org-24 calibration set: median 136 lines, largest 301 across 12 agent entry files; bounds retained from the original calibration |
| `entryMaxLines`       | 300   | not a percentile                          | measured agent entry sizes across the multi-org-24 calibration set: median 136 lines, largest 301 across 12 agent entry files; bounds retained from the original calibration |
| `entryDuplicateRatio` | 0.9   | not a percentile                          | overlap coefficient; SupaControl CLAUDE.md and GEMINI.md measured at 99.3 percent identical in the original calibration (2026-12-03), both still in the multi-org-24 set     |
| `envBlockerPercent`   | 50    | not a percentile                          | policy: an undocumented majority of configuration makes setup impossible                                                                                                     |

The two entry line bounds share one provenance key, `entryLines`, and the Markdown report prints them as one row. The full provenance strings, naming the set, its size, and the measurement date for every threshold, are in `evals/thresholds.json`.

The two rate thresholds were first derived on 2026-12-03 over 18 `qubitquilt` repositories (320 and 114), and held those values through the 2026-12-05 and 2026-12-15 re-derivations. The widening to 24 repositories moved `pathMissingPer1k` from 320 to 200; `pathAmbiguousPer1k` held at 114. `pnpm calibrate` runs the measurement and prints the per-repository distribution by class, the pooled and per-class percentiles, the stability ranges, and the score of every repository under the thresholds it derives.

The percentile is the value at the rank `floor(0.75 * n)`, one-based, so the threshold is always a value that was measured. With twenty-four repositories the rank is the eighteenth, and the threshold is the eighteenth smallest value in the set.

Read the stability ranges before quoting a threshold. `pathMissingPer1k` at 200 does not move under any single removal (leave-one-out 200-200), but its bootstrap interval runs 133-483: resampled sets regularly derive a materially different line. `pathAmbiguousPer1k` at 114 moves to 102 when one repository leaves, with a bootstrap interval of 77-286. Both thresholds are one measured distribution apart from looking different, which is what a sample of 24 with several tiny claim counts buys.

One transparency note on the entry bounds: the largest measured agent entry file, SupaControl's `CLAUDE.md` at 301 lines, sits one line past the retained maximum of 300, so that repository fails `entry-size` by a line under thresholds calibrated partly on it. The bound is not chased upward to absorb it (see the re-derivation rule). The check also examines `README.md` and `CONTRIBUTING.md`, whose sizes were not the measured set for the bound: SupaControl's are 616 and 1029 lines and fail it too. That is the check working as written, recorded here so the retained bound is never mistaken for a description of every root document in the set.

The CLI reads this file through `loadThresholds` in `packages/cli/src/thresholds.ts`, which merges the file over the built-in defaults from `defaultThresholds()` in `packages/core/src/score.ts`. The built-in defaults are generated from the same calibration output into `packages/core/src/threshold-defaults.ts` by `pnpm calibrate --write`, which rewrites both files together, and a test asserts they agree, provenance strings included. When `evals/thresholds.json` is missing the scan falls back to those defaults, and the scorecard says so (`thresholdSource: "built-in-defaults"`, named in the Markdown calibration block). There is no second calibration hiding in the fallback.

## The measured scores

These are the scores the 24 calibration repositories scored on 2026-12-15, with the thresholds in the table above in force. The table is the output of the full re-scan `pnpm calibrate` ran to re-derive the thresholds: every published count comes from the current scanner over the current set.

| Repository               | Score | Level |
| ------------------------ | ----- | ----- |
| boop                     | 87    | L3    |
| wave-1-finding-identity  | 87    | L3    |
| pixel-quest              | 77    | L1    |
| openchamber-booppr       | 76    | L4    |
| openchamber-kaneo        | 76    | L4    |
| openchamber              | 74    | L2    |
| qubit-quillt-web         | 72    | L2    |
| GitLucky                 | 69    | L3    |
| pr-viewer                | 69    | L4    |
| SupaControl              | 69    | L2    |
| project-nomad            | 68    | L1    |
| palletsmith              | 67    | L4    |
| booppr-web               | 65    | L1    |
| career-canvas            | 65    | L2    |
| ai-investment-calculator | 61    | L1    |
| runpacks                 | 56    | L2    |
| dotfiles                 | 56    | L2    |
| i-have-adhd              | 56    | L1    |
| kubernetes-skill         | 55    | L2    |
| nvr-backup               | 54    | L1    |
| chore-tracker            | 47    | L1    |
| dayone-monorepo          | 46    | L2    |
| mindful-mosaic           | 44    | L1    |
| simple-scavenger-hunt    | 37    | L1    |

Derived from the table above: the lowest score is 37, the highest is 87, the mean is 63.9, and the median is 66. The spread matters more than the mean. A 50-point gap means the tool separates a well-documented repository from a poorly documented one, which is the behaviour it needs to rank work.

Only one of the original eighteen scores moved under the widened thresholds: `simple-scavenger-hunt` went from 43 to 37, because its missing-path rate of 320 per 1000 passed the previous threshold and fails the widened one at 200. The other seventeen held their scores, and the six added repositories score between 55 and 74, inside the existing spread rather than outside it.

Two historical notes on how the original eighteen reached these values. When the path label and command group fixes landed, `boop` and `wave-1-finding-identity` each went from 78 to 87: both carried the same two false positives, the same defect class in two repositories, and the thresholds did not move because the fixes change per-repository rates without changing where the distribution falls. When the git clone scope fix (#37) landed, `chore-tracker` went from 57 to 47, `dayone-monorepo` from 53 to 46, and `mindful-mosaic` from 54 to 44; the thresholds did not move, because no rate threshold counts commands.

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

## Probe runs on openchamber and palletsmith

The openchamber suite is written and every gold entity in it is verified in
the repository's own code. On 2026-12-15 it ran once against
`openchamber` with `deepseek-flash`: 12 probes, 12 correct, coverage 1,
no trips, $0.011. The report is `evals/probe-runs/openchamber-deepseek-flash.json`.
The derived suite on `palletsmith` ran the same day with the same model:
2 probes, 2 correct, no trips, under a cent (`evals/probe-runs/palletsmith-deepseek-flash.json`).

These are single full-arm runs, not pilots: no documentation arms, no
repeats, one model. They exist so the probe thresholds below are derived
from more than one repository. The repository and what the static tier and
the decision tier found on openchamber are in
[openchamber-openchamber.md](openchamber-openchamber.md).

### The probe thresholds

`probeCoverageMin`, `probeSuccessMin`, and `probeTripMax` are re-derived by
`pnpm calibrate` from every committed probe observation: the full arm of
each pilot report under `evals/pilots/` and each probe report under
`evals/probe-runs/`. The rule matches the rate thresholds: the 75th
percentile of surface coverage and of full-arm success, and the maximum
observed trip rate.

At the 2026-12-15 widening the observations were five runs on three
repositories (three boop pilots, one openchamber probe run, one
palletsmith probe run), and every one measured full success, full
coverage, and no trips. The derived thresholds therefore stay at the
ceiling: 1, 1, and 0. They are no longer a perfection bar read off three
runs on one repository, but the measured distribution so far is genuinely
perfect, and a threshold below the measured distribution would be a policy
choice wearing a measurement's clothes.

Two properties of the pooling are worth stating because they decide when
the ceiling breaks. The pool is runs, not repositories: the three boop
pilots are three of the five observations, so boop weighs three times the
others, and committing a rerun of the same repository and model weighs it
again. And at five runs the p75 rank is the third value, so one imperfect
run (even two) is absorbed and the coverage and success thresholds stay at
1; it takes three imperfect runs in five before the p75 drops. Only the
trip maximum moves on the first imperfect run. Excluded files (a suite
file beside its report, a run with unverified outcomes, an unreadable
report) are counted and named by `pnpm calibrate` on every run, so the
pool cannot shrink silently.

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

The chore-tracker case is now reported. Its README clones `chore-tracker` itself, which is a setup instruction, so the testing block that follows is checked: `npm run test`, `npm run test:watch` and `npm run test:coverage` do not resolve, because the package declares no `test` script at all. Before the fix (#37), any `git clone` line made the whole document external scope, and seven of the eighteen repositories carried such a line in an always-loaded document, so every command claim in those documents was cosmetic and never failed a check. The scope is now the fenced block that holds the clone, and only when the clone names another repository.

## The re-derivation rule

Thresholds are calibration outputs. They live in `evals/thresholds.json` with a provenance string, are generated into the built-in defaults in `packages/core/src/threshold-defaults.ts` from the same measurement, and are re-derived as the calibration set grows.

The rule in practice:

1. Add the new repository to the set and scan it with the current thresholds.
2. Recompute the measured distribution over the full set, split by language and layout class.
3. Read the per-class percentiles before pooling. If one pooled line cannot describe the classes, say so here instead of averaging the difference away.
4. Re-derive each percentile threshold from the pooled distribution, with its leave-one-out and bootstrap stability ranges.
5. Update `evals/thresholds.json`, including the provenance string, which names the set, its size, and the date. `pnpm calibrate --write` regenerates the built-in defaults from the same output; a test fails if the two disagree.
6. Re-scan the whole set, because a changed threshold changes every score that depends on it.
7. Update the score table above from the re-scan output.

A threshold may not change without the calibration set that produced it changing. A threshold may not be added without a measurement behind it.

The same rule applies to the pillar weights and the band weights. They live in `packages/core/src/score.ts` and are policy, but they are measured for sensitivity. The measurement is in [methodology.md](methodology.md): moving any single pillar weight by plus or minus 20 percent changes the score by at most 4 points on this set. If a weight changes, that measurement is re-run and this file is updated.

## The known limitation

The widened set removes the single-organisation bias and keeps three others.

**One pooled threshold set does not describe every class.** Measured on 2026-12-15, the per-class 75th percentile for missing paths is 483 per 1000 for `typescript-monorepo` (8 repositories) against 158 for `typescript-single-package` (11), with the pooled line at 200. The pooled threshold therefore sits inside the single-package class's typical range and well below the monorepo class's: a monorepo fails `path-missing-rate` at a rate a single-package repository passes with. The pooled line is kept, because the alternative on eight and eleven observations is two thresholds fitted to samples too small to trust, but it is a compromise across classes, not a description of each. The ambiguous-path rates are closer (156 monorepo, 77 single-package, 114 pooled) and carry the same caveat in weaker form.

**Several classes are single repositories.** `go-monorepo`, `docs-site`, and `shell` hold one repository each, and `docs-only` holds two. Their per-class percentiles are single values (or two), reported so the pooling is visible, not because one repository defines a class.

**Small claim counts make coarse rates.** A repository with three path claims reports a missing rate of 0, 333, or 667 per 1000 and nothing between. Several calibration repositories sit in that range, and they pull the percentile in steps. The bootstrap intervals in the thresholds table are wide for exactly this reason.

The consequence for use: the thresholds are fit to this set of 24 repositories across four organisations and are still not a general benchmark. **Quote them with their stability ranges and their per-class split, or do not quote them.** A threshold fitted on one set of repositories and applied to another's will produce failures that say more about the sample than about the repository.

The scores in the table above carry the same caveat. They are valid as a ranking within the set, measured on one day, with one tool version.

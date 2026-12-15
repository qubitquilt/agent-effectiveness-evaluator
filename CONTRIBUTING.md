# Contributing

## Setup

```sh
pnpm install
pnpm build
```

The project targets Node 26 and pnpm 12. There are no runtime dependencies.

## Before you open a pull request

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm eval
pnpm format:check
```

`pnpm eval` is the gate that matters. It runs the fixture suite, reports
per-fixture recall and precision, and fails when a fixture drifts. A change to
the path or command grammar must add or update a fixture that proves the new
rule, including the rule that keeps a false positive out.

## Adding a check

1. Add the id to `CheckId` in `packages/core/src/types.ts`.
2. Implement it in `packages/static/src/checks.ts` and return a `CheckResult`.
3. Decide which band it examines. The band is the exposure weight.
4. Plant the defect in a fixture under `evals/fixtures/` and write the gold
   file so the fixture demands the finding.
5. Write the check contract in `docs/checks.md`.

A check that cannot run on a repository must be reported as not applicable. It
must not be reported as a failure.

## Changing a threshold

Thresholds are calibration outputs. They live in `evals/thresholds.json` with
a provenance string that names the calibration set and the date. Do not change
a number without re-deriving it from the calibration set, and do not add a
threshold without a measurement behind it.

## Changing the score

The pillar weights and the band weights are in `packages/core/src/score.ts`.
They are policy, and they are measured for sensitivity: moving one pillar
weight by 20 percent changes the score by at most 4 points across the
calibration set. If you change a weight, re-run that measurement and update
`docs/calibration.md`.

That change will also move this repository's own score, and the self-scan
job fails when the score drops below the committed baseline in
`aee-baseline.json` or a new blocker appears. If the drop is intended,
regenerate the baseline with `aee baseline . --out aee-baseline.json` (then
`npx prettier --write aee-baseline.json`) and commit it in the same pull
request.

## Style

No emoji. No em dash or en dash. Plain technical prose. Short sentences.
Run `pnpm format` before committing.

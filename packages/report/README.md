# @aee/report

Turns a repository model and a static analysis into a scorecard, and a
scorecard into Markdown.

## What it holds

- `src/scorecard.ts` - the scorecard assembly and the input digest.
- `src/markdown.ts` - the human-readable report.
- `src/probe.ts` - the pilot report merged into the comprehension checks.
- `src/decisions.ts` - the decision report merged into `env-required-documented`.
- `src/claims.ts` - the claim report merged into `env-defaults-accurate`, and
  the documented optional variables checked against the decision report in
  `env-optional-accurate`.

## The input digest

The digest covers the documentation text, the inventories, the thresholds, and
the tool version. It deliberately excludes timestamps and file modification
times, so the same repository content always produces the same score.

## The report order

The verdict, then what blocks the next level, then the evidence. Nothing that
does not change a decision appears above the blocking list.

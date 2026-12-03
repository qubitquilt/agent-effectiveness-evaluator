# @aee/pilot

The experiment: run the same probe suite against three arms of the same
repository and report what the documentation bought.

## What it holds

- `src/arms.ts` - the three arms, and the materialisation of each one.
- `src/run.ts` - running the suite once per arm, and the contribution report.

## The arms

| Arm        | What is present                                               |
| ---------- | ------------------------------------------------------------- |
| `full`     | The repository as it is committed                             |
| `no-entry` | The repository without the root document an agent loads first |
| `no-docs`  | The repository without a single documentation file            |

`full` minus `no-entry` is what the entry document bought. `no-entry` minus
`no-docs` is what the rest of the documentation bought.

## Why a single run is not enough

An agent can read `package.json` and know that `pnpm test` runs the tests,
with no documentation in sight. A score from one arm measures the model. The
arms differ only in what documentation is present, so the difference between
them is the documentation.

## Why the committed tree

Each arm is materialised with `git archive`, so every arm of every repository
is the same bytes, and a rerun reproduces the measurement. A repository that
is not under git falls back to a copy of the working tree.

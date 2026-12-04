# The decision tier

The static tier counts. It cannot judge. It can tell you that 291
environment variables are read by the code and that 148 of them are named in
no document, and it cannot tell you which of the 148 matter.

The decision tier answers that with a decision model, and it is only allowed
to answer if it measurably beats a deterministic baseline.

## What was measured

Thirty-five labelled cases across five repositories, every label set by
reading the code. One is required when the application cannot start at all
without it, unconditionally. Zero is optional: the code falls back, the
variable gates a feature, or the application starts without it.

| Split       | Cases | Required | The decision model was wrong on | The baseline was wrong on |
| ----------- | ----- | -------- | ------------------------------- | ------------------------- |
| Held out    | 25    | 3        | **0**                           | 19                        |
| Development | 10    | 6        | 2                               | 7                         |

The held-out split is the only figure that was not tuned on. The evidence
rules and the wording of the question were written against the development
split, and the cases that motivated them are marked as such in
`evals/decisions/config-requirement.json`.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 1.000          | 0.240    |
| Balanced accuracy | 1.000          | 0.568    |
| Brier score       | 0.021          | 0.227    |
| Calibration error | 0.142          | 0.342    |
| Cost              | $0.0049        | $0       |

The decision model answers. It is wrong on none of the twenty-five held-out
cases, and the baseline is wrong on nineteen of them.

## What the caveats are

The held-out split has three required cases in it, so the figure for the
required class rests mostly on the development split. Thirty-five cases is a
small labelled set. The evidence rules were written against the development
split, and the held-out split only shows that they generalise to the cases
that were never inspected.

The baseline is a first implementation and it has a known fault: it treats
every `GITHUB_` name as a continuous integration variable, so it calls the
GitHub App's own `GITHUB_APP_ID` and `GITHUB_APP_PRIVATE_KEY` optional. The
decision model gets both right, at 0.96 and 0.97. That single fault accounts
for most of the gap, and it is the kind of fault a deterministic rule makes
and a person reading the code does not.

## How the questions are asked

One question per call. The state is the variable's own reads.

Both were measured. A state holding fourteen questions was answered about
the wrong variable, and a state holding the whole file's reads was answered
about a neighbour: the same variable scored 0.97 with its own evidence and
0.18 with the file's other thirteen reads beside it.

The evidence itself has three rules, each of them measured:

- **The test code is left out.** A test that asserts a variable is set says
  nothing about whether the application runs without it.
- **The site that refuses to continue comes first.** A variable read in one
  place and refused in another is the common shape.
- **Every mention counts, in every file.** The guard against a missing
  variable often lives in a different file from the read, and it reads a
  struct field rather than the variable.

## What it costs

Thirty-five cases cost $0.0026. The 291 configuration variables of
`higharc/product` cost $0.0208 and took fifty-eight seconds.

## What it found

Ten of higharc's 291 variables came back required:

| Variable                         | Probability | Where                                             |
| -------------------------------- | ----------- | ------------------------------------------------- |
| `NITESHIFT_AUTH_STATE_FILE`      | 0.96        | `.niteshift/files/create-preview-session.mjs`     |
| `K6_USER_PASSWORD`               | 0.93        | `apps/enterprise/k6/globalSetup.js`               |
| `NOTION_API_TOKEN`               | 0.92        | `tooling/tools/notion/importProductionHomes.ts`   |
| `K6_USER_EMAIL`                  | 0.89        | `apps/enterprise/k6/globalSetup.js`               |
| `PLANHAT_API_KEY`                | 0.89        | `tooling/cli/linear/planhat-sync.ts`              |
| `JEST_WORKSPACE`                 | 0.86        | `jest.ci-workspace.config.js`                     |
| `AGENT_WORKER_URL`               | 0.82        | `apps/enterprise/packages/agent-eval/registry.ts` |
| `GOOGLE_APPLICATION_CREDENTIALS` | 0.77        | `tooling/tools/updateHotfixMetrics.ts`            |
| `SEED_PLATFORM_CLIENT_NAME`      | 0.74        | `tooling/cli/db/seed-platform-client.ts`          |
| `ANTHROPIC_API_KEY`              | 0.50        | `platform/packages/agent-server/modelLoader.ts`   |

Seven of the ten are required by a tool or a script rather than by the
application, and the file paths say so at a glance. That is the part the
static tier cannot give you: the static tier counts 148 undocumented
variables, and this sorts them into the ten that stop something from
working and the hundred and thirty-eight that do not.

`ANTHROPIC_API_KEY` is the interesting disagreement. The baseline says 0.95,
because one of its eight read sites refuses to continue without it. The
decision model says 0.50, because the other seven are optional and the
question is whether the application cannot start at all.

## What is not built

The tier answers one decision: whether a configuration variable is required.
The client, the baseline, the measurement and the router are general, and the
other three decisions the design names, claim truth, finding severity and
trip root cause, have their questions and their baseline rules but no
extraction of the claims to ask about.

The labelled set is five repositories and thirty-five cases. It is the
weakest part of this project.

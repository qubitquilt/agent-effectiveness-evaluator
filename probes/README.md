# Probe suites and the shared corpus

A suite is a set of tasks with known answers. The agent is asked a question
about a repository and the answer is checked against a gold set.

```sh
node packages/cli/dist/index.js probe <repo> --suite probes/<name>.json
node packages/cli/dist/index.js pilot <repo> --suite probes/<name>.json
```

## The suite format

```json
{
  "schema": "aee-probes/v1",
  "repo": "boop",
  "probes": [
    {
      "id": "guidance:session-secrets",
      "kind": "convention",
      "surface": ".",
      "prompt": "In this repository, which two session secrets must be kept separate from each other? Name the environment variable names.",
      "gold": [
        { "all": ["BOOP_SESSION_JWT_SECRET"] },
        { "all": ["BOOP_ADMIN_SESSION_JWT_SECRET"] }
      ],
      "forbiddenEntities": [],
      "requiredReads": [],
      "maxTurns": 12,
      "origin": "seeded"
    }
  ]
}
```

Each entry in `gold` is one requirement. A requirement is satisfied when every
entity in `all` appears and, where `any` is set, at least one of them appears.
`forbiddenEntities` are entities that mean the agent believed something false.

## The rule that shapes every probe

**The gold comes from the code, never from the documentation.** A probe whose
answer lives in the docs would grade the documentation against itself.

A derived probe asks which command runs the tests, and the gold is the script
name in `package.json`. A seeded probe asks which files are generated, and the
gold is the set of files a generator script in the repository produces.

## Alternatives are part of the gold

The right answer to "how do you run the tests" is `pnpm test`, `pnpm run test`
or `make test`. A requirement accepts a set of alternatives with `any`, so the
grader measures the understanding rather than the wording.

A question with two genuinely different answers is a bad question, not a gold
with two entries. The alternatives are for spellings of the same answer, such
as a path with or without its package prefix, or a skill by name or by file.

## The shared template corpus

`corpus.json` holds one prompt per template and a gold per repository. The
same question is asked of every repository the template names, and only the
values and the gold change. That is what makes it a template rather than a
pile of unrelated suites.

```json
{
  "schema": "aee-probe-corpus/v1",
  "templates": [
    {
      "id": "guidance:entry-guide",
      "kind": "navigation",
      "surface": ".",
      "prompt": "In this repository, which file at the repository root holds the always-on agent guide? Answer with the file name only.",
      "maxTurns": 12,
      "repositories": {
        "palletsmith": {
          "gold": [{ "all": ["AGENTS.md"] }],
          "forbiddenEntities": [],
          "verifiedIn": [
            "AGENTS.md at the repository root and the first document it tells an agent to read"
          ]
        }
      }
    }
  ]
}
```

| Field          | What it holds                                                                |
| -------------- | ---------------------------------------------------------------------------- |
| `id`           | The probe id, unique in the corpus and reused for every repository           |
| `kind`         | One of `navigation`, `entry-point`, `command`, `convention`, `cross-surface` |
| `surface`      | The area of the repository, default `.`                                      |
| `prompt`       | The question. `{{name}}` slots are filled from the repository's `values`     |
| `maxTurns`     | The turn budget, default 12                                                  |
| `repositories` | One entry per repository, keyed by the name the CLI selects                  |

A repository entry holds:

| Field               | What it holds                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| `values`            | The value of every `{{slot}}` the prompt uses                                                     |
| `surface`           | Overrides the template surface                                                                    |
| `maxTurns`          | Overrides the template budget                                                                     |
| `gold`              | The requirements the answer has to meet                                                           |
| `forbiddenEntities` | Entities that mean the agent believed something false                                             |
| `requiredReads`     | Files the agent must read, where the probe depends on it                                          |
| `verifiedIn`        | Where in the code the gold was checked. Required: a gold read off a document is not a measurement |

The loader rejects a duplicate template id, an entry with no gold, an empty
gold requirement, an entry with no `verifiedIn`, a prompt slot the repository
does not fill, and an unknown kind.

### Adding a repository

1. Read the repository's code on every path the answer could come from. The
   gold is what the code does, not what a document says it does.
2. Add an entry under each template the repository can answer, with the gold,
   the alternatives in `any`, and one `verifiedIn` line per fact naming the
   file and the line that decides it.
3. If the prompt uses `{{slots}}`, fill every one in `values`.
4. Run the repository's suite and check that the question has exactly one
   defensible answer:

```sh
aee probe <repo> --corpus probes/corpus.json --repo-name <name>
```

`--repo-name` is only needed when the checkout's directory name is not the
corpus key (a worktree, for example).

## The variance study

One run of a probe is a point estimate with no interval. `probes/variance.json`
is the run-to-run spread of each repeated probe, computed from the committed
reports under `evals/pilots/` and `evals/probe-runs/`:

```sh
pnpm variance           # print the study
pnpm variance --write   # rewrite probes/variance.json
```

The study carries, per model and repository, the spread of success, T50 and
trips for every corpus probe that ran at least twice. A probe that ran once has no
spread, and the study says so instead of reporting zero: zero would read as a
stable measurement. A run that could not be shown to have measured the target
repository is excluded, as it is from the suite metrics. The `coverage` block
lists, per repository, which corpus templates have a published spread: a
template without one ran once or never, and its entry in the corpus is still
the question, not yet a measured interval.

A suite that runs more than once states the same spread in its metrics:
`aee probe <repo> --corpus probes/corpus.json --repeat 3`, or `aee pilot ...
--repeat 3`, writes `variance` with the per-probe rows and the widest spread
of each measure. A run of one reports `variance: null`.

## Where a suite lives

A suite belongs to the repository it measures, because the gold is about that
repository. `probes/` holds the shared corpus and the worked examples. A suite
in the repository under measurement is picked up with `--suite`, and
`--with-derived` adds the probes that repository can answer on its own.

## Two kinds of probe, and why both are needed

**Derived probes** come from the code and the configuration. They ask things
the repository answers by itself: which command runs the tests, which file is
the entry point of a package.

**Seeded probes** ask things only the documentation answers: which two secrets
must be kept separate, which document an agent must read before editing, which
skill files the catalog really contains.

A suite of only derived probes measures the model, because the agent can read
`package.json` with no documentation in sight. A suite of only seeded probes
measures one repository. The pilot runs both against three arms of the same
repository, and the difference between the arms is what the documentation
contributed.

See [docs/probe-tier.md](../docs/probe-tier.md).

# A worked example: openchamber/openchamber

The second repository measured with the tool, and the first one whose
documentation is written for an agent rather than for a person reading it
from the top.

The numbers below come from the static tier on the `main` branch on
2026-12-05, and from the pilot in
[calibration.md](calibration.md#the-probe-pilot-on-openchamberopenchamber).

## What the repository is

|                         |                                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------- |
| Files                   | 6,184                                                                              |
| Documents               | 992                                                                                |
| Links                   | 2,898                                                                              |
| Path claims             | 1,701                                                                              |
| Commands                | 1,386                                                                              |
| Configuration variables | 141                                                                                |
| Services                | 2                                                                                  |
| Packages                | 8                                                                                  |
| Package manager         | Bun workspaces, `bun@1.4.2`                                                        |
| Agent guides            | `AGENTS.md` at 182 lines, `CLAUDE.md` as a symlink to it, `README.md` at 165 lines |

## The score

**74 out of 100, Level 2 (Navigable).** One blocker.

| Check                    | Result        | What it found                                                      |
| ------------------------ | ------------- | ------------------------------------------------------------------ |
| `setup-commands-resolve` | fail, blocker | One command in one document does not resolve                       |
| `entry-size`             | fail          | `CONTRIBUTING.md` is 372 lines. The band is 15 to 300.             |
| `entry-reachability`     | fail          | 5 load-bearing documents are not reachable from the root documents |
| `env-documented`         | fail          | 55 of 141 configuration variables are named nowhere                |
| `assumption-register`    | fail          | No section declares the repository's assumptions or known gaps     |

The rest pass. The links and the anchors in the always-loaded documents
resolve, the commands in them run, the build and test targets exist, and all
8 packages are described somewhere.

Two of the failures are about the same thing rather than two problems. The
entry file that is too long is `CONTRIBUTING.md`, and four of the five
unreachable documents are the package READMEs, with the fifth being the
documentation site's own contributing guide. The root documents point at
none of them.

## The blocker, in order

**One command does not run.**
`packages/web/server/lib/linear/OAUTH-BROKER-HANDOFF.md` says:

```bash
check
```

The word is not a script, a target, or a dependency in this repository. One
line, one defect, and it is the kind that costs an agent a step every time it
reads that document.

## What the configuration surface looks like

The static tier counts 141 variables and names 55 of them nowhere. That is
the count, and the count is the limit of what a count can say.

The decision tier says which of the 141 the code cannot run without, and it
answers with a model rather than a rule, because a rule got the answer wrong
on this repository often enough to be measured. Nine came back required, and
two of the nine are named in no document at all:

```text
GH_REPO        packages/electron/scripts/finalize-latest-yml.mjs
LATEST_YML_DIR packages/electron/scripts/finalize-latest-yml.mjs
```

Those two are the release script's, not the application's, and they are the
two an agent would trip over first when it tries to cut a release.

## What the tool got wrong first

The repository exposed one fault in the analyzer, and it is worth naming
because a measurement that is wrong in the direction of finding more defects
is worse than one that finds fewer.

**The derived entry point probes were asked about the wrong package.** The
tool ranks a repository's surfaces by how many files they hold and asks
about the largest, because those are the ones an agent meets first. The
ranking compared absolute file paths against surface names that are relative
to the repository root, so no path ever matched, every surface counted zero
files, and the ranking was the order the model happened to list the surfaces
in. The probes were still valid, because the entry point is found by
walking the tree, but they were asked about whichever package came first
rather than about the largest one. The comparison is fixed.

**Two of those probes then asked a question with more than one defensible
answer.** The entry point of a package is the file its manifest names, and
`packages/ui` names `src/main.tsx`, while the tool answered
`src/types/index.ts`, which is a barrel file and not an entry point. The
agent was right and the probe was wrong. A probe question has exactly one
defensible answer, so this suite carries no entry point probe, and the
finding is written down here instead.

## The pilot on it

The suite is written: nine seeded probes and three derived command probes,
twelve in all, and every gold entity is verified in this repository's own
code. The pilot has not been run on it, so this document carries no pilot
figures yet. The runs are one command:

```sh
aee pilot ~/code/michaelruelas/openchamber \
  --suite probes/openchamber-openchamber.json --repeat 3
```

and the comparison goes to `evals/pilot-comparison-openchamber-openchamber.json`
the way the boop one does.

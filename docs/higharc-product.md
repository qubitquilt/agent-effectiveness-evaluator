# A worked example: higharc/product

The first repository measured with the tool that is not a monorepo of the
tool's own organisation, and the first one large enough to break the
analyzers.

The numbers below come from the static tier on the `develop` branch on
2026-12-04, and from the pilot in
[calibration.md](calibration.md#the-probe-pilot-on-higharcproduct).

## What the repository is

|                         |                                                                              |
| ----------------------- | ---------------------------------------------------------------------------- |
| Files                   | 64,489                                                                       |
| Documents               | 744                                                                          |
| Surfaces                | 102                                                                          |
| Services                | 11                                                                           |
| Command targets         | 374                                                                          |
| Configuration variables | 291                                                                          |
| Package manager         | Yarn 4 workspaces                                                            |
| Agent guides            | `AGENTS.md` at 273 lines, `CLAUDE.md` as a pointer, `README.md` at 778 lines |

## The score

**62 out of 100, Level 1 (Oriented).** Two blockers.

| Check                    | Result        | What it found                                                                               |
| ------------------------ | ------------- | ------------------------------------------------------------------------------------------- |
| `env-documented`         | fail, blocker | 148 of 291 configuration variables are neither in an example file nor named in any document |
| `setup-commands-resolve` | fail, blocker | One command in one README does not resolve                                                  |
| `entry-size`             | fail          | `README.md` is 778 lines. The band is 15 to 300.                                            |
| `entry-reachability`     | fail          | 57 load-bearing documents are not reachable from the root documents                         |
| `service-documented`     | fail          | The `headless-db` service is described nowhere                                              |
| `assumption-register`    | fail          | No section declares the repository's assumptions or known gaps                              |
| `path-missing-always`    | fail          | `README.md:439` names `global/_colors.scss`, and no top-level `global` directory exists     |
| `path-ambiguous-rate`    | fail          | 140 paths per thousand resolve only if the reader guesses the root                          |

The rest pass. The links and the anchors in the always-loaded documents
resolve, the commands in them run, the build and test targets exist, and all
102 packages are described somewhere.

## The two blockers, in order

**The configuration surface is undocumented.** 291 variables are read by the
code and 148 of them are named nowhere. An agent that has to configure this
repository is guessing. This is the largest single gap the tool found, and it
is the one that decides whether the repository is ready for agentic work.

**One command does not run.**
`platform/packages/image-optimization/README.md` says:

```bash
yarn workspace @higharc/image-optimization test
```

The package declares `test:ci`. There is no `test`. One line, one defect, and
it is the kind that costs an agent a step every time it reads that document.

## What the tool got wrong first

The repository exposed two faults in the analyzers, both fixed, and both worth
naming because a measurement that is wrong in the direction of finding more
defects is worse than one that finds fewer.

**Thirty five of the thirty six unresolvable commands were one grammar
error.** `yarn workspace <package> <script>` names a script of that package,
not of the repository. The analyzer treated the package name as a script name
and reported every one of them as missing. The package scripts are now
collected per package and checked against the package they name.

**Twenty four undocumented packages were a vendored Python standard
library.** `tooling/tools/FBX2glTF/blender/5.0/python/lib/python3.11/site-packages`
is a copy of the standard library that ships inside a tool directory. It is
not a surface of this repository. Vendored trees are now excluded.

A third fault was in the probe rather than in the analyzer, and the agent
found it. See the calibration document.

## What the pilot found

Ten probes, three arms, three repeats, three models, 270 runs, $5.88.

The full arm is near perfect for every model, which says the documentation
covers this repository well enough for an agent to find everything it was
asked for. The documentation is worth between nothing and a third of the
success rate depending on the model, and it is worth two to three times the
speed for two of the three.

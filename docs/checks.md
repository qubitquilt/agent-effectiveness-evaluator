# Check contracts

This file is the contract of every check AEE evaluates. Each section states the pillar, the band, the exact pass condition, the denominator when the check is a rate, and what a failure means for an agent working in the repository.

Two rules apply to every check.

**A finding is a root cause, not an instance.** Where a defect class has many instances in one repository, the check result names the class and the detail carries the count or the list. Forty undocumented configuration variables are one `env-documented` finding with forty names behind it, not forty findings. An agent trips once, on the missing document.

**A check that cannot run is not a failure.** When the repository has no services, no configuration variables, or no package surfaces, the check reports `applicable: false` and is excluded from its pillar. It never contributes a zero.

## Summary

| Check                     | Pillar        | Band   | Level gate | Applies when                                                              |
| ------------------------- | ------------- | ------ | ---------- | ------------------------------------------------------------------------- |
| `entry-present`           | orientation   | repo   | 1          | Always                                                                    |
| `agent-entry-file`        | orientation   | repo   | none       | Always                                                                    |
| `entry-size`              | orientation   | always | none       | At least one agent entry file exists                                      |
| `entry-duplication`       | orientation   | always | none       | More than one agent entry file exists                                     |
| `entry-reachability`      | orientation   | always | 4          | At least one root entry exists                                            |
| `link-integrity-always`   | accuracy      | always | 2          | At least one root entry exists                                            |
| `link-anchor-always`      | accuracy      | always | 5          | At least one root entry exists                                            |
| `path-missing-always`     | accuracy      | always | 2          | At least one root entry exists                                            |
| `command-claim-always`    | accuracy      | always | 3          | At least one root entry exists                                            |
| `path-missing-rate`       | accuracy      | active | none       | At least one path claim in the repository                                 |
| `path-ambiguous-rate`     | accuracy      | active | none       | At least one path claim in the repository                                 |
| `env-documented`          | accuracy      | repo   | 5          | At least one configuration variable in non-test code                      |
| `env-required-documented` | accuracy      | repo   | none       | A decision report for the repository is merged in                         |
| `env-defaults-accurate`   | accuracy      | repo   | none       | A claim report for the repository is merged in                            |
| `env-optional-accurate`   | accuracy      | repo   | none       | A claim report with optional claims, and a decision report, are merged in |
| `setup-commands-resolve`  | actionability | active | 3          | Always                                                                    |
| `build-test-targets`      | actionability | repo   | 3          | Always                                                                    |
| `lint-command-declared`   | actionability | repo   | none       | Always                                                                    |
| `service-documented`      | coverage      | repo   | 4          | At least one service                                                      |
| `surface-documented`      | coverage      | repo   | 4          | At least one package surface                                              |
| `assumption-register`     | coverage      | repo   | none       | Always                                                                    |

The band column is the exposure weight the score applies. It is the weight of the class of defect, not of the document the instance happened to sit in.

---

## `entry-present`

|                     |                                                      |
| ------------------- | ---------------------------------------------------- |
| Pillar              | orientation                                          |
| Band                | repo                                                 |
| Level gate          | 1, Oriented                                          |
| Applies when        | Always                                               |
| Denominator         | Not a rate check. A boolean over the root entry set. |
| Severity on failure | blocker                                              |

**Pass condition.** The repository root contains at least one of `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `README.md`, `CONTRIBUTING.md`, `.cursorrules`.

**What a failure means for an agent.** There is nothing at the root to load. The agent starts by listing directories and guessing which convention document applies, and everything it infers from the tree is a guess it presents as a fact. This check is a registered blocker: a repository without a root document is unfit for agentic work as it stands.

## `agent-entry-file`

|                     |                                                       |
| ------------------- | ----------------------------------------------------- |
| Pillar              | orientation                                           |
| Band                | repo                                                  |
| Level gate          | none                                                  |
| Applies when        | Always                                                |
| Denominator         | Not a rate check. A boolean over the agent entry set. |
| Severity on failure | none recorded                                         |

**Pass condition.** The repository root contains at least one of `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules`.

Note that `README.md` and `CONTRIBUTING.md` satisfy `entry-present` but not this check. A human README explains what the product is. An agent guide states the operating contract: the commands that work, the conventions that hold, and where to look. An agent that only has the README has to derive the contract from the code.

**What a failure means for an agent.** The agent loads a document written for a reader who already knows the project, and it infers the conventions from whatever it finds first.

## `entry-size`

|                     |                                                                        |
| ------------------- | ---------------------------------------------------------------------- |
| Pillar              | orientation                                                            |
| Band                | always                                                                 |
| Level gate          | none                                                                   |
| Applies when        | At least one agent entry file exists                                   |
| Denominator         | Not a rate check. Evaluated per root entry file.                       |
| Severity on failure | degrade when the file is too long, cosmetic when the file is too short |

**Pass condition.** No root entry file exceeds `entryMaxLines`, which is 300.

Two details of the implementation change what this check actually enforces.

A file shorter than `entryMinLines`, which is 15, produces a cosmetic finding. A check fails only on findings of severity `degrade` or `blocker`, so a file that is too short is recorded and reported but does not fail the check. The enforced half of the contract is the upper bound.

A pointer file is skipped entirely. A file of at most three lines that contains a line matching `@<something>` is a stub that delegates elsewhere, and it is not measured for size.

**What a failure means for an agent.** An entry document longer than the budget competes with the agent's own context and with the code it has to read. The agent reads the first part of the document and misses the part that names the conventions.

## `entry-duplication`

|                     |                                                                   |
| ------------------- | ----------------------------------------------------------------- |
| Pillar              | orientation                                                       |
| Band                | always                                                            |
| Level gate          | none                                                              |
| Applies when        | More than one agent entry file exists                             |
| Denominator         | Not a rate check. Evaluated over every pair of agent entry files. |
| Severity on failure | degrade                                                           |

**Pass condition.** For every pair of agent entry files, the overlap coefficient between their line sets is at most `entryDuplicateRatio`, which is 0.9.

The line sets hold the distinct trimmed lines of more than 20 characters. The coefficient is the intersection divided by the smaller of the two line counts, not by the union. The difference matters: two files that differ only in their title line are one file duplicated under two names, and the union measure would dilute that.

A pair above the threshold fails the check, and the detail names both files and the measured percentage.

**What a failure means for an agent.** The same guidance lives under two names. A fix applied to one file silently misses the other, and the agent loads whichever copy it happened to open first. On the calibration set, one repository carries `CLAUDE.md` and `GEMINI.md` at 99.3 percent identical, which is the case this threshold was derived from.

## `entry-reachability`

|                     |                                                                     |
| ------------------- | ------------------------------------------------------------------- |
| Pillar              | orientation                                                         |
| Band                | always                                                              |
| Level gate          | 4, Complete                                                         |
| Applies when        | At least one root entry exists                                      |
| Denominator         | Not a rate check. A boolean over the set of load-bearing documents. |
| Severity on failure | degrade                                                             |

**Pass condition.** Every load-bearing document is reachable from the root entries by following markdown links.

Reachability starts at the root entries and follows links to other documents in the repository. A document is load-bearing when it is not reached and it is either the `README.md` of a package surface or its path matches `architecture`, `development`, or `contributing` (case-insensitive).

**What a failure means for an agent.** The agent starts at the root, follows what the root points at, and never arrives at the document that explains how the pieces fit together. It then edits code it does not understand, and the design document never enters the context at all.

## `link-integrity-always`

|                     |                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Pillar              | accuracy                                                                                                                     |
| Band                | always                                                                                                                       |
| Level gate          | 2, Navigable                                                                                                                 |
| Applies when        | At least one root entry exists                                                                                               |
| Denominator         | Not a rate check. A boolean over the always-band link set. The repository-wide link count is reported in the coverage block. |
| Severity on failure | degrade for a broken link in an always-band document, cosmetic elsewhere                                                     |

**Pass condition.** Every relative markdown link in an always-band document resolves to a file that exists inside the repository.

A broken link in an always-band document is a degrade finding and fails the check. A broken link in any other document is a cosmetic finding: it is recorded in the findings, and it does not fail this check. The always-band document is loaded on every task, so its links are the ones that matter.

Links are excluded from the check when they carry the scheme `http`, `https`, `mailto`, `tel`, or `data`, when the target is only a fragment, when the target starts with `@/`, or when the target contains `...`.

**What a failure means for an agent.** The agent follows a link from the document it was told to trust, gets nothing, and either stops or invents the target. The link is in the root document, so the failure happens on every task.

## `link-anchor-always`

|                     |                                                                                                                                  |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Pillar              | accuracy                                                                                                                         |
| Band                | always                                                                                                                           |
| Level gate          | 5, Trustworthy                                                                                                                   |
| Applies when        | At least one root entry exists                                                                                                   |
| Denominator         | Not a rate check. A boolean over the always-band anchor set. The repository-wide anchor count is reported in the coverage block. |
| Severity on failure | degrade for a stale anchor in an always-band document, cosmetic elsewhere                                                        |

**Pass condition.** Every anchor fragment in an always-band document matches a heading in the target file.

A stale anchor in an always-band document is a degrade finding and fails the check. A stale anchor in any other document is a cosmetic finding: it is recorded, and it does not fail this check.

A heading is slugged the way GitHub slugs it: lowercased, the characters `` ` ``, `*`, `_`, `~` removed, other punctuation removed, and whitespace turned into hyphens. Fenced code blocks are stripped before the headings are read, so a `#` inside a code block is not a heading.

**What a failure means for an agent.** The agent lands on the right file but at the wrong place, or on a page that no longer holds the section it was sent to. A renamed heading breaks every anchor that pointed at the old one, silently, and the agent cannot tell that it missed the instruction.

## `path-missing-always`

|                     |                                                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Pillar              | accuracy                                                                                                                       |
| Band                | always                                                                                                                         |
| Level gate          | 2, Navigable                                                                                                                   |
| Applies when        | At least one root entry exists                                                                                                 |
| Denominator         | Not a rate check. A boolean over the always-band claim set. The repository-wide claim count is reported in the coverage block. |
| Severity on failure | degrade                                                                                                                        |

**Pass condition.** Every path-shaped value in a backtick span in an always-band document resolves to an existing file.

Path-shaped means the value passes the grammar described under [the exclusion rules](#the-path-exclusion-rules). The resolution order is described under [the resolution cascade](#the-path-resolution-cascade).

**What a failure means for an agent.** The agent is told, in the document it loaded first, to read a file that does not exist. It searches for a near match, finds one with a different name, and edits that instead.

## `command-claim-always`

|                     |                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Pillar              | accuracy                                                                                                                           |
| Band                | always                                                                                                                             |
| Level gate          | 3, Actionable                                                                                                                      |
| Applies when        | At least one root entry exists                                                                                                     |
| Denominator         | Not a rate check. A boolean over the always-band command set. The repository-wide command count is reported in the coverage block. |
| Severity on failure | degrade                                                                                                                            |

**Pass condition.** Every command claim in an always-band document resolves, and every manifest path claim exists.

A command resolves when its target is a package.json script, a Makefile target, a justfile recipe, a turbo task, a compose service, or a dependency binary. A manifest path claim resolves when the file exists at the repository root or relative to the document that holds it.

Where the command was written decides how much it counts.

| Where the command appears                                | Severity | Counts |
| -------------------------------------------------------- | -------- | ------ |
| A shell code block                                       | degrade  | Yes    |
| Inline in prose                                          | cosmetic | No     |
| In the same block as a `git clone` of another repository | cosmetic | No     |

A command in a shell block is something to run, so an unresolvable one is a degrade finding and fails the check. A command mentioned in prose is often an example quoted to make a point, so it is informational.

The scope of an external clone is the fenced block that holds it, and no wider. A block that clones another repository and then runs commands inside the clone is not making a false claim about this one, so those commands are cosmetic. Commands in every other block are checked normally, whatever the document also clones.

Cloning this repository is a setup instruction, not an external scope. A clone target resolves to this repository when the repository name in the target matches the name the root package declares, ignoring the owner and compared case-insensitively: `https://github.com/your-username/chore-tracker.git` clones `chore-tracker`, whoever the owner is written as. The checkout directory name never counts, because the score must not depend on where the repository sits on disk. A target that names no repository, such as `<repo-url>`, counts as another repository within its block. A `git clone` mentioned in prose creates no scope at all.

The exemption ends at the block boundary. Dropping it altogether, so that every unresolvable command failed whatever else the document quotes, was evaluated against the `no-false-positives` fixture and rejected: a fenced setup block for another project is the one place where an unresolvable command is not a claim about this repository, and reporting it there teaches readers to ignore the check.

A manifest path claim is graded differently. A path that does not exist but whose file name exists somewhere else in the repository is cosmetic, because the reader can find the file. A path whose name exists nowhere is degrade in a shell block, and cosmetic inline in prose, like every other command.

**What a failure means for an agent.** The agent copies the command out of the guide, runs it, and it fails. The agent cannot tell whether the repository is broken or the guide is wrong, and it reports the difference as a repository defect.

## `path-missing-rate`

|                     |                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| Pillar              | accuracy                                                                                                       |
| Band                | active                                                                                                         |
| Level gate          | none                                                                                                           |
| Applies when        | At least one path claim in the repository                                                                      |
| Denominator         | The total number of path claims in the whole repository, including the always and archive bands, floored at 1. |
| Severity on failure | degrade                                                                                                        |

**Pass condition.** The repository has no path claims, or the missing-path rate is at most `pathMissingPer1k`.

```text
missing_rate = round( 1000 * missing_claims_in_surface_and_active
                        / max(1, total_path_claims_in_repository) )
```

The numerator counts missing claims in `surface` and `active` band documents. The denominator counts every claim in the repository. The two sets differ, and the consequence is deliberate: a repository with a large always-band document gets a lower rate for the same number of on-demand failures, because the always-band document already has its own all-or-nothing check.

**What a failure means for an agent.** The on-demand documentation drifts away from the tree faster than the calibration set does. The agent reads a surface README, follows a path that moved, and works from a stale picture of the package.

## `path-ambiguous-rate`

|                     |                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| Pillar              | accuracy                                                                                                       |
| Band                | active                                                                                                         |
| Level gate          | none                                                                                                           |
| Applies when        | At least one path claim in the repository                                                                      |
| Denominator         | The total number of path claims in the whole repository, including the always and archive bands, floored at 1. |
| Severity on failure | cosmetic, recorded in the findings                                                                             |

**Pass condition.** The repository has no path claims, or the ambiguous-path rate is at most `pathAmbiguousPer1k`.

```text
ambiguous_rate = round( 1000 * ambiguous_claims_in_surface_and_active
                          / max(1, total_path_claims_in_repository) )
```

A claim is ambiguous when it resolves at none of the cascade roots but a file with the same name exists elsewhere in the repository. The file exists, but the path as written does not resolve, so an agent following it has to guess the root.

**What a failure means for an agent.** The agent finds a file with the right name and edits the wrong copy, usually because the guess felt right and the file was close enough to look plausible.

## `env-documented`

|                     |                                                                                                                   |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Pillar              | accuracy                                                                                                          |
| Band                | repo                                                                                                              |
| Level gate          | 5, Trustworthy                                                                                                    |
| Applies when        | At least one configuration variable is read in non-test code                                                      |
| Denominator         | The unique set of configuration variables read in non-test code. The detail reports the count and the percentage. |
| Severity on failure | no finding is emitted; the detail carries the count                                                               |

**Pass condition.** Every unique configuration variable is either declared in an `.env.example`, `.env.sample`, or `.env.template` file, or mentioned by name in the concatenated documentation text.

Variables that belong to the machine rather than to the application are excluded, among them `HOME`, `PATH`, `NODE_ENV`, `CI`, `TMPDIR`, and `JAVA_HOME`. Variables whose name starts with `npm_` are excluded. A read inside a test file is not a configuration requirement.

An assignment inside a template the code writes as a shell script counts as a read in the generating file, and the value it assigns is the fallback the claim tier checks a documented default against. An unconditional assignment (`NAME=value`) sets the value rather than consulting the environment; it is counted all the same, with the assigned value as that fallback, because the generated script provides the value to the commands it runs and a documented default for it is a claim the code can check. Whether a template is a script is decided from its file: the written filename ends in `.sh`, `.bash` or `.zsh`, the template is handed to a shell command, or the template carries a shebang at its start. A template written to a non-shell path (unless it also flows to a shell sink), and a prose template with neither link, contribute no reads, however many assignments they show. Templates are read in JavaScript/TypeScript, Python and Go files; multiline strings in other languages are not scanned for generated scripts.

The check fails when any variable is undocumented. The detail reports the undocumented count, the total, and the percentage. At 50 percent undocumented the check becomes a blocker, because setup cannot be completed.

**What a failure means for an agent.** The agent cannot start the service, so it cannot run the tests, so it cannot check its own change. It either reports the task as blocked or guesses a value.

## `env-required-documented`

|                     |                                                                                 |
| ------------------- | ------------------------------------------------------------------------------- |
| Pillar              | accuracy                                                                        |
| Band                | repo                                                                            |
| Level gate          | none                                                                            |
| Applies when        | A decision report for the repository is merged into the scan                    |
| Denominator         | The configuration variables the decision tier says the code cannot run without. |
| Severity on failure | blocker, one finding per undocumented variable                                  |

**Pass condition.** Every configuration variable the decision tier says is required is either declared in an `.env.example`, `.env.sample`, or `.env.template` file, or mentioned by name in the concatenated documentation text.

The check does not exist in a scan without a decision report. The static tier cannot tell a required variable from an optional one, and it says so: it counts all of them. This check is the decision tier's contribution, and it is the one place where the two meet.

**Where the answer comes from.** The decision report carries the verdicts and the answerer, because a verdict without an answerer is not a measurement. The report also says how the answerer was chosen: by the labelled set, when the router ran, or by default, when it did not. The decision tier answers with the model only when the model measurably beats the deterministic baseline on the labelled set, and the baseline answers when it does not.

**No threshold is invented here.** The pass condition is absolute, the same rule the static check uses: every required variable is documented. The calibration set produced the thresholds for the ratios, and this check does not carry a ratio.

**What a failure means for an agent.** The agent follows the documentation, sets up the environment, and the work stops because a variable nobody wrote down was missing. Unlike the static check, this one names the variables and the files that read them, so the finding says what to write down and where.

**Fixture coverage.** The fixture harness merges a `decisions.json` report through `decisionChecksFromReport`, the same function `aee scan --decisions` uses, so a fixture score and a CLI score come from the same path. The pass fixture has every required variable documented, one in the guide and one in `.env.example`, and an undocumented optional variable as a forbidden finding. The fail fixture has one required variable named nowhere, and the documented required variable and the optional variable as forbidden findings. Two refusal fixtures pin the merges that must not happen: a report about another repository, and an artifact with the wrong schema. Each names the refusal the harness must produce. A `probe.json` pilot report merges through `probeChecksFromReport` the same way. The `probe-evidence` fixture passes all three probe checks and `probe-evidence-failing` fails all three, at the calibrated probe thresholds the CLI merges with.

## `env-defaults-accurate`

|                     |                                                           |
| ------------------- | --------------------------------------------------------- |
| Pillar              | accuracy                                                  |
| Band                | repo                                                      |
| Level gate          | none                                                      |
| Applies when        | A claim report for the repository is merged into the scan |
| Denominator         | The documented defaults the claim tier checked.           |
| Severity on failure | degrade, one finding per contradicted default             |

**Pass condition.** Every documented default the claim tier checked agrees with the code.

The check does not exist in a scan without a claim report. The claim tier writes that report: `aee claims <repo> --json <file>` extracts the documented defaults, compares each one with the value the code uses, and writes the verdicts under the schema `aee-claims/v1`. `aee scan --claims <file>` merges them through `claimChecksFromReport`.

**Where the answer comes from.** The claim report carries the verdicts and the answerer, because a verdict without an answerer is not a measurement. On the claim truth decision the model lost to the deterministic baseline (`docs/claim-truth.md`), so the baseline answers, no model is asked, and the repository costs nothing. The report says how the answerer was chosen: by the labelled set, when the router ran, or by default, when it did not.

**Freshness is the caller's job.** `scan` reads the artifact, it does not recompute it. Reading pins the measurement: the same artifact merged twice gives the same check, whatever changed in the extractor since the artifact was written. The cost of that pin is staleness. A code change to a default after generation leaves the scan citing the old value and line, or passing a default the code no longer uses. Unlike the decision tier, regeneration here is free, so generate the artifact in the same invocation as the `scan`, `baseline` or `diff` that consumes it. A committed artifact, like the fixtures, demonstrates the shape; it is not a measurement of the current tree.

**A separate artifact, not the decision report.** A claim verdict says what a document claims a variable defaults to, what the code uses instead, and where each of those is written. A config-requirement verdict says whether a variable is required, with a probability and the files that read it. The two shapes are not interchangeable, so they travel under different flags and different schemas. Passing a config-requirement artifact to `--claims`, or a claim artifact to `--decisions`, is refused with a message naming the expected schema and the schema that was supplied.

**Each finding names both places.** The finding sits on the document file and line that make the claim, and its detail names the code file and line holding the real value, so the fix is a correction to one sentence with the evidence beside it.

**No threshold is invented here.** The pass condition is absolute, the same rule the static checks use: every documented default the code contradicts is a defect, one or twenty. No ratio, so nothing here needs calibration.

**Unsettled is not contradicted.** A verdict where the code shows no default, or more than one, does not fail the check. A defect has to be a claim the code proves wrong, not a claim nobody could answer. The detail counts them apart from the agreeing ones, so a pass never claims agreement nobody measured. When no verdict is about a variable the code reads, the check is not applicable and is excluded from the accuracy pillar rather than scored as a pass.

**A variable the code does not read is not a claim.** The claim grammar binds a value only to a variable the code reads in non-test code, because a capitalised word in backticks is as often a keyword as a configuration variable. The merge holds an artifact to the same rule, so a verdict about a variable this repository does not read produces no finding.

**What a failure means for an agent.** The agent reads that a variable defaults to one value, configures its work around that value, and the code does something else. Unlike a missing document, which sends the agent looking, a wrong default sends it acting on a fact that was never true.

**Fixture coverage.** The fixture harness merges a `claims.json` report through `claimChecksFromReport`, the same function `aee scan --claims` uses. The pass fixture has every checked default agreeing, and a contradicted verdict about a variable the code does not read as a forbidden finding. The fail fixture has one default the code contradicts and one it supports, the supported one as a forbidden finding. A refusal fixture pins the merge that must not happen: a config-requirement artifact passed as a claim report, refused naming both schemas.

## `env-optional-accurate`

|                     |                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------ |
| Pillar              | accuracy                                                                                   |
| Band                | repo                                                                                       |
| Level gate          | none                                                                                       |
| Applies when        | A claim report with optional claims and a decision report for the repository are merged in |
| Denominator         | The documented optional variables the config-requirement decision has a verdict for.       |
| Severity on failure | degrade, one finding per variable the code cannot run without                              |

**Pass condition.** Every variable a document calls optional is optional according to the config-requirement decision.

The check does not exist until a claim report carries an optional claim. The claim tier reads "`SERVICE_PORT` is optional" and writes a verdict of kind `env-optional`; the decision tier already answers whether the code can run without each configuration variable, so the two tiers check each other and no new question is asked. The answer comes from the decision report merged into the same scan, not from the claim artifact: the claim artifact records what the documents claim.

**Why the decision answers and not the claim baseline.** The optional claim's own baseline is the config-requirement baseline, and on the labelled set it was decisive on nine hand-labelled cases and agreed on seven. Both cases it called required were optional when read: a port-release check that throws when a port is in use, and a demo-mode guard that refuses a value rather than an absent one. The config-requirement decision was measured against its own labelled set, where the model was right on all twenty-three fresh cases and the baseline on sixteen. A check that gates on the weaker answerer would report defects that are not there.

**Two defensible answers are not a claim.** On the labelled set, six baseline-decisive cases were dropped rather than labelled: a variable that one consumer requires and another falls back for (`REDIS_URL`), webhook secrets the handler throws without while the app runs without the webhook, and credentials an optional feature requires when it is used. The decision's labelled set follows the same rule.

**No threshold is invented here.** The pass condition is absolute: every documented optional variable the decision says is required is a defect. The finding names the document line and, when the baseline resolved it, the code line.

**What a failure means for an agent.** The agent reads that a variable is optional, leaves it unset, and the work stops because the code cannot run without it. The document told it to skip the one step it needed.

**Fixture coverage.** `claim-optional` carries both a `claims.json` with one optional verdict the decision requires and one it does not, and a `decisions.json` with the matching verdicts. It expects the check to fail on the first and forbids a finding on the second.

## `setup-commands-resolve`

|                     |                                                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Pillar              | actionability                                                                                                    |
| Band                | active                                                                                                           |
| Level gate          | 3, Actionable                                                                                                    |
| Applies when        | Always                                                                                                           |
| Denominator         | Not a rate check. The detail reports the count of unresolvable commands across all documentation, at every band. |
| Severity on failure | degrade                                                                                                          |

**Pass condition.** No command finding of severity `degrade` or `blocker` exists anywhere in the documentation, at any band.

This is the broad version of `command-claim-always`. That check covers the always band only, where a wrong command fires on every task. This check covers the whole documentation set, so a repository with one stale command in a plan still fails here.

The check always applies. A repository that documents no commands passes it, because there is nothing to resolve.

This check is a registered blocker. A repository whose documented commands do not resolve is unfit for agentic work as it stands.

**What a failure means for an agent.** The agent runs a command the documentation promised, and it fails. This is the check that decides whether the documentation is executable.

## `build-test-targets`

|                     |                                                                |
| ------------------- | -------------------------------------------------------------- |
| Pillar              | actionability                                                  |
| Band                | repo                                                           |
| Level gate          | 3, Actionable                                                  |
| Applies when        | Always                                                         |
| Denominator         | Not a rate check. A boolean over the declared target names.    |
| Severity on failure | no finding is emitted; the detail reports `build=` and `test=` |

**Pass condition.** The repository declares a build target and a test target.

Target names come from package.json scripts, Makefile targets, and justfile recipes. A target named `build` and a target named `test` are both required. Turbo tasks are not consulted for this check.

**What a failure means for an agent.** The agent edits code and cannot verify it. It hands back a diff it never ran, and the first thing the human does is run the tests, which is the cost the agent was supposed to absorb.

## `lint-command-declared`

|                     |                                                             |
| ------------------- | ----------------------------------------------------------- |
| Pillar              | actionability                                               |
| Band                | repo                                                        |
| Level gate          | none                                                        |
| Applies when        | Always                                                      |
| Denominator         | Not a rate check. A boolean over the declared target names. |
| Severity on failure | no finding is emitted; the detail reports `lint=`           |

**Pass condition.** The repository declares a lint or a format target.

A package.json script named `lint` or `format` counts, as does a Makefile target or a justfile recipe named `lint`. A justfile recipe named `format` does not count, and turbo tasks are not consulted.

**What a failure means for an agent.** The agent has no cheap way to check its own work beyond the tests, so style and lint errors accumulate in the diff it returns.

## `service-documented`

|                     |                                                                                   |
| ------------------- | --------------------------------------------------------------------------------- |
| Pillar              | coverage                                                                          |
| Band                | repo                                                                              |
| Level gate          | 4, Complete                                                                       |
| Applies when        | The repository has at least one service: a Dockerfile or a docker-compose service |
| Denominator         | Not a rate check. The detail reports how many of the services are undocumented.   |
| Severity on failure | degrade                                                                           |

**Pass condition.** Every service is described in the documentation.

The match is a case-insensitive search over the concatenated text of every document. For a compose service the matched name is the service name. For a Dockerfile the matched name is the name of the directory that holds it.

**What a failure means for an agent.** The agent does not know the service exists. It cannot reason about what depends on it, cannot find its configuration, and does not know to start it when a task needs it running.

## `surface-documented`

|                     |                                                                                |
| ------------------- | ------------------------------------------------------------------------------ |
| Pillar              | coverage                                                                       |
| Band                | repo                                                                           |
| Level gate          | 4, Complete                                                                    |
| Applies when        | The repository has at least one package surface                                |
| Denominator         | Not a rate check. The detail reports how many of the packages are undescribed. |
| Severity on failure | degrade                                                                        |

**Pass condition.** Every package surface is described somewhere.

A surface is a directory that holds a `package.json`, excluding the repository root. A surface passes when it has a `README.md`, or when the documentation text contains the surface path, or when it contains the surface directory name followed by a slash.

**What a failure means for an agent.** The agent does not know the package exists, so it does not find the code it was asked to change, and it does not know which package owns a symbol.

## `assumption-register`

|                     |                                                                               |
| ------------------- | ----------------------------------------------------------------------------- |
| Pillar              | coverage                                                                      |
| Band                | repo                                                                          |
| Level gate          | none                                                                          |
| Applies when        | Always                                                                        |
| Denominator         | Not a rate check. A boolean over the document set.                            |
| Severity on failure | no finding is emitted; the detail names the document that carries the section |

**Pass condition.** At least one document contains a heading of level 1 to 6 whose text matches `assumption`, `known gap`, `known unknown`, `open question`, `not documented`, or `deferred`. The match is case-insensitive and the heading must start a line.

The document also has to be in a plausible place. A register that belongs to the repository sits at the root, one level down, or under `docs/`. A heading inside a package deep in the tree does not count, because it documents that package rather than the repository.

**What a failure means for an agent.** The agent cannot tell what the repository assumes, so it fills the gap with a guess and presents the guess as fact.

---

## The path resolution cascade

A documented path is resolved against these roots, in order. The order is fixed by how likely each root is to be the one the author meant.

| Order | Root                                                                                    |
| ----- | --------------------------------------------------------------------------------------- |
| 1     | The repository root                                                                     |
| 2     | The document's own directory                                                            |
| 3     | Every ancestor directory of the document's directory, walking up to the repository root |
| 4     | Every package surface root                                                              |
| 5     | A name search: the file name alone, across the whole repository                         |

When no root resolves the claim, the first path segment decides between missing and ambiguous:

- A claim with a directory component whose top-level directory does not exist is **missing**. No root can resolve it.
- Otherwise the name search runs. A basename that exists nowhere is **missing**. A basename that exists somewhere is **ambiguous**: the file exists, but the path as written does not resolve.

The link cascade is different, and the difference is deliberate. A markdown link is relative to the document that holds it, so a link resolves against the document's own directory first, then every ancestor directory, then the repository root. A link only resolves to a path inside the repository.

## The path exclusion rules

A backticked value is only treated as a path claim when it passes this grammar. Each exclusion was added after a measured false positive on the calibration set, and the `no-false-positives` fixture holds all of them at once so a change to the grammar that lets one through fails the evaluation suite.

| Excluded                               | Example                                                                                                           | Rule                                                                                               |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Glob patterns                          | `packages/*/README.md`                                                                                            | The value contains `*`, `?`, `~`, `<`, `>`, `{`, or `}`.                                           |
| URL routes                             | `/api/v1/users`                                                                                                   | The value starts with `/`, or contains `://`.                                                      |
| Absolute paths                         | `/etc/hosts`                                                                                                      | The value starts with `/`.                                                                         |
| Package names                          | `@acme/design-system`                                                                                             | The value starts with `@`.                                                                         |
| Bracketed routes                       | `app/[id]/page.tsx`                                                                                               | The value contains `[`.                                                                            |
| Placeholder values                     | `apps/<name>/index.ts`                                                                                            | The value contains `<` or `>`.                                                                     |
| Bare extensions                        | `.js`                                                                                                             | The value has no stem before the dot.                                                              |
| A name repeated inside one document    | the same module name written twice                                                                                | The basename appears in more than one backtick span in that document.                              |
| Shell variables and parent paths       | `$HOME`, `../shared`                                                                                              | The value contains `$` or `..`.                                                                    |
| Values with spaces                     | `the quick brown.ts`                                                                                              | The value contains a space.                                                                        |
| Unknown extensions                     | `notes.xyz`                                                                                                       | The extension is not in the known extension list.                                                  |
| Markdown link labels                   | ``[`resources/persona.md`](./persona.md)``                                                                        | The backtick span is inside a link label. The label names the link, and the href is the reference. |
| Documents belonging to a vendored tool | `.bmad-core/`, `.kilocode/`, `.claude/`, `.cursor/`, `.windsurf/`, `.openhands/`, `.opencode/cache/`, `.specify/` | The document is not read at all. Its links point at the tool's own layout.                         |

Two more rules govern what is read as a document in the first place. A nested checkout inside the repository is a different repository, and its files are skipped. A document under `audits/`, `docs/plans/`, `docs/adrs/`, `docs/retros/`, `docs/references/`, or a `docs/bench-eval-` or `docs/competitive-landscape.md` file describes history, and it lands in the archive band.

A third rule covers test data. A document under `fixtures/`, `testdata/`, `__fixtures__/`, `__snapshots__/`, `examples/`, or `samples/` is not read as documentation, and a package in one of those directories is not a surface. The content of those directories describes sample data, not the system.

## The command grammar

Only a command that names a project script is checked against the project. The grammar exists because "the script does not exist" is only meaningful for the commands that actually name one.

| Form                    | Example                         | Treatment                                                                                  |
| ----------------------- | ------------------------------- | ------------------------------------------------------------------------------------------ |
| Package manager builtin | `npm ci`, `pnpm install`        | Not a project script. Not checked.                                                         |
| Dependency run          | `bun run nx`                    | The target is a dependency binary. Resolves against the dependency list.                   |
| Binary runner           | `bun x tsc`, `npx eslint`       | Runs a binary. Not checked against the project.                                            |
| Script                  | `pnpm run build`, `pnpm build`  | Checked against scripts, make targets, just recipes, turbo tasks, and dependency binaries. |
| Make target             | `make test`                     | Checked against Makefile targets.                                                          |
| Just recipe             | `just build`                    | Checked against justfile recipes.                                                          |
| Turbo task              | `turbo run build`               | Checked against turbo tasks.                                                               |
| Compose service         | `docker compose run api`        | Checked against compose service names.                                                     |
| Manifest path           | `kubectl apply -f k8s/api.yaml` | Checked against the repository root and the document directory.                            |

`build`, `test`, `lint`, and `dev` are script names a project declares, not package manager operations. `pnpm build` runs the project script named `build`, so a repository that does not declare one fails the check.

Commands are collected from shell-like fenced blocks and from inline backtick spans that start with a known runner. A fenced block whose language is not a shell dialect, such as `json` or `python`, is not a command block. A fenced block that clones another repository operates on that repository, and only within that block: a clone of this repository, resolved against the root package name, is a setup instruction and suppresses nothing.

A compound line is several commands. `cd repo && pnpm run build` says two things, and each segment is verified on its own, so one unresolvable segment does not hide behind a resolvable one.

A subshell is one command group. `(source .env.local && make local-run)` holds two commands, and the parenthesis belongs to neither of them. The separators only split at parenthesis depth zero, so the group stays whole until it is opened up, and the target of the command inside it is `local-run` and not `local-run)`.

## Files excluded from the walk

The repository walk skips build output, dependency trees, VCS data, and nested checkouts. The skip list is fixed: `node_modules`, `.git`, `.worktrees`, `worktrees`, `.aee`, `dist`, `build`, `.next`, `.turbo`, `target`, `vendor`, `.venv`, `venv`, `__pycache__`, `coverage`, `.output`, `.cache`, `.yarn`, `.pnpm-store`, `.svelte-kit`, `out`, `.gradle`, `.terraform`, `bower_components`.

`.aee` holds the artifacts this tool writes. A repository that commits its own scorecard must not be measured against that scorecard, or the tool measures its own output and the score never settles.

The walk returns files in sorted order, so the same repository state always produces the same model and the same digest.

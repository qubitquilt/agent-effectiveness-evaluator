# The claim truth decision

The static tier checks the claims it can verify by reading the tree: the
paths resolve, the commands exist. The claims it cannot check are the ones
the code answers with a value rather than with a name. A document says the
timeout defaults to 15 minutes, and the code says 900000 milliseconds, and
one of them is wrong.

This is the second decision the tool asks a model about. It was built,
measured, and the model lost on the split the rules were written against. The
deterministic baseline answers there, the repository costs nothing, and the
report says so.

## The measurement

One hundred and eight labelled claims across eleven repositories, every
label set by reading the code. One means the code supports the documented
default. Zero means it does not: the code uses a different value, the
variable has no such default, or the code does not read the variable at all.
Six of the labels are zero: one on the development split and five on the
fresh split.

Each split was measured three times, because a single run of a decision model
carries a spread. The model's figures are the range across the three runs.
The baseline's are one value, because the baseline is deterministic. The
"ones" column is the number of claims labelled one on the split.

| Split       | Claims | Ones | Model accuracy | Baseline accuracy | Model Brier    | Baseline Brier |
| ----------- | ------ | ---- | -------------- | ----------------- | -------------- | -------------- |
| Development | 27     | 26   | 0.815 to 0.852 | **0.926**         | 0.115 to 0.125 | **0.124**      |
| Fresh       | 81     | 76   | 0.593 to 0.617 | **0.815**         | 0.310 to 0.316 | 0.326          |

The development split is the one the evidence rules were written against. The
fresh split is the one from repositories the model had never seen:
`openchamber`, `git-nom`, `lobe-chat`, `Bindu`, `linkding`, `ekko-studio`,
`supoclip`, `SparkyFitness`, `jcodemunch-mcp` and `daily_stock_analysis`.

**The held-out split is gone.** It held eleven cases from a private
repository that is not in this repository any more, and it was the split that
confirmed the model lost. What remains is a tier with two splits, and the
case for the baseline rests on the development split alone.

**The decision model does not earn its seat.** On the development split the
baseline is more accurate: 0.926 against a model between 0.815 and 0.852. The
router picks the baseline there, and the reason it gives is the measurement:
the model's accuracy of 0.815 is worse than the baseline's 0.926.

On the fresh split the model now loses on accuracy too: 0.593 to 0.617
against the baseline's 0.815, across eighty-one cases. Its Brier score is
slightly better (0.310 to 0.316 against 0.326), which is not enough: the gate
requires the model to be better on Brier by 0.02 and no worse on accuracy,
so the router picks the baseline there as well. The earlier fresh figure,
where the model tied at its best on five cases, was the small split talking.
The model was wrong on thirty-three of the eighty-one fresh cases in the
last run, the baseline on fifteen. Most of the model's fresh errors are
claims labelled one whose default is indirect: a zod schema default, a
consumer-side fallback in another file, a preflight step that writes the
default into the environment, or a provider constant. The evidence shows the
read site and the documented value, and the resolving line is somewhere else
in the repository.

## Why the baseline wins

The answer to a claim about a value is a comparison. The code writes `900000`
and the document writes `15 min`, and the two are the same value once the
unit is converted. A rule that parses the number and the unit and compares
them does this reliably. A model reading the same two numbers has to do the
conversion in its head, and on this set it often does not.

The cases the model got wrong, on the development split:

| Claim                                         | The code                    | The model answered |
| --------------------------------------------- | --------------------------- | ------------------ |
| `BOOP_EXPERT_TIMEOUT_MS` defaults to `15 min` | 900000 milliseconds         | 0.19               |
| `BOOP_STE_LINT_ENABLED` defaults to `1`       | enabled unless it is `0`    | 0.14               |
| `BOOP_VALIDATE_ENABLED` defaults to `1`       | enabled unless it is `0`    | 0.11               |
| `BOOP_ADVERSARY_ENABLED` defaults to `1`      | skipped only when it is `0` | 0.34               |
| `BOOP_SELECT_MAX_LINES` defaults to `1500`    | 1500                        | 0.43               |

The first is a unit conversion. The next three are the comparison idiom: the
code reads the variable as a switch, and the effective default is the
switched-on state. The last one sits near the boundary and has answered both
ways across measurements.

## What the baseline had to be taught

The baseline was weak when it was first measured, and it was made stronger
while the model was being measured. A comparison against a weak opponent
proves nothing.

Three faults, each of them found by reading a case the baseline got wrong.

**The unit was read as minutes when it was a megabyte.** The parser matched
`mi` before `min`, so `100 MiB` became a hundred mebibytes in one path and
a hundred minutes in another. The case matters: `M` is a megabyte and `m` is
a minute.

**A timeout in milliseconds and a timeout in minutes were different
numbers.** The document says 15 minutes and the code holds 900000. The unit
comes from the variable's own name, `BOOP_EXPERT_TIMEOUT_MS`, and not from a
guess about the number.

**A default behind a local variable was invisible.** `BOOP_CHUNK_MAX_FILES`
is read through a helper that takes the variable's name, and the default
lives in an object constant in another file. The repository model now
follows a local helper that reads the environment by name, and it resolves
the members of an object constant.

**Python reads were invisible.** The repository model recognised
`os.environ.get` as a read but not as a fallback, and did not recognise
`os.getenv` at all, so a Python service's documented defaults had no visible
default and every claim on them was unsettled. Both forms now register their
second argument as the fallback, and Python's capitalised booleans resolve
to the same literals the documents write.

## The label set is the weak part

Six of the hundred and eight labels are zero. A predictor that always says
"the code agrees" scores 0.944 overall and 0.938 on the fresh split, and the
baseline scores 0.926 on the development split and 0.815 on the fresh split.
The baseline is at the level of the majority class on the development split
and below it on the fresh split, and the model is below both.

The set grew in December 2026 (issue #21) by mining `aee claims` output
across available repositories and reading every disagreement in the code
before labelling it. The disagreements were overwhelmingly three things: the
grammar binding a default to the wrong variable, a documented default held
behind an idiom the baseline cannot resolve (a `?? ''` before a `|| N`, a
zod `.default(...)`, a consumer-side fallback in another file), and a
document that was right. Six cases were genuinely false. Mining
disagreements biases the set toward extractable claims, which is acceptable
for measuring an extractor. Prevalence of wrong defaults must not be read
off it: a set built from disagreements says nothing about how often
documents are wrong in general.

Two things follow. The balanced accuracy is the figure that says more here:
on the development split the baseline is 0.962 against the model's 0.904 to
0.923, and on the fresh split 0.808 against the model's 0.690 to 0.703. And
the set still needs more false cases, which means more repositories whose
documents state a default the code contradicts. They are rare in the
documents that state defaults in a form the grammar can read. That rarity is
a measurement result, not a reason to manufacture cases: a zero whose
document was written to be wrong measures the labeller, not the repository.

Cases were dropped rather than labelled, because the code admits two
defensible readings and a case with two answers measures the wording of the
question. The bench emission profile, whose default the adapter sets and the
runner leaves unset. The two HMR ports, which the desktop scripts and the
web script default differently. In the December 2026 round: an agent gateway
protocol that defaults by deployment kind, a log directory resolved against
two different roots by two different consumers, a bucket name a tracked env
template sets while the code leaves it unset, and a watcher debounce whose
config-layer default and env fallback disagree.

The held-out split is the other half of the problem. It was the only split
the model had already been run on, and it was eleven cases from a repository
that is no longer here. Until another repository can be labelled against it,
the tier measures the rules on the split the rules were written against, and
a fresh split of eighty-one cases from repositories the model had never
seen. That is enough to tell a good extractor from a mediocre one on the
ones. On the zeros it is five cases, and it is not enough.

## What the tier found

The extraction is the part that pays for itself, and it is free.

One real documentation error, in a repository that was measured before this
tier existed:

| Document                          | Says                                    | The code |
| --------------------------------- | --------------------------------------- | -------- |
| `boop/docs/workflow-engine.md:72` | `BOOP_STE_MAX_ITERATIONS` defaults to 5 | 3        |

The document is wrong about the iteration budget the polisher gets, and the
runner's own configuration holds 3.

Five more, found while growing the labelled set in December 2026, all on the
fresh split:

| Repository    | Variable                 | Document says           | The code holds                                                    |
| ------------- | ------------------------ | ----------------------- | ----------------------------------------------------------------- |
| `lobe-chat`   | `COMFYUI_BASE_URL`       | `http://localhost:8188` | falls back to `http://127.0.0.1:8000`                             |
| `Bindu`       | `GRPC__HOST`             | `0.0.0.0`               | settings default `127.0.0.1`                                      |
| `linkding`    | `OIDC_RP_SCOPES`         | `oidc email profile`    | `openid email profile`                                            |
| `ekko-studio` | `HERMES_WEBUI_STATE_DIR` | `~/.hermes-web-ui`      | that directory only when it already exists, else `~/.ekko-studio` |
| `supoclip`    | `AWS_REGION`             | `us-east-1`             | `eu-north-1` for S3, no default for SES                           |

The Bindu case is two documents disagreeing with each other: the gRPC
limitations doc says `127.0.0.1`, which is the code default, and the agent
context file says `0.0.0.0`. Both claims are in the labelled set, one as a
zero and one as a one.

`aee claims <repo>` lists every documented default and what the code says
beside it. It needs no model and no key.

With `--json <file>` it also writes the claim artifact, under its own schema
(`aee-claims/v1`), answered by the baseline. `aee scan --claims <file>` merges
that artifact into the scorecard as the `env-defaults-accurate` check in the
accuracy pillar, band `repo`: every documented default the code contradicts
is a finding, one or twenty, and each finding names the document line that
makes the claim and the code line holding the real value. The artifact is
separate from the config-requirement report by design. Passing one kind of
artifact to the other flag is refused, naming the expected schema and the
schema supplied. The scan reads the artifact rather than recomputing it, so
generate it in the same run as the scan that consumes it: a default changed
in the code afterwards leaves the findings citing the old value and line.

## The grammar

The grammar looks for a documented default of a configuration variable, and
every rule in it was measured against a real document.

**The value binds to the variable it sits beside.** A line that reads
"default 20, `BOOP_CHUNK_MAX_LINES` (default 800)" states two defaults, and
the first belongs to the variable named before it. Taking the first value on
the line bound the wrong default to the wrong variable.

**A line that names several variables and states several defaults is read in
order.** A table row names three variables and then gives each one a
default, and the order of the sentence is the order of the values.

**A line whose counts do not match is not a claim about any one variable.**
The value is bound to the segment between the variable and the next one, and
a segment with two defaults in it is ambiguous.

**The variable has to be one the code reads.** A backticked word in capitals
is not a configuration variable. Every one of those was a false positive
when the grammar accepted them: `EDGE`, `NULL`, `YOUR_TYPE`.

**A bare word is not a value.** "defaults to their own value" names no
value, and the grammar that accepted it produced a claim that measured the
wording of the sentence.

**A heading that names one variable binds the one default in its section.**
Configuration references often give every variable its own heading and state
the default below it, on a line that never repeats the name, or in a
`Default = value` line under the heading. The section rule is the line rule
stretched over a section: exactly one default marker, and no other variable
named on the marker's line unless that name is the value itself. A section
with two markers is ambiguous and yields no claim. This shape is most of
what the fresh split's larger repositories document, and it is measured by
the `claim-heading` fixture.

**A home-relative path is a value.** Directory defaults are written
`~/.config/openchamber`, and the first-character guard that kept prose
punctuation out of values also kept every tilde path out. Tilde is now
admitted; other leading punctuation still is not.

## What is not built

The claim extraction only finds documented defaults. A document that states a
permitted value, a required variable, a command or a path is a claim too,
and the static tier already checks the last two. The permitted values and
the required variables have no extraction yet.

The labelled set is eleven repositories and a hundred and eight cases, and
six of the labels are zero. It is still the weakest part of this project,
and it is weak in the way that matters: on the development split it remains
mostly ones, and five fresh zeros is not enough to call the balanced
accuracy on that split stable. The December 2026 round (issue #21) mined
disagreements across dozens of repositories and found true documentation
errors at a rate of roughly one per several hundred documented defaults.
Closing the remaining gap needs either many more repositories mined the same
way, or documented defaults stated in shapes the grammar still cannot bind:
bare variable names in tables with a Default column, and settings classes
whose fields the repository model does not yet read as configuration
variables.

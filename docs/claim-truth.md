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

One hundred and six labelled claims across eleven repositories, every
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
| Development | 27     | 26   | 0.815          | **0.926**         | 0.121 to 0.128 | **0.124**      |
| Fresh       | 79     | 74   | 0.747          | **0.798**         | 0.220 to 0.222 | 0.274          |

The development split is the one the evidence rules were written against. The
fresh split is the one from repositories the model had never seen:
`openchamber`, `git-nom`, `lobe-chat`, `Bindu`, `linkding`, `ekko-studio`,
`supoclip`, `SparkyFitness`, `jcodemunch-mcp` and `daily_stock_analysis`.

**The held-out split is gone.** It held eleven cases from a private
repository that is not in this repository any more, and it was the split that
confirmed the model lost. What remains is a tier with two splits. The case
for the baseline rested on the development split alone until the fresh split
grew, as measured below.

**The decision model does not earn its seat.** On the development split the
baseline is more accurate: 0.926 against a model at 0.815 in all three runs.
The router picks the baseline there, and the reason it gives is the
measurement: the model's accuracy of 0.815 is worse than the baseline's 0.926.

On the fresh split the model loses on accuracy too: 0.747 against the
baseline's 0.798, across seventy-nine cases, in all three runs. Its Brier
score is better by more than the gate's margin (0.220 to 0.222 against
0.274), but the gate also requires the model to be no worse on accuracy, so
the router picks the baseline there as well. The earlier fresh figure,
where the model tied at its best on five cases, was the small split talking.
An earlier measurement of this same fresh split, taken before the repository
model resolved single-quoted Python fallbacks, put the model at 0.593 to
0.617: invisible fallbacks in the evidence cost it roughly fifteen points.
The model was wrong on twenty of the seventy-nine fresh cases in the last
run, the baseline on sixteen. Most of the model's remaining fresh errors are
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
| `BOOP_EXPERT_TIMEOUT_MS` defaults to `15 min` | 900000 milliseconds         | 0.16               |
| `BOOP_STE_LINT_ENABLED` defaults to `1`       | enabled unless it is `0`    | 0.14               |
| `BOOP_VALIDATE_ENABLED` defaults to `1`       | enabled unless it is `0`    | 0.11               |
| `BOOP_ADVERSARY_ENABLED` defaults to `1`      | skipped only when it is `0` | 0.39               |
| `BOOP_SELECT_MAX_LINES` defaults to `1500`    | 1500                        | 0.46               |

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

Six of the hundred and six labels are zero. A predictor that always says
"the code agrees" scores 0.943 overall and 0.937 on the fresh split, and the
baseline scores 0.926 on the development split and 0.798 on the fresh split.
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
on the development split the baseline is 0.962 against the model's 0.904,
and on the fresh split 0.799 against the model's 0.772. And
the set still needs more false cases, which means more repositories whose
documents state a default the code contradicts. They are rare in the
documents that state defaults in a form the grammar can read. That rarity is
a measurement result, not a reason to manufacture cases: a zero whose
document was written to be wrong measures the labeller, not the repository.

Cases were dropped rather than labelled, because the code admits two
defensible readings and a case with two answers measures the wording of the
question. The bench emission profile, whose default the adapter sets and the
runner leaves unset. The two HMR ports, which the desktop scripts and the
web script default differently.

The labelling rule for a documented default that names another variable:
labelled one only when every resolution path lands on that variable
(`lobe:SMTP_FROM=SMTP_USER`, `lobe:LOBEHUB_URL=APP_URL`). When a further
terminal fallback exists, the case is dropped, because whether the
documented value is the effective default depends on the other variable's
own state. When the documented value is a plain value and the terminal
default differs from it, the case is labelled zero
(`ekko:HERMES_WEBUI_STATE_DIR`, whose legacy directory is used only when it
already exists). Dropped in the December 2026 round, by case id:
`lobe:AGENT_GATEWAY_PROTOCOL=1` (defaults by deployment kind),
`lobe:ONLYBOXES_JIT_ISSUER=APP_URL` (falls through to `lobehub`),
`lobe:APP_URL=http://localhost:<PORT>` (placeholder value),
`lobe:PORT=3010` (several server defaults),
`oh-my-claudecode:OMC_JEV_LOG_DIR` at both documented values (two consumers,
two roots), `lightdash:APPS_S3_BUCKET=lightdash-apps` (a tracked env
template sets it; the code leaves it unset),
`jcodemunch:JCODEMUNCH_WATCH_DEBOUNCE_MS=2000` (config-layer default 2000
against an env fallback of 200),
`opaline:APP_URL=http://localhost:4010` (4010 main server, 4100-derived
self-hosted), and `openclaw:CHOKIDAR_INTERVAL=30 seconds` (30 s for one
watcher, 100 ms for another). The labelled file's note carries the same
list.

The held-out split is the other half of the problem. It was the only split
the model had already been run on, and it was eleven cases from a repository
that is no longer here. Until another repository can be labelled against it,
the tier measures the rules on the split the rules were written against, and
a fresh split of seventy-nine cases from repositories the model had never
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

## The optional claim

The second claim kind is a variable's presence, not its value: a document
calls a variable optional, and the code refuses to run without it. The
grammar reads the shapes a document writes: "`FOO` is optional", "optional
`FOO`", "`FOO` (optional)", "`FOO` is not required", "`FOO` can be omitted".
The marker binds to one variable, the nearest one. Binding each variable
independently gave one marker to two variables: in "`NTFY_URL` + optional
`NTFY_TOKEN`" the word is next to the second name and three characters from
the first. A table row is read by its subject: a status cell of `Optional`
applies to the variables in the row's first cell, not to a variable named in
the description of another row. A marker across the end of a sentence binds
nothing.

The code answers with the config-requirement decision, which already says
which variables the code cannot run without. The two tiers check each other
and no new model question is asked. The decision report merged into the same
scan supplies the answer; the claim artifact only records what the documents
claim. The scorecard check is `env-optional-accurate`.

The grammar reads the optional direction only. A document that calls a
variable required is not a claim, so the reverse mismatch, documented required
and the code falls back, is unchecked. The optional direction is the one where
a wrong document makes an agent skip a step it needed, and the same decision
artifact could answer the other direction when a labelled set for it exists.

**The baseline does not answer this one.** The optional claim's own baseline
is the config-requirement baseline. On the labelled set it was decisive on
nine hand-labelled cases and agreed on seven. Both cases it called required
were optional when read: `BIND_HOST`, where the throw is a port-release check
that fires when a port is in use, and `SPARKY_FITNESS_ADMIN_EMAIL`, where the
throw is a demo-mode guard that refuses a value rather than an absent one.
Six more baseline-decisive cases were dropped rather than labelled, because
the variable is required by one consumer and optional by another
(`REDIS_URL`), the webhook handler throws without a secret the app runs
without, or an optional feature requires credentials when it is used. A case
with two defensible answers is not a case. The config-requirement decision was
measured against its own set, where the model was right on all twenty-three
fresh cases and the baseline on sixteen (`docs/decision-tier.md`).

The labelled set is `evals/decisions/claim-optional.json`: one case per
distinct documented optional claim the grammar extracts from the eleven claim
repositories, keyed `repository:variable`, with the line that makes the claim.
Every extracted claim was read, and all 150 are real optional claims: the
grammar's precision on the set is 1.00. The set is weak in the same way the
default set is: it holds what the grammar found, so a shape it does not read
is not measured. `pnpm claim-optional` re-measures it against the local
checkouts.

## What is not built

The claim extraction finds documented defaults and documented optional
variables. An optional claim is read on the line that names the variable; a
heading that names the variable with "optional" written in the section below
it is not read yet. A document that states a permitted value, a command or a
path is a claim too, and the static tier already checks the last two. The
permitted values and the ports and addresses have no extraction yet.

The labelled set is eleven repositories and a hundred and six cases, and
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

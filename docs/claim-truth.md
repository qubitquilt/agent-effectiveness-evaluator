# The claim truth decision

The static tier checks the claims it can verify by reading the tree: the
paths resolve, the commands exist. The claims it cannot check are the ones
the code answers with a value rather than with a name. A document says the
timeout defaults to 15 minutes, and the code says 900000 milliseconds, and
one of them is wrong.

This is the second decision the tool asks a model about. It was built,
measured, and the model lost. The deterministic baseline answers, the
repository costs nothing, and the report says so.

## The measurement

Forty-three labelled claims across four repositories, every label set by
reading the code. One means the code supports the documented default. Zero
means it does not: the code uses a different value, the variable has no such
default, or the code does not read the variable at all.

Each split was measured three times, because a single run of a decision model
on forty cases carries a spread. The figures are the median of three.

| Split       | Claims | Required | Model accuracy | Baseline accuracy | Model Brier    | Baseline Brier |
| ----------- | ------ | -------- | -------------- | ----------------- | -------------- | -------------- |
| Development | 27     | 26       | 0.815 to 0.852 | **0.926**         | 0.126 to 0.129 | **0.124**      |
| Held out    | 11     | 10       | **0.727**      | **0.909**         | 0.182 to 0.197 | **0.129**      |
| Fresh       | 5      | 5        | 0.800 to 1.000 | **1.000**         | 0.116 to 0.149 | 0.201          |

The development split is the one the evidence rules were written against. The
held-out split is the one the model had already been run on. The fresh split
is the one from repositories the model had never seen: `openchamber` and
`git-nom`.

**The decision model does not earn its seat.** On the development split and
the held-out split the baseline is more accurate, and on the held-out split
it is better calibrated too. The router picks the baseline on both, and the
reason it gives is the measurement: the model's accuracy of 0.815 is worse
than the baseline's 0.926.

On the fresh split the two are equal on accuracy and the model is better
calibrated, so the router picks the model there. Five cases is not enough to
call that a result.

## Why the baseline wins

The answer to a claim about a value is a comparison. The code writes `900000`
and the document writes `15 min`, and the two are the same value once the
unit is converted. A rule that parses the number and the unit and compares
them does this reliably. A model reading the same two numbers has to do the
conversion in its head, and on this set it often does not.

The cases the model got wrong, on the development split:

| Claim                                         | The code                    | The model answered |
| --------------------------------------------- | --------------------------- | ------------------ |
| `BOOP_EXPERT_TIMEOUT_MS` defaults to `15 min` | 900000 milliseconds         | 0.15               |
| `BOOP_STE_LINT_ENABLED` defaults to `1`       | enabled unless it is `0`    | 0.13               |
| `BOOP_VALIDATE_ENABLED` defaults to `1`       | enabled unless it is `0`    | 0.12               |
| `BOOP_ADVERSARY_ENABLED` defaults to `1`      | skipped only when it is `0` | 0.36               |
| `BOOP_SELECT_MAX_LINES` defaults to `1500`    | 1500                        | 0.46               |

The first is a unit conversion. The next three are the comparison idiom: the
code reads the variable as a switch, and the effective default is the
switched-on state. The last one the model got right in one run of three and
wrong in two.

On the held-out split the model got `EVAL_REGRESSION_THRESHOLD` wrong every
time. The code holds `0.1` and the document says `0.10`, and the model read
them as two different numbers. The baseline parses both and sees one.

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

## The label set is the weak part

Forty-one of the forty-three labels are one. A predictor that always says
"the code agrees" scores 0.952, and the baseline scores 0.926 on the
development split. The baseline is at the level of the majority class and
the model is below it.

Two things follow. The balanced accuracy is the figure that says more here,
and there the baseline is 0.962 against the model's 0.904 to 0.923. And the
set needs more false cases, which means more repositories whose documents
state a default the code contradicts.

Three cases were dropped rather than labelled, because the code admits two
defensible readings and a case with two answers measures the wording of the
question. The bench emission profile, whose default the adapter sets and the
runner leaves unset. And the two HMR ports, which the desktop scripts and
the web script default differently.

## What the tier found

The extraction is the part that pays for itself, and it is free.

Two real documentation errors, both in repositories that were measured before
this tier existed:

| Document                                      | Says                                            | The code |
| --------------------------------------------- | ----------------------------------------------- | -------- |
| `boop/docs/workflow-engine.md:72`             | `BOOP_STE_MAX_ITERATIONS` defaults to 5         | 3        |
| `higharc/apps/enterprise/lambda/README.md:53` | `HEADLESS_RENDERER_BACKEND` defaults to `webgl` | `webgpu` |

The first is in a document that also says the default is 3, eight lines
earlier. The second is a document that describes the container's setting and
the code's default, and the two disagree.

`aee claims <repo>` lists every documented default and what the code says
beside it. It needs no model and no key.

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

## What is not built

The claim extraction only finds documented defaults. A document that states a
permitted value, a required variable, a command or a path is a claim too,
and the static tier already checks the last two. The permitted values and
the required variables have no extraction yet.

The labelled set is four repositories and forty-three cases, and forty-one
of the labels are one. It is the weakest part of this project, and it is
weak in the way that matters: it cannot tell a good extractor from a
mediocre one when almost every case has the same answer.

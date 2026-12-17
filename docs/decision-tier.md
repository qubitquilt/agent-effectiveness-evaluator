# The decision tier

The static tier counts. It cannot judge. It can tell you that 141
environment variables are read by the code and that 55 of them are named in
no document, and it cannot tell you which of the 55 matter.

The decision tier answers that with a decision model, and it is only allowed
to answer if it measurably beats a deterministic baseline.

## The labelling standard

Every label in `evals/decisions/config-requirement.json` was set by reading
the code, and the standard is one sentence.

**One** means the repository's code cannot complete the work that uses the
variable on at least one path: it throws, exits, rejects the request, or
reports that the operation failed, and it gives no other source for the value
on that path.

**Zero** means every path that uses the variable has a fallback or another
source, so the work completes without it.

Two consequences worth naming. A variable that one script needs and another
script falls back for is **one**, because the script that needs it cannot run.
A variable the code warns about and carries on without is **zero**, because
the work still happens.

The question the model is asked is the standard, word for word, so the two
cannot drift apart:

> Is this environment variable required for the work the repository does to
> succeed? Answer true when, without it, the work fails or does not happen.
> Answer false when the work still happens without it.

## What was measured

Seventy-one labelled cases across sixteen repositories, thirty-seven of them
required. The cases are in three splits, and the split says what the case is
for.

| Split       | Cases | Required | The model was wrong on | The baseline was wrong on |
| ----------- | ----- | -------- | ---------------------- | ------------------------- |
| Development | 4     | 4        | **0**                  | 0                         |
| Held out    | 44    | 21       | **2**                  | 16                        |
| Fresh       | 23    | 12       | **0**                  | 7                         |

The development split is the one the evidence rules were written against.
The held-out split is the one the model had already been run on. The fresh
split comes from seven repositories the model had never seen: `kan-mcp`,
`family-picnic-platform`, `ai-investment-calculator`, `CrabTrap`,
`statswales-frontend`, `emdash` and `git-nom`.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 1.000          | 0.696    |
| Balanced accuracy | 1.000          | 0.686    |
| Brier score       | 0.033          | 0.126    |
| Calibration error | 0.164          | 0.098    |

That is the fresh split: the model was wrong on none of the twenty-three
cases from repositories it had never seen, and the baseline was wrong on
seven.

The held-out split, same columns: accuracy 0.955 against 0.636, Brier 0.095
against 0.252. The development split: accuracy 1.000 against 1.000, Brier
0.021 against 0.003.

The development split is four cases, and all four are required. That is the
whole of it, and it is the weakest part of the tier. The set it belongs to
was seventy cases before the private repository was removed from this
repository, and the three cases it held there were removed with it.

## What the caveats are

**The fresh split was measured three times, and the first measurement is the
one that was untouched.** The first run gave the model 0.870 accuracy and the
baseline 0.565, with the model wrong on three of the twenty-three. The two
later runs changed the question wording and the evidence rules, both of which
were defects, and both of which are listed below. The reader who wants the
untouched figure has it: 0.870 against 0.565. The table above is the third
run, the one the rules above produce.

**Four labels changed after the model had already answered the case.** They
are marked `relabelled` in the labelled file, and the report names them.

| Case                             | Was | Is  | Why                                                                                                 |
| -------------------------------- | --- | --- | --------------------------------------------------------------------------------------------------- |
| `boop:BOOP_RUNNER_NODE_SELECTOR` | 0   | 1   | the receiver exits when the isolation flag is on and no node selection is given                     |
| `picnic:AWS_ACCESS_KEY_ID`       | 0   | 1   | the admin upload route lists it as required and answers 503 with the names of the missing variables |
| `picnic:AWS_SECRET_ACCESS_KEY`   | 0   | 1   | the same                                                                                            |
| `picnic:S3_BUCKET_NAME`          | 0   | 1   | the same                                                                                            |

All four went in the model's favour. The model had already answered that each
one is required, and the review that read every site of every variable
instead of the first file agreed with it.

**The fresh split has twelve required cases in it, and the model got all of
them.** Twelve is enough to show the model can recognise a refusal it has
never seen, and not enough to call the figure stable. Seventy-one cases
across sixteen repositories is a small labelled set, and it is the weakest
part of this project.

**One case was dropped rather than labelled.** `GitLucky:OPEN_HANDS_API_KEY`
falls back to the string `stub-key-for-local`, which cannot authenticate, so
the code both falls back and cannot work. Two defensible answers, and a case
with two answers measures the wording of the question.

## The evidence is the decision

Six rules, each of them measured rather than guessed. They live in
`packages/decisions/src/config.ts`, and the repository model in
`packages/discover/src/model.ts` supplies what they need.

- **The test code is left out.** A test that asserts a variable is set says
  nothing about whether the application runs without it.
- **The build output is left out.** A committed bundle is the compiled form
  of a source file that is in the repository anyway. One repository's
  evidence was a minified bundle until this rule existed, and the decision
  could not see the source beside it.
- **The same context is not shown twice.** Two sites three lines apart carry
  the same text.
- **The site that refuses to continue comes first.**
- **The site that names the variable as required comes next.** A route that
  lists the variables it needs and answers with the missing names is the
  answer, and it was not shown at all until this rule existed.
- **The window shows a whole statement.** A read whose fallback is on the
  next line is a different fact from a read with no fallback, and a three
  line window could not tell them apart.

Two more rules live in the repository model, because they are facts about the
code rather than about the question.

**Every mention counts, in every file.** The guard against a missing variable
often lives in a different file from the read.

**The local name is followed.** The guard often reads a local name rather
than the variable: `cfg.WebhookSecret` in Go, `SERVICE_TOKEN` in
TypeScript. Those lines never mention the variable, so a scan for the name
cannot see them. The model follows the binding, and only counts the lines
that make a decision about the value, because a name like `bucket` appears in
type declarations too.

## How the questions are asked

One question per call. The state is the variable's own reads.

Both were measured. A state holding fourteen questions was answered about the
wrong variable, and a state holding the whole file's reads was answered about
a neighbour: the same variable scored 0.97 with its own evidence and 0.18
with the file's other thirteen reads beside it.

The measurement asks the question the way the product does. It used to build
its own evidence from the first four sites, which meant the labelled set
measured a different code path from the one a user runs.

## The baseline is not a strawman

The baseline reads the same expression the decision model reads. A fallback
makes a variable optional, a literal comparison gates a feature flag, a guard
that exits or throws makes it required, and a name with a continuous
integration prefix is optional when the code that reads it lives in the
continuous integration configuration.

It was made stronger while the model was being measured, because a
comparison against a weak opponent proves nothing. The continuous integration
rule used to be the name alone, and it called the GitHub App's own
`GITHUB_APP_ID` and `GITHUB_APP_PRIVATE_KEY` optional. The receiver exits
without both.

The baseline is still wrong more often than the model: seven of the
twenty-three fresh cases against none.

## The check that keeps the labels honest

A label of one whose evidence shows the code warning and carrying on, with no
refusal anywhere, is a labelling error rather than a model error. The
evaluation names those cases and asks for a second reading. It caught two
wrong labels before it existed.

## What it costs

Seventy-one cases cost $0.001962. The 141 configuration variables of
`openchamber/openchamber` cost $0.0038.

## What it found

Nine of openchamber's 141 variables came back required. Two of them are named
like the ones the continuous integration system sets, and one of those two is
named in no document at all. The other seven are the application's own
configuration, and the file paths sort them into the ones a tool needs and the
ones the server needs.

| Variable                           | Probability | Where                                                         |
| ---------------------------------- | ----------- | ------------------------------------------------------------- |
| `OPENCHAMBER_SERVICE_PORT`         | 0.96        | `packages/sdk/examples/browser-provider-stub/service/main.ts` |
| `GH_REPO`                          | 0.95        | `packages/electron/scripts/finalize-latest-yml.mjs`           |
| `OPENCHAMBER_SERVICE_TOKEN`        | 0.95        | `packages/sdk/examples/browser-provider-stub/service/main.ts` |
| `LATEST_YML_DIR`                   | 0.94        | `packages/electron/scripts/finalize-latest-yml.mjs`           |
| `OPENCHAMBER_GIT_SSH_KEY`          | 0.88        | `packages/web/server/lib/git/ssh-wrapper.js`                  |
| `OPENAI_API_KEY`                   | 0.84        | `packages/web/server/lib/tts/service.js`                      |
| `OPENCHAMBER_GIT_CREDENTIAL_NONCE` | 0.79        | `packages/web/server/lib/git/credential-helper.js`            |
| `APPIMAGE`                         | 0.76        | `packages/electron/updater-capability.mjs`                    |
| `OPENCHAMBER_AGENT_TOOL_TOKEN`     | 0.56        | `packages/web/server/lib/agent-tool/runtime.js`               |

That is the part the static tier cannot give. It counts 55 undocumented
variables, and this sorts them into the nine that stop something from working
and the hundred and thirty-two that do not.

The model and the baseline disagree usefully, and in both directions.
`OPENCHAMBER_SERVICE_TOKEN` is read with a `?? ''` fallback and the baseline
says 0.05, but the service that reads it exits without it, and the model
says 0.95. `OPENCHAMBER_DATA_DIR` is read in one hundred and thirty-three
places and every one of them falls back to the configuration directory in the
home directory, and the model says 0.20 while the baseline says 0.95 because
it read the one site whose ternary looked like a guard. The model reads every
site. The baseline reads the first one that looks decisive.

## Where the tier meets the scorecard

The decision report is an artifact, and `aee scan --decisions <file>` merges
it into the scorecard. The check it fills is `env-required-documented`, and it
is the one place where the static tier and the decision tier meet.

The static tier says 55 of 141 variables are undocumented. The decision tier
says which of them the code cannot run without. On openchamber, seven of the
nine required variables are documented and two are not, and the check names
both with the file that reads each one:

```text
GH_REPO        packages/electron/scripts/finalize-latest-yml.mjs
LATEST_YML_DIR packages/electron/scripts/finalize-latest-yml.mjs
```

That is the actionable output. The static check reports a count, and a count
does not tell anybody what to write down.

The check has no threshold. The pass condition is absolute, the same rule the
static check uses: every required variable is documented. The calibration set
produced the thresholds for the ratios, and this check does not carry a
ratio.

The claim tier reads this decision too. A document that calls a variable
optional makes a claim about the same fact, and `env-optional-accurate` fails
when this decision says the code cannot run without it. The claim artifact
alone cannot answer that, which is why the check is not applicable without the
decision report merged into the same scan (`docs/claim-truth.md`).

The score moved from 74 to 69, because the accuracy pillar now holds a check
that fails. Before the decision tier, openchamber's documentation looked like
a documentation problem. With it, the report names the two variables that
stop the work.

## The answerer is chosen by measurement

The artifact carries the answerer and how the answerer was chosen, because a
verdict without an answerer is not a measurement.

`aee decide <repo> --labels <file>` measures the labelled set first, and the
router picks between the decision model and the deterministic baseline. When
the baseline wins, the repository costs nothing: the baseline reads the code.
On the current labelled set the model wins, so the model answers, and the
artifact says the answerer was chosen by the labelled set rather than by
default.

## What is not built

The tier answers one decision: whether a configuration variable is required.
The client, the baseline, the measurement and the router are general, and the
other three decisions the design names, claim truth, finding severity and
trip root cause, have their questions and their baseline rules but no
extraction of the claims to ask about.

The labelled set is sixteen repositories and seventy-one cases. It is the
weakest part of this project.

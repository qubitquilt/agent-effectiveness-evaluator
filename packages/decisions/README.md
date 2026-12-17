# @aee/decisions

The decision tier: a decision model that answers a question about a
repository, a deterministic baseline it has to beat, the measurement that
compares them, and the router that picks between them.

## What it holds

- `src/types.ts` - the decision, the question, the state, and the verdict,
  and the two reports the scorecard reads (`aee-decisions/v1` and
  `aee-claims/v1`).
- `src/client.ts` - the OpenRouter decisions client.
- `src/config.ts` - the configuration requirement question, the deterministic
  baseline, and the evidence composer.
- `src/claims.ts` - the claim truth question, its deterministic baseline,
  and the evidence composer for a documented default or a documented optional
  variable. The optional claim's baseline is the config-requirement baseline,
  so the two decisions check each other.
- `src/evaluate.ts` - accuracy, balanced accuracy, the Brier score, the
  calibration error and the macro F1.
- `src/router.ts` - the gate between the decision model and the baseline.
- `src/runner.ts` - asking one question per call, and the cost of it.

## The rule that shapes every decision

**A decision model earns its seat or loses it.** The tier answers only when it
is measurably better than the deterministic baseline on a labelled set, and
the report says which one answered. A decision model that does not beat the
baseline costs money and adds a failure mode, so the router takes it away
from the user.

The gate is a margin, not a tie. The decision model has to be better on the
Brier score by 0.02 and must not be worse on accuracy. A tie goes to the
baseline, which is free.

## The baseline is not a strawman

The baseline reads the same expression the decision model reads, and it is
right about the majority of variables. A fallback makes a variable optional, a
literal comparison gates a feature flag, a guard that exits or throws makes it
required, and a name with a continuous integration prefix is optional when
the code that reads it lives in the continuous integration configuration.

The baseline was made stronger while the decision model was being measured,
because a comparison against a weak opponent proves nothing.

## One question per call

A state holding fourteen questions was answered about the wrong variable, and
a state holding a whole file's reads was answered about a neighbour: the same
variable scored 0.97 with its own evidence and 0.18 with the file's other
thirteen reads beside it. Each call carries one question and the evidence of
one variable.

## The evidence is the decision

The evidence composer is where the quality lives, and every rule in it was
measured rather than guessed.

- The test code is left out. A test that asserts a variable is set says
  nothing about whether the application runs without it.
- The build output is left out. A committed bundle is the compiled form of a
  source file that is in the repository anyway.
- The same context is not shown twice.
- The site that refuses to continue comes first.
- The site that names the variable as required comes next.
- The window shows a whole statement, because a read whose fallback is on the
  next line is a different fact from a read with no fallback.

The guard that refuses to continue often reads a local name rather than the
variable: `cfg.WebhookSecret` in Go, `SERVICE_TOKEN` in TypeScript. The
repository model follows those names, because a guard that is invisible to
the evidence cannot answer the question.

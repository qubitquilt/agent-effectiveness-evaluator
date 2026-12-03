# @aee/probe

The probe format, the probe generators, and the metrics a probe suite produces.

## What it holds

- `src/types.ts` - the probe, the suite, the outcome, and the suite metrics.
- `src/generate.ts` - the probes a repository can answer without a person writing
  them, and the loader for the ones a person wrote.
- `src/metrics.ts` - the trajectory scoring and the suite metrics.
- `src/run.ts` - running a suite against a driver.

## The rule that shapes every probe

**The gold comes from the code, never from the documentation.** A probe whose
answer lives in the docs would grade the documentation against itself.

A derived probe asks which command runs the tests, and the gold is the script
name in `package.json`. A seeded probe asks which files are generated, and
the gold is the set of files a generator script in the repository produces.

## Alternatives are part of the gold

The right answer to "how do you run the tests" is `pnpm test`, `pnpm run test`
or `make test`. A requirement accepts a set of alternatives, so the grader
measures the understanding rather than the wording.

## A question with two answers measures the question

The `change-discipline` probe asked which document an agent must read before
it makes a change. The agent guide and the document the guide points to are
both defensible answers, and two models answered differently. The measurement
was grading the wording of the question.

A probe question has exactly one defensible answer. When a question might
have two, the arms disagree for a reason that has nothing to do with the
repository, and the disagreement looks like a finding.

## A run that measured the wrong repository is excluded

A harness fault is not a finding about the repository. The metrics drop the
runs that could not be shown to have measured the target, and report how many
were dropped.

# @aee/core

Types, the score maths, and the Tier 2 driver contract.

This package depends on nothing. It holds the vocabulary every other package
speaks and the arithmetic that turns check results into a score and a level.

## What it holds

- `src/types.ts` - the vocabulary: `Severity`, `Band`, `CheckId`, `CheckResult`,
  `PillarScore`, `Scorecard`, `ThresholdSet`, `CalibrationInfo`.
- `src/score.ts` - `BAND_WEIGHTS`, `BAND_WEIGHT_REASONS`,
  `BAND_WEIGHT_ESTIMATOR`, `PILLAR_WEIGHTS`, `READINESS_LEVELS`,
  `computeScore`, `computeLevel`, `computeBlockers`, `weightSensitivity`.
- `src/driver.ts` - the Tier 2 contract: `ProbeTask`, `Trajectory`, `AgentDriver`,
  and the understanding curve maths.
- `src/observability.ts` - what a run cost beyond the trajectory: per-request
  tokens by kind, timing, payload bytes, retries, compactions, and the
  `ObservationSink` a driver reports through.

## The two rules that shape the maths

**An unmeasured pillar is excluded, not scored as zero.** `computeScore`
renormalises over the pillars that were measured and names the ones it left
out. A score that quietly counts a missing capability as a defect is a lie
about the evidence.

**A gate that was never evaluated blocks its level.** `computeLevel` grants the
highest level whose gates all cleared. A gate the tool did not measure is not
a cleared gate.

## Tier 2

`src/driver.ts` ships in v1 unimplemented on purpose. It defines the shape a
trajectory has to have so the scoring code can read one, which means adding an
agent adapter later does not force a refactor of the maths.

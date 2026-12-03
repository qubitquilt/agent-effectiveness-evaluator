# Tier 2 agent pilot protocol

The pilot is the experiment that replaces the priors in the scoring model. Until it runs, the band weights are estimates, and the report says so. This file states the hypothesis, the design, the measurements, and the decision rule that turns the results into new weights.

## The hypothesis

The band weights for `surface` and `active` approximate the probability that a task loads a document in that band.

```text
H0: BAND_WEIGHTS.surface = 0.40 is a reasonable estimate of P(a task loads a surface README)
H1: BAND_WEIGHTS.active  = 0.25 is a reasonable estimate of P(a task loads a current document)
```

The `always` and `repo` weights are not in question. `always` is 1.00 because a session loads the root documents without a decision. `repo` is 1.00 because the agent must consult the repository to find the configuration, the services, and the packages.

The archive weight of 0.05 is a prior with a separate problem, described under [the archive estimate](#the-archive-estimate).

## The design

One fixed agent, one fixed model, five repositories, three probe tasks per repository, fifteen trajectories in total.

| Parameter                  | Value      | Reason                                                                                                          |
| -------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------- |
| Repositories               | 5          | Enough to span the score range, few enough to author 15 probe tasks by hand with gold entities taken from code. |
| Probe tasks per repository | 3          | One per band, so every band is reachable and the load rate for each is measurable.                              |
| Trajectories               | 15         | 5 repositories x 3 tasks, one run each, no repeats.                                                             |
| Agent                      | One, fixed | The pilot measures the repository, not the agent. Two agents mix two variables.                                 |
| Model                      | One, fixed | Same reason. The model identifier is recorded with every trajectory.                                            |
| Repeats                    | None       | A repeat per trajectory would triple the cost for a variance estimate that 15 points cannot support.            |

### The repositories

Chosen to span the measured score range from the calibration set, with a gap at each end so the middle of the range is not over-represented.

| Repository            | Calibration score | Position in the range |
| --------------------- | ----------------- | --------------------- |
| simple-scavenger-hunt | 43                | Low end               |
| runpacks              | 56                | Lower middle          |
| career-canvas         | 65                | Middle                |
| pr-viewer             | 69                | Upper middle          |
| qubit-quillt-web      | 72                | High end              |

### The probe tasks

Each repository gets three tasks, one aimed at each band:

| Task | Aimed at  | The agent has to find the answer in                                     |
| ---- | --------- | ----------------------------------------------------------------------- |
| 1    | `always`  | The root agent guide.                                                   |
| 2    | `surface` | A package surface README.                                               |
| 3    | `active`  | Another current document, such as a development guide or a design note. |

A task is only useful if the agent has a reason to open the document the task aims at. The prompt is written so that the answer is not reachable without it, and the required reads are recorded so the pilot can tell a task that was never attempted from a task that was attempted and failed.

### What a probe task carries

The `ProbeTask` type in `packages/core/src/driver.ts` fixes the shape:

```text
id                task identifier
surface           the area of the repository the task is about
prompt            the instruction given to the agent
goldEntities      entities that must appear for the agent to be correct
forbiddenEntities entities that indicate the agent believed something false
requiredReads     files the agent must read to answer
maxTurns          the turn budget
```

The gold entities come from the code. A task author reads the implementation, picks the identifiers, the function names, the flags, and the values that a correct answer has to contain, and writes them into the gold set. Nothing in the gold set comes from the documentation, because the documentation is the thing under test. The forbidden entities come from the defects the static scan has already located in that repository, so a trip is attributable to a real defect rather than to an invented mistake.

## What the pilot replaces besides the weights

The pilot is not only a weight measurement. It is the tier that supplies the three checks that gate readiness level 5.

| Check            | What it measures                                                       |
| ---------------- | ---------------------------------------------------------------------- |
| `probe-coverage` | The share of the repository the probes actually exercised.             |
| `probe-success`  | The share of probes the agent answered correctly.                      |
| `trip-rate`      | The rate at which the agent asserted something the code says is false. |

A gate that was never evaluated blocks its level, so level 5 is unreachable until these three exist. The pilot also fills the comprehension pillar, which carries a weight of 0.10 and is excluded from the composite today. Both gaps close when the pilot lands, and the composite divisor moves from 0.90 to 1.00.

That changes the score arithmetic, so the calibration set has to be re-measured and the thresholds re-derived when the pilot lands. The weight change alone already forces that. The pillar change forces it a second time.

## What is recorded per trajectory

The driver records the raw session. Everything else is derived from it.

| Recorded               | Source                                  | Use                                                                   |
| ---------------------- | --------------------------------------- | --------------------------------------------------------------------- |
| Turn index, role, text | `Trajectory.turns`                      | The curves are computed over turns.                                   |
| Files read per turn    | `TrajectoryTurn.filesRead`              | The band load rate and the wasted-read count.                         |
| Final answer           | `Trajectory.finalAnswer`                | Inspected for entities the agent stated outside the turn log.         |
| Duration               | `Trajectory.durationMs`                 | Wall-clock cost per trajectory.                                       |
| Tokens                 | `Trajectory.tokens`                     | Cost per trajectory, when the adapter reports them.                   |
| Agent name and model   | `AgentDriver.name`, `AgentDriver.model` | Held fixed and recorded, so a stray change is visible in the results. |

Derived per trajectory:

| Derived               | Function                                         | Use                                            |
| --------------------- | ------------------------------------------------ | ---------------------------------------------- |
| Read curve            | `understandingCurve(trajectory, gold, "read")`   | How much of the gold set the agent saw.        |
| Stated curve          | `understandingCurve(trajectory, gold, "stated")` | How much of the gold set the agent used.       |
| Time to understanding | `timeToUnderstanding(curve, threshold)`          | Turns to correctness, per curve.               |
| Trips                 | `trips(trajectory, forbiddenEntities)`           | Wrong assertions, with the turn index of each. |
| Wasted reads          | `wastedReads(trajectory, goldEntities)`          | Files that cost context and produced nothing.  |
| Bands read            | `bandFor(file)` per file read                    | The load rate estimator.                       |

### The read and stated curves

Both curves are computed for every trajectory, and the gap between them is recorded per turn:

```text
G(t) = U_read(t) - U_stated(t)
```

A trajectory with a high read curve and a low stated curve is a guidance problem: the document was read and did not land. A trajectory with a low read curve is a navigation problem: the agent never found the document. The two need different fixes, and the pilot reports them separately.

## How the load rate is measured

The estimator for a band is the fraction of trajectories in which the agent read at least one document in that band.

```text
load_rate(band) = |{ trajectories that read at least one document in band }| / 15
```

Each file the agent read is mapped to its band with `bandFor`, the same function the static analysis uses, so the two halves of the tool agree on what a band is.

The denominator is all 15 trajectories, not only the trajectories aimed at that band. A band aimed at by one task in three still contributes to the rate when the other two tasks happen to touch it, and that is the point: the weight is supposed to describe a task in general, not a task designed to reach that band.

### The trip rate per finding class

Every forbidden entity is bound, when the probe is authored, to one finding class and one band. The binding comes from the defect the static scan reported for that repository, so the class and the band are the same ones the score weights.

```text
trips(class)   = trajectories in which the agent asserted a forbidden entity of that class
exposed(class) = trajectories that were given a probe task carrying that class
trip_rate(class) = trips(class) / exposed(class)
```

The trip rate is compared against the weight of the band that holds the class:

```text
trip_rate(class)  >  BAND_WEIGHTS[band(class)]
```

means the defect fires more often than the band weight says it should, and the weight for that band is too low.

The comparison is the second half of the hypothesis. The load rate says how often a document is opened. The trip rate says what happens when it is opened and it is wrong. A band can be loaded often without producing trips, which would mean the weight is right and the documents in it are right too.

## How the pilot output replaces each prior

| Prior                  | Current value | Replaced by                           | Estimator                                 |
| ---------------------- | ------------- | ------------------------------------- | ----------------------------------------- |
| `BAND_WEIGHTS.surface` | 0.40          | P(a task loads a surface README)      | `load_rate(surface)` over 15 trajectories |
| `BAND_WEIGHTS.active`  | 0.25          | P(a task loads a current document)    | `load_rate(active)` over 15 trajectories  |
| `BAND_WEIGHTS.archive` | 0.05          | P(a task loads a historical document) | Needs a larger run. See below.            |

The replacement procedure, in order:

1. Compute the load rate for the band over the 15 trajectories.
2. Compare it with the current prior. If the difference is within the tolerance set before the run, the prior stays and the pilot is recorded as confirming it.
3. If it is outside the tolerance, replace the value in `BAND_WEIGHTS` in `packages/core/src/score.ts`.
4. Remove the entry from the `priors` array in `buildCalibration` in the same file. The `priors` array is what the report prints, so an entry that stays there keeps saying "(prior)".
5. Re-derive the thresholds in `evals/thresholds.json`, because a band weight change moves the rates that the thresholds are derived from.
6. Re-scan the calibration set and update the score table in [calibration.md](calibration.md).
7. Re-run the fixture suite. The fixtures carry expected scores with a tolerance of 12 points, so a weight change that breaks a fixture has to be explained before it ships.

### The archive estimate

The archive prior of 0.05 cannot be replaced by a 15-trajectory run. At that rate, 15 trajectories are expected to produce about 0.75 archive reads in total. A rate estimated from zero or one observation is not an estimate.

The archive weight stays at 0.05 until a larger run measures it, and the run has to be sized for the observation. Estimating a probability of 0.05 to within a factor of two needs on the order of a hundred trajectories with archive reads in scope, which means a different task mix: probes that deliberately route through a plan or an ADR, or a repository set with a heavier archive band.

The archive weight is the one number in the model with the least evidence behind it. It is also the one with the smallest effect on the score, which is why it is a good candidate to leave as a prior.

## The cost estimate

The cost is small. The token counts below are planning assumptions, not measurements, and the first run replaces them with the real numbers because the driver records `durationMs` and `tokens`.

Assumptions:

| Quantity                             | Planning figure | Basis                                             |
| ------------------------------------ | --------------- | ------------------------------------------------- |
| Model calls per trajectory           | 11              | 10 working turns plus the final answer.           |
| Files read per trajectory            | 6               | The required reads plus exploration.              |
| Average file read                    | 2.5k tokens     | A 400-line document or a 200-line source file.    |
| Average input context per model call | 18k tokens      | The growing transcript plus the last tool result. |
| Output per model call                | 400 tokens      | One short reasoning step or one tool call.        |

Per trajectory:

```text
input  = 11 calls x 18k        = 198k tokens
output = 11 calls x 0.4k       =   4.4k tokens
```

For the full pilot:

```text
input  = 15 x 198k = 2.97M tokens
output = 15 x 4.4k = 66k tokens
```

At two price points, read from the provider's list at run time:

| Model tier | Input per million | Output per million | Pilot cost  |
| ---------- | ----------------- | ------------------ | ----------- |
| Budget     | $0.30             | $1.20              | about $1.00 |
| Mid        | $3.00             | $15.00             | about $9.90 |

The API key is an OpenRouter key. `DriverOptions` carries it, and it is never logged and never written to the repository.

The token cost is not the real cost. Authoring 15 probe tasks means reading 5 repositories closely enough to pick gold entities from the code and to bind forbidden entities to real defects. That is hours of engineer time, and it is the part of the pilot that cannot be automated away.

## Until the pilot runs, the weights are priors

This is the statement the tool makes in every report, in the calibration block:

```text
BAND_WEIGHTS.surface = 0.4 (prior). Replaced by: agent pilot: P(surface README loaded per task)
BAND_WEIGHTS.active = 0.25 (prior). Replaced by: agent pilot: P(active doc loaded per task)
BAND_WEIGHTS.archive = 0.05 (prior). Replaced by: agent pilot: P(historical doc loaded per task)
```

The score that comes out of a Tier 0 scan is therefore a statement about the documentation, weighted by an estimate of exposure. It is not a measurement of how an agent behaves on that documentation. The report must not be read as the second.

## What the pilot cannot answer

Stated before the run, so the results are not over-read.

- **One agent, one model.** The load rate is a property of the agent's reading strategy as much as of the repository. A different agent reads different files. The pilot measures this agent on these repositories.
- **Fifteen trajectories.** A load rate estimated from 15 observations has a wide interval. The protocol fixes the tolerance before the run and the result is reported with its count, not as a bare number.
- **Synthetic tasks.** The probe tasks are written by the same people who wrote the repositories. The tasks are more pointed than real tickets, and the load rate is therefore an upper bound on what a real ticket would produce.
- **No repetition.** The design measures the typical case, not the variance of the agent. A single run per task cannot separate a repository effect from a lucky turn.

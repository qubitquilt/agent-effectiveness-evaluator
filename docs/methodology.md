# Measurement method

AEE answers one question: how much of this repository can an agent understand correctly, how fast, and where does it get something wrong. The method below describes what is measured, how a measurement becomes a number, and which parts of the model are measured facts and which are stated policy.

## The unit of measurement

The unit of measurement is a **check result**. One boolean per check, per repository, with the exposure band the check examined attached.

A check result is not a file, a document, or a count of defects. The reasoning: an agent does not fail on a single stale path, it fails on the class of defect that the path belongs to. Forty stale paths in one root document are one broken document, not forty problems. The check result names the class, and the findings array carries the individual instances.

Every check result carries four fields that the score depends on:

| Field        | Meaning                                                                                            |
| ------------ | -------------------------------------------------------------------------------------------------- |
| `id`         | The defect class, for example `path-missing-always`.                                               |
| `pillar`     | The pillar the class belongs to: orientation, accuracy, actionability, coverage, or comprehension. |
| `band`       | The exposure band the check examined. The band carries the weight.                                 |
| `applicable` | False when the check could not run on this repository. A check that cannot run is not a failure.   |

A check that is not applicable is excluded from the pillar it belongs to. It never contributes a zero.

## The understanding curve

Tier 2 measures how fast an agent reaches correct understanding. The measurement is a curve over the turns of one trajectory.

A **trajectory** is the record of one agent session against one task. It holds the turns, the final answer, the wall-clock duration, and the token count when the adapter reports it. Each turn carries a role (`assistant` or `tool`), the text, and the repository-relative paths the agent read in that turn.

Alongside the trajectory, an adapter that observes its agent reports an **observation**: every model request with its tokens by kind, its timing and time to first token, the payloads that moved, the retries and compactions in between, and a count of every event the parser did not interpret. The observation is what token and payload monitoring reads, and it is recorded separately from the trajectory so a run can be audited and billed after the fact. See [observability.md](observability.md).

Given a set of gold entities, the curve at turn `t` is:

```text
U(t) = |{ e in gold : e appears at or before turn t }| / |gold|
```

The curve is monotone, because the set of seen entities only grows.

### Read curve and stated curve

Two curves are worth keeping apart, and the driver exposes both.

| Curve        | Role that counts | What it means                                    |
| ------------ | ---------------- | ------------------------------------------------ |
| Read curve   | `tool`           | The entity appeared in something the agent read. |
| Stated curve | `assistant`      | The agent put the entity into its own words.     |

The gap between them at a given turn is the "saw it, did not use it" signal:

```text
G(t) = U_read(t) - U_stated(t)
```

A wide gap means guidance exists and the agent read it, but the guidance did not land. That gap is the most actionable number the Tier 2 measurement produces, because it separates a missing document from an ineffective one. A missing document shows up as a low read curve. An ineffective document shows up as a high read curve and a low stated curve.

### Time to understanding

`timeToUnderstanding(curve, threshold)` returns the first turn index at which the curve reaches the threshold, or null when it never does. Null is a result, not a failure of the measurement: it means the agent never stated enough of the gold set to be considered correct within the trajectory.

### Wasted reads

Wasted reads are the files an agent paid context for and did not use. The attribution is per turn: if a turn produced no new gold entity, every file read in that turn is marked wasted. The rule is coarse on purpose. The data available is the turn, so the turn is the unit of attribution.

A high wasted-read count means the repository spends an agent's context on material that does not move the task forward. That is a documentation cost, not an agent defect.

## Probes and gold entities

A **probe** is one task handed to an agent, with the answer known in advance.

```text
ProbeTask
  id               task identifier
  surface          the area of the repository the task is about
  prompt           the instruction given to the agent
  goldEntities     entities that must appear for the agent to be correct
  forbiddenEntities entities that indicate the agent believed something false
  requiredReads    files the agent must read to answer
  maxTurns         the turn budget for the task
```

Gold entities come from the code, never from the documentation. This is the load-bearing rule of the whole Tier 2 design.

The documentation is what is under test. If the gold set came from the documentation, then a repository with a wrong document would define its own wrong answer, and the agent would score well by parroting the defect. Deriving the gold set from the code makes the code the ground truth and the documentation the thing being measured against it.

The same rule applies to forbidden entities: an entity the agent must not assert is derived from the code, or from a defect the static scan has already located. The forbidden entity is the string the defect actually contains.

## Trips and attribution

A **trip** is a moment where the agent asserts something the code says is false. `trips(trajectory, forbiddenEntities)` returns one entry per occurrence, with the turn index at which it happened.

Attribution has two layers.

**From trip to defect.** Each forbidden entity is bound, when the probe is authored, to one finding class and one band, taken from the defects the static scan already found in that repository. A trip is therefore attributable to the same defect class and the same exposure band that the score weights. The two halves of the tool, the static score and the agent behaviour, are measured over the same defect taxonomy.

**From trip to cost.** The band of the attributed defect carries the exposure weight. The trip rate for a defect class is compared against the weight of the band that holds it:

```text
trip_rate(class) = trips(class) / trajectories exposed to that class
```

If the trip rate for a class exceeds the exposure weight of its band, the weight is too low: the defect fires more often than the model says it should. If the measured load probability for a band is higher than the weight, the same conclusion follows from the other direction.

## Exposure bands

Not every document is read on every task. The band model records how likely an agent is to load the document a defect lives in.

| Band      | What lives there                                                   | Weight | Load behaviour                                      |
| --------- | ------------------------------------------------------------------ | ------ | --------------------------------------------------- |
| `always`  | The root agent guide and the root README                           | 1.00   | Loaded at session start.                            |
| `repo`    | Repository-wide facts: configuration variables, services, packages | 1.00   | The agent must consult the repository to find them. |
| `surface` | A surface `README.md`                                              | 0.40   | Loaded for a task touching that surface.            |
| `active`  | Other current documentation                                        | 0.25   | Loaded on demand.                                   |
| `archive` | Plans, ADRs, retros, audits                                        | 0.05   | Rarely needed for current work.                     |

A defect in the same document costs more when that document is always loaded. The weight is the probability that the defect reaches the agent.

### Severity, exposure and contribution are three quantities

The model keeps them apart on purpose, because each answers a different question and none can stand in for another.

| Quantity     | The question it answers                                        | Where it lives                                  |
| ------------ | -------------------------------------------------------------- | ----------------------------------------------- |
| Severity     | How badly does a defect hurt an agent that encounters it?      | `Finding.severity`                              |
| Exposure     | How likely is a task to load the document the defect lives in? | `BAND_WEIGHTS`                                  |
| Contribution | What does removing the documentation change in a pilot arm?    | The pilot's `entryFile`, `otherDocs`, `allDocs` |

Exposure is the band weight. Severity is not the weight: a blocker in an archive document is still rarely loaded. Contribution is not the weight either. It is the effect of removing documents, measured conditional on one model, and it can be zero while exposure is high because the agent answered without needing the document. A per-band ablation arm would produce another model-dependent contribution, not a load probability.

### Why archive documents carry a near-zero weight

Archive documents describe decisions that the code has already absorbed. A stale plan in an old ADR changes nothing about the current system, and an agent working on current code has no reason to open it. Archive documents account for roughly a third of raw defect counts in the calibration set, so weighting them like always-loaded documents would let historical noise set the score of a repository whose live documentation is in good shape.

Near zero, not exactly zero. An archive document sometimes holds the only surviving record of a decision, and a task can route through one.

Every band weight is a policy value, and each one carries its reason in the report. `always` and `repo` are certain exposure by construction. `surface`, `active` and `archive` are policy estimates of how often a task reaches those bands. The estimator that would measure them is `P(document loaded | band, task kind, surface touched)`, counted over the files read per turn in recorded trajectories with bootstrap intervals. It is not the pilot's ablation arms, which measure contribution. No trajectory corpus is committed yet, so the weights stay policy until one exists. See [pilot-protocol.md](pilot-protocol.md).

## How the two tiers join

The static tier measures whether the documentation is true. The probe tier
measures what an agent does with it. The score is the join.

```sh
aee scan <repo> --probe <pilot-report.json>
```

The pilot report contributes three checks to the comprehension pillar:

| Check            | What it measures                                               | The threshold      |
| ---------------- | -------------------------------------------------------------- | ------------------ |
| `probe-coverage` | The share of the probed areas the agent answered at least once | `probeCoverageMin` |
| `probe-success`  | The share of probes the agent answered correctly               | `probeSuccessMin`  |
| `trip-rate`      | The trips per probe the agent made                             | `probeTripMax`     |

All three thresholds come from the measured distribution across the pilot
runs, the same rule as the rest, and the pilot report is named in the
scorecard's calibration block together with the model that produced it.

A repository that scores well on its documentation and badly under an agent
now scores badly. Before the join, the score said what the documentation
looked like, and the agent behaviour was a separate file.

## The score

Let `w(c)` be the band weight of check `c`. For each pillar `p`:

```text
applicable(p) = { c : c.pillar = p and c.applicable }

pillar(p) = round( 100 * sum over c in applicable(p) with c.pass of w(c)
                        / sum over c in applicable(p) of w(c) )
```

A pillar with no applicable check has no score. It is excluded, not scored as zero.

The composite is the weighted mean of the pillars that were measured, renormalised over the weights that remain:

```text
measured = { p : pillar(p) exists }

score = round( sum over p in measured of W(p) * pillar(p)
               / sum over p in measured of W(p) )
```

The pillar weights `W` are policy:

| Pillar        | Weight | What it asks                      |
| ------------- | ------ | --------------------------------- |
| Orientation   | 0.20   | Can an agent find where to start? |
| Accuracy      | 0.35   | Is the documentation true?        |
| Actionability | 0.20   | Can an agent do the work?         |
| Coverage      | 0.15   | Is everything described?          |
| Comprehension | 0.10   | Does the guidance land?           |

Accuracy carries the most weight because a false document is worse than a missing one: a missing document makes an agent look, a false document makes an agent act.

The comprehension pillar has no checks in Tier 0, so it is excluded and the composite divisor is 0.90 in practice. The report names every excluded pillar under "Not measured".

## Readiness levels

A score is a number on a line. A level is a set of gates. The level answers "what is the next thing to fix", which a score band cannot.

```text
level(repo) = the highest L such that every check in requires(L) clears
```

The requires lists are cumulative, so clearing a level clears everything below it.

| Level | Name        | Gates added at this level                                                              |
| ----- | ----------- | -------------------------------------------------------------------------------------- |
| 1     | Oriented    | `entry-present`                                                                        |
| 2     | Navigable   | `link-integrity-always`, `path-missing-always`                                         |
| 3     | Actionable  | `command-claim-always`, `setup-commands-resolve`, `build-test-targets`                 |
| 4     | Complete    | `service-documented`, `surface-documented`, `entry-reachability`                       |
| 5     | Trustworthy | `link-anchor-always`, `env-documented`, `probe-coverage`, `probe-success`, `trip-rate` |

The report also names the checks that stand between the repository and the next level.

Three rules decide whether a gate blocks its level.

| State of the gate            | Blocks the level                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------- |
| Present, applicable, failing | Yes                                                                                         |
| Present, not applicable      | No. The repository does not have that capability, and a missing capability is not a defect. |
| Absent from the check list   | Yes. A gate the tool did not measure is not a cleared gate.                                 |

The consequence is that Tier 0 never reaches level 5. `probe-coverage`, `probe-success`, and `trip-rate` gate level 5 and have no implementation, so they never appear in a check list and level 5 is never granted. The report names them in the blocking list with the note "not evaluated in this tier".

When no level clears, the level number is still 1 and the name is "Not oriented", because level 1 is the floor. A repository with no root document reports "Level 1 (Not oriented)" and names `entry-present` in the blocking list.

### Blockers

Two checks are registered blockers: `entry-present` and `setup-commands-resolve`. A repository that fails either is unfit for agentic work as it stands.

`env-documented` becomes a blocker when the share of undocumented configuration variables reaches `envBlockerPercent`, which is 50. At that point setup cannot be completed and the failure is a blocker rather than a degrade.

## Confidence and calibration

Every report carries a calibration block. It states four things.

**Which set the numbers came from.** `calibrationSet` and `calibrationSize`. The CLI tags every scan with the set named in the shipped calibration file (`multi-org-24`, 24 repositories across four organisations), read from the thresholds in force rather than hardcoded. A scan that falls back to the built-in defaults because the calibration file is missing carries `thresholdSource: "built-in-defaults"` in its thresholds block and names the fallback in the Markdown calibration section, so a fallback scan never reads as a calibrated one.

**Which weights are policy and which are measured.** The `bandWeights` array states, for every band, the value, whether its basis is `policy` or `measured`, and the reason or provenance. A policy value names the reason for the choice; a measured value names the estimator and the interval that produced it. When any weight is policy, `bandWeightEstimator` names the estimator that would measure load probability, so the report says what could replace the policy rather than promising an experiment that cannot.

**How sensitive the score is to the weights.** `weightSensitivityPoints`. The code scales one pillar weight at a time by a factor of 0.8 and by a factor of 1.2, renormalises the weight vector so it still sums to one, recomputes the score, and keeps the largest absolute change. The report prints the number for that repository.

**Which thresholds were in force.** The `thresholds` block, with a provenance string per threshold naming the calibration set and the measurement that produced the number. See [calibration.md](calibration.md).

Two more properties back the numbers.

The scorecard carries an `inputDigest`, a SHA-256 over the documentation text, the inventories, the thresholds, and the tool version. Timestamps and file modification times are excluded on purpose. The same repository content produces the same digest and the same score.

The evaluation suite scans every fixture three times and fails on any score spread. The determinism threshold is zero.

## Measured sensitivity

Two facts bound how much the numbers depend on the choices in the model.

**Fact 1, pillar weights.** Moving any single pillar weight by plus or minus 20 percent changes the score by at most 4 points on the 24-repository calibration set (remeasured on the widened set, 2026-12-15). The ranking of repositories does not depend on the exact weight split. Both directions are measured, matching the two factors the code applies.

**Fact 2, band weights.** The archive band carries roughly a third of the raw defect count and an exposure weight of 0.05. The number of defects in a repository and the number that weigh on the score disagree by design, and that disagreement is the reason the band model exists. The same reasoning puts the surface and active weights below the always and repo weights. Those are policy values, and the pilot's ablation arms cannot replace them: an arm measures contribution, not load probability.

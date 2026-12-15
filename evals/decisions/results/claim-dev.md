# The claim truth decision against the deterministic baseline

27 labelled claims, from the dev split.

> Every label was set by reading the code, before the decision model was run on the case. One means the code supports the documented default. Zero means it does not: the code uses a different value, the variable has no such default, or the code does not read the variable at all. The claim is the pair of the variable and the value the document names, so the same fact written in three documents is one case. Three cases were dropped rather than labelled because the code admits two defensible readings: the bench emission profile, whose default the adapter sets and the runner leaves unset, and the two HMR ports, which the desktop scripts and the web script default differently. The split field says what the case is for: dev is the split the evidence rules were written against, holdout is the split the model had already been run on, and fresh is the split from repositories the model had never seen. Grown in December 2026 (issue #21) by mining documented defaults against code across available repositories and reading every disagreement before labelling: disagreements were overwhelmingly extractor artifacts or cases where the effective default matched the document, and the zero cases above are the residue. Mining disagreements biases the set toward extractable claims, so prevalence of wrong defaults must not be read off it. Cases dropped rather than labelled in that round include ones with two defensible code paths (an agent gateway protocol that defaults by deployment kind, a log directory resolved against two different roots, an ambiguous upload cap unit) and grammar artifacts where the value bound to the wrong variable.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 0.8148         | 0.9259   |
| Balanced accuracy | 0.9038         | 0.9615   |
| Brier score       | 0.125          | 0.1242   |
| Calibration error | 0.2181         | 0.213    |
| Cost              | $0.004776      | $0       |
| Cost per case     | $0.000177      | $0       |

Positive rate of the labelled set: 0.963.

**The baseline answers**.

the decision model's accuracy of 0.8148 is worse than the baseline's 0.9259

The decision model was wrong on 5 of 27 cases, the baseline on 2.

### The cases the decision model got wrong

- `boop:BOOP_EXPERT_TIMEOUT_MS=15 min`, labelled 1, answered 0.19
- `boop:BOOP_SELECT_MAX_LINES=1500`, labelled 1, answered 0.43
- `boop:BOOP_STE_LINT_ENABLED=1`, labelled 1, answered 0.14
- `boop:BOOP_VALIDATE_ENABLED=1`, labelled 1, answered 0.11
- `boop:BOOP_ADVERSARY_ENABLED=1`, labelled 1, answered 0.34

## Every case

| Case                                       | Label | Model | Baseline |
| ------------------------------------------ | ----- | ----- | -------- |
| boop:BOOP_STE_MAX_DRIFT=0                  | 1     | 0.92  | 0.95     |
| boop:BOOP_STE_MAX_ITERATIONS=3             | 1     | 0.98  | 0.95     |
| boop:BOOP_META_REVIEW_PASSES=2             | 1     | 0.99  | 0.95     |
| boop:BOOP_AUTOFIX_MAX_ITERATIONS=4         | 1     | 0.97  | 0.95     |
| boop:BOOP_AUTOFIX_MAX_FILES=10             | 1     | 0.99  | 0.95     |
| boop:BOOP_AUTOFIX_MAX_LINES=200            | 1     | 0.99  | 0.95     |
| boop:BOOP_AUTOFIX_DEADLINE_MS=1200000      | 1     | 0.98  | 0.95     |
| boop:BOOP_RUNNER_CALL_TIMEOUT_MS=1500000   | 1     | 0.91  | 0.95     |
| boop:BOOP_STEP_CAP=25                      | 1     | 0.99  | 0.95     |
| boop:BOOP_CHUNK_TIME_BUDGET_MS=1200000     | 1     | 0.95  | 0.95     |
| boop:BOOP_EXPERT_TIMEOUT_MS=15 min         | 1     | 0.19  | 0.95     |
| boop:BOOP_WALKTHROUGH_TIMEOUT_MS=10 min    | 1     | 0.90  | 0.95     |
| boop:BOOP_BENCH_WALL_CLOCK_MS=25 minutes   | 1     | 0.73  | 0.50     |
| boop:BOOP_MAX_OUTPUT_TOKENS=100k           | 1     | 0.90  | 0.50     |
| boop:BOOP_CACHE_CAP_MB=256                 | 1     | 0.98  | 0.95     |
| boop:BOOP_SELECT_MAX_LINES=1500            | 1     | 0.43  | 0.05     |
| boop:BOOP_CHUNK_MAX_FILES=20               | 1     | 0.93  | 0.95     |
| boop:BOOP_CHUNK_MAX_LINES=800              | 1     | 0.89  | 0.95     |
| boop:BOOP_CHUNK_MAX_CHUNKS=6               | 1     | 0.87  | 0.95     |
| boop:BOOP_DECISION_MODEL=typesafe/jev-1.13 | 1     | 0.81  | 0.95     |
| boop:BOOP_LLM_PROVIDER=openrouter          | 1     | 0.93  | 0.95     |
| boop:BOOP_STE_LINT_ENABLED=1               | 1     | 0.14  | 0.50     |
| boop:BOOP_VALIDATE_ENABLED=1               | 1     | 0.11  | 0.50     |
| boop:BOOP_CHECKPOINT_ENABLED=1             | 1     | 0.66  | 0.50     |
| boop:BOOP_ADVERSARY_ENABLED=1              | 1     | 0.34  | 0.50     |
| boop:BOOP_DECISIONS_ENABLED=1              | 1     | 0.65  | 0.05     |
| boop:BOOP_STE_MAX_ITERATIONS=5             | 0     | 0.02  | 0.05     |

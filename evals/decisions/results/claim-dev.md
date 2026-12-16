# The claim truth decision against the deterministic baseline

27 labelled claims, from the dev split.

> Every label was set by reading the code, before the decision model was run on the case. One means the code supports the documented default. Zero means it does not: the code uses a different value, the variable has no such default, or the code does not read the variable at all. The claim is the pair of the variable and the value the document names, so the same fact written in three documents is one case. Three cases were dropped rather than labelled because the code admits two defensible readings: the bench emission profile, whose default the adapter sets and the runner leaves unset, and the two HMR ports, which the desktop scripts and the web script default differently. The split field says what the case is for: dev is the split the evidence rules were written against, holdout is the split the model had already been run on, and fresh is the split from repositories the model had never seen. Grown in December 2026 (issue #21) by mining documented defaults against code across available repositories and reading every disagreement before labelling: disagreements were overwhelmingly extractor artifacts or cases where the effective default matched the document, and the zero cases are the residue. Mining disagreements biases the set toward extractable claims, so prevalence of wrong defaults must not be read off it. A documented default that names another variable is labelled one only when every resolution path lands on that variable (lobe:SMTP_FROM=SMTP_USER, lobe:LOBEHUB_URL=APP_URL); when a further terminal fallback exists the case is dropped, and when the documented value is a plain value the terminal default differs from, it is labelled zero (ekko:HERMES_WEBUI_STATE_DIR). Cases dropped rather than labelled in that round, by id: lobe:AGENT_GATEWAY_PROTOCOL=1 (defaults by deployment kind), lobe:ONLYBOXES_JIT_ISSUER=APP_URL (falls through to 'lobehub' when APP_URL is unset), lobe:APP_URL=http://localhost:<PORT> (placeholder value, several defaults), lobe:PORT=3010 (e2e port, several server defaults), oh-my-claudecode:OMC_JEV_LOG_DIR=~/.omc/state/jev and =state/jev (two consumers resolve against two roots), lightdash:APPS_S3_BUCKET=lightdash-apps (a tracked env template sets it; the code leaves it unset), jcodemunch:JCODEMUNCH_WATCH_DEBOUNCE_MS=2000 (config-layer default 2000 against an env fallback of 200), opaline:APP_URL=http://localhost:4010 (4010 for the main server, 4100-derived for the self-hosted server), openclaw:CHOKIDAR_INTERVAL=30 seconds (30 s for the memory watcher, 100 ms elsewhere).

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 0.8148         | 0.9259   |
| Balanced accuracy | 0.9038         | 0.9615   |
| Brier score       | 0.1227         | 0.1242   |
| Calibration error | 0.2141         | 0.213    |
| Cost              | $0.004776      | $0       |
| Cost per case     | $0.000177      | $0       |

Positive rate of the labelled set: 0.963.

**The baseline answers**.

the decision model's accuracy of 0.8148 is worse than the baseline's 0.9259

The decision model was wrong on 5 of 27 cases, the baseline on 2.

### The cases the decision model got wrong

- `boop:BOOP_EXPERT_TIMEOUT_MS=15 min`, labelled 1, answered 0.16
- `boop:BOOP_SELECT_MAX_LINES=1500`, labelled 1, answered 0.46
- `boop:BOOP_STE_LINT_ENABLED=1`, labelled 1, answered 0.14
- `boop:BOOP_VALIDATE_ENABLED=1`, labelled 1, answered 0.11
- `boop:BOOP_ADVERSARY_ENABLED=1`, labelled 1, answered 0.39

## Every case

| Case                                       | Label | Model | Baseline |
| ------------------------------------------ | ----- | ----- | -------- |
| boop:BOOP_STE_MAX_DRIFT=0                  | 1     | 0.95  | 0.95     |
| boop:BOOP_STE_MAX_ITERATIONS=3             | 1     | 0.98  | 0.95     |
| boop:BOOP_META_REVIEW_PASSES=2             | 1     | 0.98  | 0.95     |
| boop:BOOP_AUTOFIX_MAX_ITERATIONS=4         | 1     | 0.98  | 0.95     |
| boop:BOOP_AUTOFIX_MAX_FILES=10             | 1     | 0.99  | 0.95     |
| boop:BOOP_AUTOFIX_MAX_LINES=200            | 1     | 0.98  | 0.95     |
| boop:BOOP_AUTOFIX_DEADLINE_MS=1200000      | 1     | 0.98  | 0.95     |
| boop:BOOP_RUNNER_CALL_TIMEOUT_MS=1500000   | 1     | 0.92  | 0.95     |
| boop:BOOP_STEP_CAP=25                      | 1     | 0.99  | 0.95     |
| boop:BOOP_CHUNK_TIME_BUDGET_MS=1200000     | 1     | 0.95  | 0.95     |
| boop:BOOP_EXPERT_TIMEOUT_MS=15 min         | 1     | 0.16  | 0.95     |
| boop:BOOP_WALKTHROUGH_TIMEOUT_MS=10 min    | 1     | 0.85  | 0.95     |
| boop:BOOP_BENCH_WALL_CLOCK_MS=25 minutes   | 1     | 0.81  | 0.50     |
| boop:BOOP_MAX_OUTPUT_TOKENS=100k           | 1     | 0.90  | 0.50     |
| boop:BOOP_CACHE_CAP_MB=256                 | 1     | 0.98  | 0.95     |
| boop:BOOP_SELECT_MAX_LINES=1500            | 1     | 0.46  | 0.05     |
| boop:BOOP_CHUNK_MAX_FILES=20               | 1     | 0.93  | 0.95     |
| boop:BOOP_CHUNK_MAX_LINES=800              | 1     | 0.91  | 0.95     |
| boop:BOOP_CHUNK_MAX_CHUNKS=6               | 1     | 0.91  | 0.95     |
| boop:BOOP_DECISION_MODEL=typesafe/jev-1.13 | 1     | 0.78  | 0.95     |
| boop:BOOP_LLM_PROVIDER=openrouter          | 1     | 0.92  | 0.95     |
| boop:BOOP_STE_LINT_ENABLED=1               | 1     | 0.14  | 0.50     |
| boop:BOOP_VALIDATE_ENABLED=1               | 1     | 0.11  | 0.50     |
| boop:BOOP_CHECKPOINT_ENABLED=1             | 1     | 0.66  | 0.50     |
| boop:BOOP_ADVERSARY_ENABLED=1              | 1     | 0.39  | 0.50     |
| boop:BOOP_DECISIONS_ENABLED=1              | 1     | 0.63  | 0.05     |
| boop:BOOP_STE_MAX_ITERATIONS=5             | 0     | 0.02  | 0.05     |

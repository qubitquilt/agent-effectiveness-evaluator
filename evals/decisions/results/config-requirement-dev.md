# The decision tier against the deterministic baseline

35 labelled cases.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 0.8            | 0.3      |
| Balanced accuracy | 0.8333         | 0.25     |
| Brier score       | 0.1542         | 0.4567   |
| Calibration error | 0.132          | 0.345    |
| Cost              | $0.000381      | $0       |
| Cost per case     | $0.000038      | $0       |

Positive rate of the labelled set: 0.6.

**The decision model answers**.

the decision model has a Brier score of 0.1542 against the baseline's 0.4567, and its accuracy is not worse

The decision model was wrong on 2 of 10 cases, the baseline on 7.

### The cases the decision model got wrong

- `higharc:AWS_ACCESS_KEY_ID`, labelled 1, answered 0.19
- `higharc:AWS_SECRET_ACCESS_KEY`, labelled 1, answered 0.20

## Every case

| Case                          | Label | Model | Baseline |
| ----------------------------- | ----- | ----- | -------- |
| boop:GITHUB_APP_ID            | 1     | 0.88  | 0.05     |
| boop:GITHUB_APP_PRIVATE_KEY   | 1     | 0.84  | 0.05     |
| boop:WEBHOOK_SECRET           | 1     | 0.92  | 0.50     |
| boop:BOOP_JOB_TOKEN_SECRET    | 1     | 0.93  | 0.50     |
| higharc:AWS_ACCESS_KEY_ID     | 1     | 0.19  | 0.50     |
| higharc:AWS_SECRET_ACCESS_KEY | 1     | 0.20  | 0.40     |
| higharc:S3_PREFIX             | 0     | 0.22  | 0.95     |
| fixture:SERVICE_TOKEN         | 0     | 0.22  | 0.50     |
| fixture:SERVICE_URL           | 0     | 0.20  | 0.50     |
| fixture:SERVICE_PORT          | 0     | 0.24  | 0.50     |

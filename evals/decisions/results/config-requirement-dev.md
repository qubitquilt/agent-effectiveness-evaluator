# The decision tier against the deterministic baseline

7 labelled cases, from the dev split.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 1              | 0.5714   |
| Balanced accuracy | 1              | 0.4      |
| Brier score       | 0.0284         | 0.3882   |
| Calibration error | 0.1457         | 0.3786   |
| Cost              | $0.000316      | $0       |
| Cost per case     | $0.000045      | $0       |

Positive rate of the labelled set: 0.7143.

**The decision model answers**.

the decision model has a Brier score of 0.0284 against the baseline's 0.3882, and its accuracy is not worse

The decision model was wrong on 0 of 7 cases, the baseline on 3.

## Every case

| Case                          | Label | Model | Baseline |
| ----------------------------- | ----- | ----- | -------- |
| boop:GITHUB_APP_ID            | 1     | 0.92  | 0.05     |
| boop:GITHUB_APP_PRIVATE_KEY   | 1     | 0.94  | 0.95     |
| boop:WEBHOOK_SECRET           | 1     | 0.87  | 0.95     |
| boop:BOOP_JOB_TOKEN_SECRET    | 1     | 0.95  | 0.95     |
| higharc:AWS_ACCESS_KEY_ID     | 0     | 0.26  | 0.95     |
| higharc:AWS_SECRET_ACCESS_KEY | 0     | 0.27  | 0.95     |
| higharc:S3_PREFIX             | 1     | 0.83  | 0.95     |

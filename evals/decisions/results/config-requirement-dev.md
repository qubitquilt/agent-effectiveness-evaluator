# The decision tier against the deterministic baseline

4 labelled cases, from the dev split.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 1              | 1        |
| Balanced accuracy | 0.5            | 0.5      |
| Brier score       | 0.0209         | 0.0025   |
| Calibration error | 0.12           | 0.05     |
| Cost              | $0.000115      | $0       |
| Cost per case     | $0.000029      | $0       |

Positive rate of the labelled set: 1.

**The baseline answers**.

the decision model's Brier score of 0.0209 is not better than the baseline's 0.0025 by the margin of 0.02

The decision model was wrong on 0 of 4 cases, the baseline on 0.

## Every case

| Case                        | Label | Model | Baseline |
| --------------------------- | ----- | ----- | -------- |
| boop:GITHUB_APP_ID          | 1     | 0.79  | 0.95     |
| boop:GITHUB_APP_PRIVATE_KEY | 1     | 0.97  | 0.95     |
| boop:WEBHOOK_SECRET         | 1     | 0.81  | 0.95     |
| boop:BOOP_JOB_TOKEN_SECRET  | 1     | 0.95  | 0.95     |

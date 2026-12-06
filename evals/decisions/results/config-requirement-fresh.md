# The decision tier against the deterministic baseline

23 labelled cases, from the fresh split.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 1              | 0.6957   |
| Balanced accuracy | 1              | 0.6856   |
| Brier score       | 0.0331         | 0.126    |
| Calibration error | 0.1643         | 0.0978   |
| Cost              | $0.000613      | $0       |
| Cost per case     | $0.000027      | $0       |

Positive rate of the labelled set: 0.5217.

**The decision model answers**.

the decision model has a Brier score of 0.0331 against the baseline's 0.126, and its accuracy is not worse

The decision model was wrong on 0 of 23 cases, the baseline on 7.

1 labelled case(s) say required but the evidence shows a warning and no refusal. Those labels are suspect: gitnom:GITHUB_APP_TOKEN.

3 case(s) had their label changed after the model had already answered them: picnic:AWS_ACCESS_KEY_ID, picnic:AWS_SECRET_ACCESS_KEY, picnic:S3_BUCKET_NAME.

## Every case

| Case                          | Label | Model | Baseline |
| ----------------------------- | ----- | ----- | -------- |
| kan:KAN_API_KEY               | 1     | 0.97  | 0.95     |
| kan:KAN_API_BASE_URL          | 0     | 0.16  | 0.05     |
| kan:DEBUG                     | 0     | 0.14  | 0.10     |
| picnic:DATABASE_URL           | 1     | 0.96  | 0.95     |
| picnic:AUTH_APPLE_TEAM_ID     | 1     | 0.84  | 0.95     |
| picnic:AUTH_APPLE_ID          | 1     | 0.83  | 0.95     |
| picnic:AUTH_APPLE_KEY_ID      | 1     | 0.84  | 0.95     |
| picnic:AUTH_APPLE_PRIVATE_KEY | 1     | 0.81  | 0.95     |
| picnic:AWS_ACCESS_KEY_ID      | 1     | 0.85  | 0.50     |
| picnic:AWS_SECRET_ACCESS_KEY  | 1     | 0.84  | 0.50     |
| picnic:AWS_REGION             | 0     | 0.17  | 0.05     |
| picnic:S3_ENDPOINT            | 0     | 0.21  | 0.50     |
| picnic:S3_BUCKET_NAME         | 1     | 0.69  | 0.50     |
| ai:OPENROUTER_API_KEY         | 1     | 0.92  | 0.50     |
| crab:DATABASE_URL             | 1     | 0.96  | 0.95     |
| crab:TEST_DATABASE_URL        | 0     | 0.22  | 0.50     |
| stats:CONSUMER_VIEW_USERNAME  | 0     | 0.32  | 0.50     |
| stats:CONSUMER_VIEW_PASSWORD  | 0     | 0.22  | 0.50     |
| emdash:EMDASH_URL             | 0     | 0.25  | 0.50     |
| emdash:EMDASH_TOKEN           | 0     | 0.25  | 0.50     |
| gitnom:GITHUB_APP_TOKEN       | 1     | 0.95  | 0.40     |
| gitnom:GITHUB_WEBHOOK_SECRET  | 0     | 0.17  | 0.05     |
| gitnom:PORT                   | 0     | 0.13  | 0.05     |

# The decision tier against the deterministic baseline

35 labelled cases.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 1              | 0.24     |
| Balanced accuracy | 1              | 0.5682   |
| Brier score       | 0.0214         | 0.2269   |
| Calibration error | 0.1416         | 0.342    |
| Cost              | $0.004924      | $0       |
| Cost per case     | $0.000197      | $0       |

Positive rate of the labelled set: 0.12.

**The decision model answers**.

the decision model has a Brier score of 0.0214 against the baseline's 0.2269, and its accuracy is not worse

The decision model was wrong on 0 of 25 cases, the baseline on 19.

## Every case

| Case                               | Label | Model | Baseline |
| ---------------------------------- | ----- | ----- | -------- |
| boop:BOOP_SESSION_JWT_SECRET       | 1     | 0.93  | 0.50     |
| boop:LOG_LEVEL                     | 0     | 0.16  | 0.50     |
| boop:BOOP_RUNNER_ISOLATION         | 0     | 0.14  | 0.50     |
| boop:BOOP_RUNNER_RUNTIME_CLASS     | 0     | 0.14  | 0.50     |
| boop:BOOP_RUNNER_NODE_SELECTOR     | 0     | 0.17  | 0.50     |
| boop:PORT                          | 0     | 0.11  | 0.50     |
| boop:JOB_IMAGE                     | 0     | 0.14  | 0.05     |
| boop:TARGET_NAMESPACE              | 0     | 0.14  | 0.50     |
| boop:RUSTFS_ENDPOINT               | 0     | 0.15  | 0.50     |
| boop:BOT_LOGIN                     | 0     | 0.21  | 0.50     |
| boop:TENANT_PVC_STORAGE_CLASS      | 0     | 0.15  | 0.50     |
| boop:BOOP_ADMIN_SESSION_JWT_SECRET | 0     | 0.17  | 0.50     |
| boop:BOOP_API_URL                  | 0     | 0.18  | 0.50     |
| higharc:GIT_BRANCH                 | 0     | 0.17  | 0.50     |
| higharc:GIT_COMMIT_HASH            | 0     | 0.15  | 0.40     |
| higharc:GIT_TAG                    | 0     | 0.20  | 0.50     |
| higharc:CLIENT_API_ONLY            | 0     | 0.12  | 0.50     |
| higharc:USER_API_ONLY              | 0     | 0.12  | 0.50     |
| higharc:ENABLE_OTEL                | 0     | 0.10  | 0.10     |
| higharc:DATADOG_ENABLED            | 0     | 0.11  | 0.50     |
| higharc:S3_ENV                     | 0     | 0.20  | 0.50     |
| kaneo:OPENCHAMBER_SERVICE_PORT     | 1     | 0.92  | 0.50     |
| kaneo:OPENCHAMBER_SERVICE_TOKEN    | 0     | 0.14  | 0.50     |
| booppr:OPENCHAMBER_SERVICE_PORT    | 1     | 0.92  | 0.50     |
| booppr:OPENCHAMBER_SERVICE_TOKEN   | 0     | 0.14  | 0.50     |

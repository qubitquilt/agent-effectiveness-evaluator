# The decision tier against the deterministic baseline

40 labelled cases, from the holdout split.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 0.95           | 0.675    |
| Balanced accuracy | 0.9375         | 0.6875   |
| Brier score       | 0.0613         | 0.1939   |
| Calibration error | 0.171          | 0.1663   |
| Cost              | $0.003006      | $0       |
| Cost per case     | $0.000075      | $0       |

Positive rate of the labelled set: 0.4.

**The decision model answers**.

the decision model has a Brier score of 0.0613 against the baseline's 0.1939, and its accuracy is not worse

The decision model was wrong on 2 of 40 cases, the baseline on 13.

2 case(s) had their label changed after the model had already answered them: boop:BOOP_RUNNER_NODE_SELECTOR, higharc:GIT_COMMIT_HASH.

### The cases the decision model got wrong

- `higharc:GIT_COMMIT_HASH`, labelled 1, answered 0.29
- `SupaControl:SUPACTL_CONFIG_PASSPHRASE`, labelled 1, answered 0.47

## Every case

| Case                                  | Label | Model | Baseline |
| ------------------------------------- | ----- | ----- | -------- |
| boop:BOOP_SESSION_JWT_SECRET          | 1     | 0.96  | 0.95     |
| boop:LOG_LEVEL                        | 0     | 0.17  | 0.50     |
| boop:BOOP_RUNNER_ISOLATION            | 0     | 0.17  | 0.10     |
| boop:BOOP_RUNNER_RUNTIME_CLASS        | 0     | 0.22  | 0.50     |
| boop:BOOP_RUNNER_NODE_SELECTOR        | 1     | 0.53  | 0.50     |
| boop:PORT                             | 0     | 0.10  | 0.50     |
| boop:JOB_IMAGE                        | 0     | 0.20  | 0.05     |
| boop:TARGET_NAMESPACE                 | 0     | 0.16  | 0.05     |
| boop:RUSTFS_ENDPOINT                  | 0     | 0.32  | 0.05     |
| boop:BOT_LOGIN                        | 0     | 0.22  | 0.50     |
| boop:TENANT_PVC_STORAGE_CLASS         | 0     | 0.17  | 0.50     |
| boop:BOOP_ADMIN_SESSION_JWT_SECRET    | 0     | 0.22  | 0.95     |
| boop:BOOP_API_URL                     | 0     | 0.22  | 0.50     |
| higharc:GIT_BRANCH                    | 0     | 0.17  | 0.40     |
| higharc:GIT_COMMIT_HASH               | 1     | 0.29  | 0.95     |
| higharc:GIT_TAG                       | 0     | 0.17  | 0.50     |
| higharc:CLIENT_API_ONLY               | 0     | 0.15  | 0.10     |
| higharc:USER_API_ONLY                 | 0     | 0.15  | 0.10     |
| higharc:ENABLE_OTEL                   | 0     | 0.15  | 0.10     |
| higharc:DATADOG_ENABLED               | 0     | 0.16  | 0.50     |
| higharc:S3_ENV                        | 0     | 0.33  | 0.05     |
| kaneo:OPENCHAMBER_SERVICE_PORT        | 1     | 0.95  | 0.05     |
| kaneo:OPENCHAMBER_SERVICE_TOKEN       | 1     | 0.62  | 0.05     |
| booppr:OPENCHAMBER_SERVICE_PORT       | 1     | 0.95  | 0.05     |
| booppr:OPENCHAMBER_SERVICE_TOKEN      | 1     | 0.62  | 0.05     |
| nvr:GCS_PROJECT_ID                    | 1     | 0.92  | 0.95     |
| nvr:GCS_BUCKET_NAME                   | 1     | 0.93  | 0.95     |
| nvr:GCS_KEYFILE_PATH                  | 1     | 0.92  | 0.95     |
| nvr:SCRYPTED_USER                     | 1     | 0.67  | 0.50     |
| nvr:SCRYPTED_PASSWORD                 | 1     | 0.74  | 0.50     |
| nvr:SCRYPTED_HOST                     | 0     | 0.13  | 0.05     |
| GitLucky:JWT_SECRET                   | 1     | 0.93  | 0.50     |
| GitLucky:OPEN_HANDS_URL               | 0     | 0.14  | 0.05     |
| dayone:GITEA_TOKEN                    | 1     | 0.73  | 0.95     |
| dayone:GITHUB_TOKEN                   | 1     | 0.78  | 0.95     |
| dayone:GITEA_API_URL                  | 0     | 0.14  | 0.05     |
| dayone:BRAIN_SERVICE_URL              | 0     | 0.16  | 0.05     |
| dayone:HTTP_PORT                      | 0     | 0.12  | 0.05     |
| scavenger:STORAGE_PROVIDER            | 0     | 0.13  | 0.05     |
| SupaControl:SUPACTL_CONFIG_PASSPHRASE | 1     | 0.47  | 0.95     |

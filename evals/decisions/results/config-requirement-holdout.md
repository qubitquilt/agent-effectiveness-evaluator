# The decision tier against the deterministic baseline

44 labelled cases, from the holdout split.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 0.9545         | 0.6364   |
| Balanced accuracy | 0.9565         | 0.6439   |
| Brier score       | 0.0954         | 0.2522   |
| Calibration error | 0.2045         | 0.1932   |
| Cost              | $0.001234      | $0       |
| Cost per case     | $0.000028      | $0       |

Positive rate of the labelled set: 0.4773.

**The decision model answers**.

the decision model has a Brier score of 0.0954 against the baseline's 0.2522, and its accuracy is not worse

The decision model was wrong on 2 of 44 cases, the baseline on 16.

1 case(s) had their label changed after the model had already answered them: boop:BOOP_RUNNER_NODE_SELECTOR.

### The cases the decision model got wrong

- `boop:JOB_IMAGE`, labelled 0, answered 0.90
- `openchamber:OPENAI_API_KEY`, labelled 0, answered 0.83

## Every case

| Case                                           | Label | Model | Baseline |
| ---------------------------------------------- | ----- | ----- | -------- |
| boop:BOOP_SESSION_JWT_SECRET                   | 1     | 0.96  | 0.95     |
| boop:LOG_LEVEL                                 | 0     | 0.20  | 0.50     |
| boop:BOOP_RUNNER_ISOLATION                     | 0     | 0.40  | 0.10     |
| boop:BOOP_RUNNER_RUNTIME_CLASS                 | 0     | 0.17  | 0.50     |
| boop:BOOP_RUNNER_NODE_SELECTOR                 | 1     | 0.69  | 0.50     |
| boop:PORT                                      | 0     | 0.15  | 0.50     |
| boop:JOB_IMAGE                                 | 0     | 0.90  | 0.05     |
| boop:TARGET_NAMESPACE                          | 0     | 0.15  | 0.05     |
| boop:RUSTFS_ENDPOINT                           | 0     | 0.33  | 0.05     |
| boop:BOT_LOGIN                                 | 0     | 0.28  | 0.50     |
| boop:TENANT_PVC_STORAGE_CLASS                  | 0     | 0.19  | 0.50     |
| boop:BOOP_ADMIN_SESSION_JWT_SECRET             | 0     | 0.24  | 0.95     |
| boop:BOOP_API_URL                              | 0     | 0.25  | 0.50     |
| kaneo:OPENCHAMBER_SERVICE_PORT                 | 1     | 0.51  | 0.05     |
| kaneo:OPENCHAMBER_SERVICE_TOKEN                | 1     | 0.57  | 0.05     |
| booppr:OPENCHAMBER_SERVICE_PORT                | 1     | 0.51  | 0.05     |
| booppr:OPENCHAMBER_SERVICE_TOKEN               | 1     | 0.57  | 0.05     |
| nvr:GCS_PROJECT_ID                             | 1     | 0.90  | 0.95     |
| nvr:GCS_BUCKET_NAME                            | 1     | 0.91  | 0.95     |
| nvr:GCS_KEYFILE_PATH                           | 1     | 0.91  | 0.95     |
| nvr:SCRYPTED_USER                              | 1     | 0.74  | 0.50     |
| nvr:SCRYPTED_PASSWORD                          | 1     | 0.68  | 0.50     |
| nvr:SCRYPTED_HOST                              | 0     | 0.16  | 0.05     |
| GitLucky:JWT_SECRET                            | 1     | 0.91  | 0.50     |
| GitLucky:OPEN_HANDS_URL                        | 0     | 0.17  | 0.05     |
| dayone:GITEA_TOKEN                             | 1     | 0.85  | 0.95     |
| dayone:GITHUB_TOKEN                            | 1     | 0.77  | 0.95     |
| dayone:GITEA_API_URL                           | 0     | 0.15  | 0.05     |
| dayone:BRAIN_SERVICE_URL                       | 0     | 0.17  | 0.05     |
| dayone:HTTP_PORT                               | 0     | 0.14  | 0.05     |
| scavenger:STORAGE_PROVIDER                     | 0     | 0.14  | 0.05     |
| SupaControl:SUPACTL_CONFIG_PASSPHRASE          | 1     | 0.51  | 0.95     |
| openchamber:OPENCHAMBER_AGENT_TOOL_TOKEN       | 1     | 0.55  | 0.50     |
| openchamber:OPENCHAMBER_GIT_SSH_KEY            | 1     | 0.86  | 0.95     |
| openchamber:OPENCHAMBER_GIT_CREDENTIAL_NONCE   | 1     | 0.81  | 0.95     |
| openchamber:LATEST_YML_DIR                     | 1     | 0.93  | 0.95     |
| openchamber:GH_REPO                            | 1     | 0.95  | 0.95     |
| openchamber:APPIMAGE                           | 1     | 0.76  | 0.95     |
| openchamber:OPENAI_API_KEY                     | 0     | 0.83  | 0.95     |
| openchamber:OPENCHAMBER_PORT                   | 0     | 0.15  | 0.05     |
| openchamber:OPENCHAMBER_DATA_DIR               | 0     | 0.20  | 0.95     |
| openchamber:OPENCHAMBER_HOST                   | 0     | 0.19  | 0.95     |
| openchamber:OPENCHAMBER_FS_UPLOAD_MAX_BYTES    | 0     | 0.15  | 0.90     |
| openchamber:OPENCHAMBER_GUEST_UPLOAD_MAX_BYTES | 0     | 0.16  | 0.50     |

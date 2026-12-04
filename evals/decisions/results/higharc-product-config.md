# higharc-product: configuration the application cannot start without

291 variables decided with typesafe/jev-1.14, $0.0208.

## Required (10)

| Variable                         | Probability | Files                                                                                                                                                                                                                                                                                                                                                                                       | The baseline said                                                                                 |
| -------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `NITESHIFT_AUTH_STATE_FILE`      | 0.96        | .niteshift/files/create-preview-session.mjs                                                                                                                                                                                                                                                                                                                                                 | 0.50, read without a visible guard or fallback                                                    |
| `K6_USER_PASSWORD`               | 0.93        | apps/enterprise/k6/globalSetup.js, tooling/cli/test/load.ts                                                                                                                                                                                                                                                                                                                                 | 0.50, read without a visible guard or fallback                                                    |
| `NOTION_API_TOKEN`               | 0.92        | tooling/tools/notion/importProductionHomes.ts                                                                                                                                                                                                                                                                                                                                               | 0.50, read without a visible guard or fallback                                                    |
| `K6_USER_EMAIL`                  | 0.89        | apps/enterprise/k6/globalSetup.js, tooling/cli/test/load.ts                                                                                                                                                                                                                                                                                                                                 | 0.50, read without a visible guard or fallback                                                    |
| `PLANHAT_API_KEY`                | 0.89        | tooling/cli/linear/planhat-sync.ts                                                                                                                                                                                                                                                                                                                                                          | 0.50, read without a visible guard or fallback                                                    |
| `JEST_WORKSPACE`                 | 0.86        | jest.ci-workspace.config.js, .circleci/scripts/run-tests-for-individual-packages.sh, yarn.config.cjs, tooling/jest-config/jestLanes.test.ts                                                                                                                                                                                                                                                 | 0.50, read without a visible guard or fallback                                                    |
| `AGENT_WORKER_URL`               | 0.82        | apps/enterprise/packages/agent-eval/buildStudio.eval.ts, apps/enterprise/packages/agent-eval/registry.ts, apps/enterprise/packages/agent-eval/suites/buildStudio/suite.ts                                                                                                                                                                                                                   | 0.50, read without a visible guard or fallback                                                    |
| `GOOGLE_APPLICATION_CREDENTIALS` | 0.77        | tooling/tools/updateHotfixMetrics.ts                                                                                                                                                                                                                                                                                                                                                        | 0.50, read without a visible guard or fallback                                                    |
| `SEED_PLATFORM_CLIENT_NAME`      | 0.74        | tooling/tools/seedPlatformClient.ts, tooling/cli/db/seed-platform-client.ts, tooling/cli/oncall/bootstrap-staff-clients.ts                                                                                                                                                                                                                                                                  | 0.50, read without a visible guard or fallback                                                    |
| `ANTHROPIC_API_KEY`              | 0.50        | .github/enforcer/analyzer/judge-calibration.selftest.ts, .circleci/scripts/run-enforcer-review.sh, .github/enforcer/analyzer/review-rescore.selftest.ts, .github/enforcer/analyzer/review-rescore.ts, .github/enforcer/analyzer/review-score-run.ts, platform/packages/agent-server/modelLoader.ts, tooling/tools/release/marketingDraft.ts, tooling/tools/release/releaseNotesSummaries.ts | 0.95, the process refuses to continue without it (.github/enforcer/analyzer/review-rescore.ts:78) |

## Optional

| Variable                                           | Probability | The baseline said                                                                                |
| -------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------ |
| `DATADOG_API_KEY`                                  | 0.48        | 0.50, read without a visible guard or fallback                                                   |
| `DWG_CONVERTER_OUTPUT_ORIGIN`                      | 0.41        | 0.50, read without a visible guard or fallback                                                   |
| `V8_COVERAGE_RAW_DIR`                              | 0.41        | 0.50, read without a visible guard or fallback                                                   |
| `DATABASE_URL`                                     | 0.36        | 0.50, read without a visible guard or fallback                                                   |
| `FRONTEND_PORT`                                    | 0.36        | 0.50, read without a visible guard or fallback                                                   |
| `GITHUB_RUN_ID`                                    | 0.34        | 0.05, set by the continuous integration system                                                   |
| `CIRCLECI_API_TOKEN`                               | 0.33        | 0.05, set by the continuous integration system                                                   |
| `SOURCE_USER_POOL_CLIENT_ID`                       | 0.31        | 0.50, read without a visible guard or fallback                                                   |
| `HIGHARC_ENV`                                      | 0.30        | 0.50, read without a visible guard or fallback                                                   |
| `GITHUB_RUN_ATTEMPT`                               | 0.30        | 0.05, set by the continuous integration system                                                   |
| `GITHUB_OUTPUT`                                    | 0.29        | 0.05, set by the continuous integration system                                                   |
| `SERVICES`                                         | 0.28        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_PLATFORM_CLIENT_ENV`                         | 0.28        | 0.50, read without a visible guard or fallback                                                   |
| `DB_HOST`                                          | 0.26        | 0.50, read without a visible guard or fallback                                                   |
| `CLOUDFLARE_API_TOKEN`                             | 0.26        | 0.95, the process refuses to continue without it (tooling/cli/worker/publish-bundle.ts:125)      |
| `INPUT_SLOTS_SOURCE_REF`                           | 0.25        | 0.50, read without a visible guard or fallback                                                   |
| `INTERCOM_API_TOKEN`                               | 0.24        | 0.50, read without a visible guard or fallback                                                   |
| `CLOUDFLARE_ACCOUNT_ID`                            | 0.24        | 0.95, the process refuses to continue without it (tooling/cli/worker/setup-env.ts:183)           |
| `S3_PREFIX`                                        | 0.23        | 0.95, the process refuses to continue without it (tooling/tools/seedGuidedFlowJob.ts:326)        |
| `QA_LABS_TOKEN`                                    | 0.22        | 0.50, read without a visible guard or fallback                                                   |
| `DB_READ_HOST`                                     | 0.22        | 0.50, read without a visible guard or fallback                                                   |
| `ENCRYPTION_KEY`                                   | 0.22        | 0.50, read without a visible guard or fallback                                                   |
| `HOME_DESIGN_COLLAB_URL`                           | 0.21        | 0.50, read without a visible guard or fallback                                                   |
| `SHOWROOM_BENCHMARK_USER_EMAIL`                    | 0.21        | 0.50, read without a visible guard or fallback                                                   |
| `DB_ENV`                                           | 0.20        | 0.95, the process refuses to continue without it (tooling/tools/buildImageService.ts:19)         |
| `BLENDER_SYSTEM_DATAFILES`                         | 0.20        | 0.50, read without a visible guard or fallback                                                   |
| `AGENT_WORKER_BEDROCK_ROLE_ARN`                    | 0.20        | 0.50, read without a visible guard or fallback                                                   |
| `EMAILS`                                           | 0.20        | 0.50, read without a visible guard or fallback                                                   |
| `ENVIRONMENT_TO_ADD`                               | 0.20        | 0.50, read without a visible guard or fallback                                                   |
| `GITHUB_REPOSITORY`                                | 0.19        | 0.05, set by the continuous integration system                                                   |
| `AGENT_BEDROCK_REGION`                             | 0.19        | 0.50, read without a visible guard or fallback                                                   |
| `AWS_DEFAULT_REGION`                               | 0.19        | 0.50, read without a visible guard or fallback                                                   |
| `GIT_TAG`                                          | 0.19        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_GIT_COMMIT_HASH`                           | 0.19        | 0.50, read without a visible guard or fallback                                                   |
| `HOME_DESIGN_DATABASE_URL`                         | 0.19        | 0.95, the process refuses to continue without it (apps/home-design/packages/store/migrate.ts:27) |
| `HOME_DESIGN_SERVICE_TOKEN`                        | 0.19        | 0.50, read without a visible guard or fallback                                                   |
| `AWS_CONTAINER_CREDENTIALS_RELATIVE_URI`           | 0.19        | 0.05, every read falls back to a default                                                         |
| `AWS_ROLE_ARN`                                     | 0.19        | 0.50, read without a visible guard or fallback                                                   |
| `COMMITS`                                          | 0.19        | 0.50, read without a visible guard or fallback                                                   |
| `PR_NUMBER`                                        | 0.18        | 0.05, set by the continuous integration system                                                   |
| `PLAN_DEVELOP_OUTCOME`                             | 0.18        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_DATADOG_APPLICATION_ID`                    | 0.18        | 0.50, read without a visible guard or fallback                                                   |
| `BLENDER_SYSTEM_SCRIPTS`                           | 0.18        | 0.50, read without a visible guard or fallback                                                   |
| `LAMBDA_ENV`                                       | 0.18        | 0.05, every read falls back to a default                                                         |
| `S3_ENV`                                           | 0.18        | 0.50, read without a visible guard or fallback                                                   |
| `AWS_SECRET_ACCESS_KEY`                            | 0.18        | 0.40, read behind a guard with no visible refusal                                                |
| `HOME_DESIGN_COGNITO_CLIENT_ID`                    | 0.18        | 0.50, read without a visible guard or fallback                                                   |
| `HIGHARC_PROP_LIBRARY_SOURCE`                      | 0.18        | 0.50, read without a visible guard or fallback                                                   |
| `EMAIL`                                            | 0.18        | 0.50, read without a visible guard or fallback                                                   |
| `TEST_USER_EMAIL`                                  | 0.18        | 0.50, read without a visible guard or fallback                                                   |
| `GITHUB_ADMIN_TOKEN`                               | 0.18        | 0.05, set by the continuous integration system                                                   |
| `NOTION_INTEGRATION_TOKEN`                         | 0.18        | 0.50, read without a visible guard or fallback                                                   |
| `AWS_WEB_IDENTITY_TOKEN_FILE`                      | 0.18        | 0.50, read without a visible guard or fallback                                                   |
| `GH_TOKEN`                                         | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `LINEAR_API_KEY`                                   | 0.17        | 0.95, the process refuses to continue without it (tooling/tools/updateLinearTickets.ts:712)      |
| `DD_VERSION`                                       | 0.17        | 0.05, every read falls back to a default                                                         |
| `DD_SITE`                                          | 0.17        | 0.05, every read falls back to a default                                                         |
| `BLENDER_SYSTEM_PYTHON`                            | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `DB_PASSWORD`                                      | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `DEFAULT_REDIS_URL`                                | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `HEADLESS_RENDERER_BACKEND`                        | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `AWS_ACCESS_KEY_ID`                                | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_GIT_BRANCH`                                | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_GIT_TAG`                                   | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `PRODUCT_COGNITO_DOMAIN`                           | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `MATERIAL_CACHE_BAKE_EMAIL`                        | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `MATERIAL_CACHE_BAKE_PASSWORD`                     | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `LAST_NAME`                                        | 0.17        | 0.95, the process refuses to continue without it (tooling/tools/seed.ts:116)                     |
| `SEED_DIR`                                         | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `BROWSERSTACK_USERNAME`                            | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `BROWSERSTACK_ACCESS_KEY`                          | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `AWS_CONTAINER_CREDENTIALS_FULL_URI`               | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `HIGHARC_APP_URL`                                  | 0.17        | 0.50, read without a visible guard or fallback                                                   |
| `CIRCLE_SHA1`                                      | 0.16        | 0.05, set by the continuous integration system                                                   |
| `GITHUB_TOKEN`                                     | 0.16        | 0.05, set by the continuous integration system                                                   |
| `JOB_STATUS`                                       | 0.16        | 0.10, every read compares against a literal                                                      |
| `PLAN_GLOBAL_OUTCOME`                              | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `CIRCLE_BUILD_URL`                                 | 0.16        | 0.05, set by the continuous integration system                                                   |
| `SOURCE_USER_POOL_ID`                              | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `DATADOG_ENABLED`                                  | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `DD_SERVICE`                                       | 0.16        | 0.05, every read falls back to a default                                                         |
| `GIT_COMMIT_HASH`                                  | 0.16        | 0.40, read behind a guard with no visible refusal                                                |
| `DB_NAME`                                          | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `DB_USER`                                          | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `DB_PORT`                                          | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_DATADOG_CLIENT_TOKEN`                      | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `LD_LIBRARY_PATH`                                  | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `DB_DATABASE`                                      | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `DATABASE_URL_REPLICA`                             | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `ANALYTICS_WAREHOUSE_WORKGROUP`                    | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `AZURE_SERVICE_BUS_SEND_CONNECTION_STRING`         | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `AZURE_SERVICE_BUS_LISTEN_CONNECTION_STRING`       | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `GIT_BRANCH`                                       | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `DD_TRACE_AGENT_URL`                               | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_BUILD_ID`                                  | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `BUILD_ID`                                         | 0.16        | 0.05, set by the continuous integration system                                                   |
| `PUBLIC_GPU_UNAVAILABLE`                           | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `PLATFORM_CLIENT_HOME_DESIGN_ID`                   | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `PLATFORM_CLIENT_HOME_DESIGN_SECRET`               | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `DISPLAY`                                          | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `CIRCLE_BRANCH`                                    | 0.16        | 0.05, set by the continuous integration system                                                   |
| `GITHUB_ACTOR`                                     | 0.16        | 0.05, set by the continuous integration system                                                   |
| `PR_DISABLE_FLAGS`                                 | 0.16        | 0.05, set by the continuous integration system                                                   |
| `FIRST_NAME`                                       | 0.16        | 0.95, the process refuses to continue without it (tooling/tools/seed.ts:116)                     |
| `GOOGLE_OIDC_CLIENT_ID`                            | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `CIRCLE_JOB`                                       | 0.16        | 0.05, set by the continuous integration system                                                   |
| `RELEASE_SHA`                                      | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `DOCKER_PORT`                                      | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `ENFORCER_OUTPUT_DIRECTORY`                        | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `CIRCLE_WORKFLOW_ID`                               | 0.16        | 0.05, set by the continuous integration system                                                   |
| `SEED_PLATFORM_CLIENT_RESULT_FILE`                 | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_PLATFORM_CLIENT_SCOPES`                      | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `RELEASE_VIEW_URL_FILE`                            | 0.16        | 0.50, read without a visible guard or fallback                                                   |
| `SCORE_CONFIG`                                     | 0.15        | 0.05, every read falls back to a default                                                         |
| `GITHUB_EVENT_NAME`                                | 0.15        | 0.05, set by the continuous integration system                                                   |
| `PLAN_PR_OUTCOME`                                  | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `AWS_LAMBDA_FUNCTION_NAME`                         | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `DD_ENV`                                           | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_DATADOG_SITE`                              | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `GITHUB_API_TOKEN_READONLY`                        | 0.15        | 0.05, set by the continuous integration system                                                   |
| `DB_USERNAME`                                      | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `COGNITO_ENV`                                      | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `DD_AGENT_HOST`                                    | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `CHOKIDAR_INTERVAL`                                | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `E2E_VISUAL_GPU_ENABLED`                           | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `HOME_DESIGN_SERVER_HOST`                          | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `HOME_DESIGN_ALLOWED_ORIGINS`                      | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `HOME_DESIGN_COGNITO_DOMAIN`                       | 0.15        | 0.05, every read falls back to a default                                                         |
| `HOME_DESIGN_COGNITO_IDENTITY_PROVIDER`            | 0.15        | 0.05, every read falls back to a default                                                         |
| `HOME_DESIGN_AGENT_URL`                            | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `EVAL_BRAINTRUST_PROJECT`                          | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `EVAL_PROVIDER`                                    | 0.15        | 0.10, every read compares against a literal                                                      |
| `AGENT_BEDROCK_MODEL`                              | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `GOOGLE_OIDC_CLIENT_SECRET`                        | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `TURBO_REMOTE_CACHE_TOKEN`                         | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `PROMOTE_FAILURE_SUMMARY_FILE`                     | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `PG_VERSION`                                       | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_PLATFORM_CLIENT_REGION`                      | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `RELEASE_VERSION_TO_ADD`                           | 0.15        | 0.50, read without a visible guard or fallback                                                   |
| `COMPARE_DIFF_CAP`                                 | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `SLACK_BOT_TOKEN`                                  | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `QA_NOTES`                                         | 0.14        | 0.05, every read falls back to a default                                                         |
| `PR_REQUESTER_LOGIN`                               | 0.14        | 0.05, set by the continuous integration system                                                   |
| `AWS_REGION`                                       | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `DOCKER_CONTAINER`                                 | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_DATADOG_SERVICE`                           | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `AGENT_WORKER_TOKEN`                               | 0.14        | 0.05, every read falls back to a default                                                         |
| `DWG_CONVERTER_LAMBDA_ARN`                         | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `OTEL_SERVICE_NAME`                                | 0.14        | 0.05, every read falls back to a default                                                         |
| `HEADLESS_WEBGPU_DRIVER`                           | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_`                                          | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_BYPASS_COGNITO`                            | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_TEST_E2E_MODE`                             | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_ENABLE_CLIENT_RELOAD_ON_DEPLOYMENT_CHANGE` | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `EVAL_MODEL`                                       | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `AGENT_ANTHROPIC_MODEL`                            | 0.14        | 0.05, every read falls back to a default                                                         |
| `NODE_OPTIONS`                                     | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `FUNCTION_NAME_PREFIXES`                           | 0.14        | 0.05, every read falls back to a default                                                         |
| `HIGHARC_PASSWORD`                                 | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `RDS_INGRESS_GROUP`                                | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `RDS_INGRESS_RULE`                                 | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `PR_ENABLE_FLAGS`                                  | 0.14        | 0.05, set by the continuous integration system                                                   |
| `AWS_SESSION_TOKEN`                                | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `LOCALAPPDATA`                                     | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `ENFORCER_APP_CONTAINER`                           | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `DB_ADMIN_NAME`                                    | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `DB_SEED`                                          | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_THUMBNAILS`                                  | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `ANTHROPIC_MODEL`                                  | 0.14        | 0.05, every read falls back to a default                                                         |
| `SENTRY_ORG`                                       | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_TEST_DATA`                                   | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_PLATFORM_CLIENT_FORCE`                       | 0.14        | 0.50, read without a visible guard or fallback                                                   |
| `ENFORCER_EXTRA_PARTIALITY`                        | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `COMPARE_MAX_ITERS`                                | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `DD_PROFILING_ENABLED`                             | 0.13        | 0.10, every read compares against a literal                                                      |
| `PUBLIC_DATADOG_ENABLED`                           | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `TEST_E2E_MODE`                                    | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `BRAINTRUST_PROJECT_NAME`                          | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `AGENT_WORKER_ORIGIN`                              | 0.13        | 0.05, every read falls back to a default                                                         |
| `DEFAULT_REDIS_HOST`                               | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `DEFAULT_REDIS_PASSWORD`                           | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `API_PORT`                                         | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `CIRCLECI`                                         | 0.13        | 0.05, set by the continuous integration system                                                   |
| `SKIP_SEED_THUMBNAILS`                             | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `CLIENT_API_ONLY`                                  | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `ANALYZE`                                          | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_DEBUG`                                     | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `HOME_DESIGN_SERVER_PORT`                          | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `HOME_DESIGN_SERVICE_PORT`                         | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_CONTENT_BASE_URL`                          | 0.13        | 0.05, every read falls back to a default                                                         |
| `HEADLESS_WEBGPU_ADAPTER`                          | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `HDS_NUMBER_BROWSER_CASE`                          | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `VISUAL`                                           | 0.13        | 0.05, every read falls back to a default                                                         |
| `EDITOR`                                           | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `DATADOG_SITE`                                     | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_ALL`                                         | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `MSYSTEM`                                          | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `TURBO_REMOTE_CACHE_URL`                           | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `HIGHARC_STARTUP_PROFILE_OUTPUT`                   | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `DB_ACTION`                                        | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `GITLAB_CI`                                        | 0.13        | 0.05, every read falls back to a default                                                         |
| `BUILDKITE`                                        | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `HIGHARC_PRODUCT_WORKTREE_ROOT`                    | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `SENTRY_AUTH_TOKEN`                                | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `FORCE_LOCAL_LAMBDA`                               | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_SANDBOX`                                     | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_NON_ADMIN`                                   | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_PLATFORM_CLIENT_DESCRIPTION`                 | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `LINEAR_UPDATE_DRY_RUN`                            | 0.13        | 0.50, read without a visible guard or fallback                                                   |
| `ENFORCER_NO_TSMORPH`                              | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `COMPARE_EFFORT`                                   | 0.12        | 0.05, every read falls back to a default                                                         |
| `ENFORCER_JUDGE_MODEL`                             | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `SCORE_POST`                                       | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `DD_LOGS_INJECTION`                                | 0.12        | 0.10, every read compares against a literal                                                      |
| `DD_RUNTIME_METRICS_ENABLED`                       | 0.12        | 0.10, every read compares against a literal                                                      |
| `IS_DOCKER`                                        | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `LAMBDA_TASK_ROOT`                                 | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `MARONDA_PROBE_IMAGE`                              | 0.12        | 0.40, read behind a guard with no visible refusal                                                |
| `DEFAULT_REDIS_DB`                                 | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `PORT`                                             | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `USER_API_ONLY`                                    | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_IS_DEV_MODE`                               | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `CHOKIDAR_USEPOLLING`                              | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `DEBUG`                                            | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_RENDER_DEBUG`                              | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `GITHUB_SERVER_URL`                                | 0.12        | 0.05, set by the continuous integration system                                                   |
| `KEEP_N`                                           | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `PSM`                                              | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `TURBO_REMOTE_CACHE_TIMEOUT`                       | 0.12        | 0.05, every read falls back to a default                                                         |
| `TURBO_REMOTE_CACHE_UPLOAD_TIMEOUT`                | 0.12        | 0.05, every read falls back to a default                                                         |
| `BASE_REF`                                         | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_TOWNHOMES`                                   | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `JENKINS_URL`                                      | 0.12        | 0.05, every read falls back to a default                                                         |
| `SEED_PLATFORM_CLIENT_WRITE_SECRETS`               | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `SEED_PLATFORM_CLIENT_ROTATE_MISSING`              | 0.12        | 0.50, read without a visible guard or fallback                                                   |
| `SCORE_CAPTURE_BASELINE`                           | 0.11        | 0.10, every read compares against a literal                                                      |
| `ENABLE_WATCH`                                     | 0.11        | 0.10, every read compares against a literal                                                      |
| `PYTHONDONTWRITEBYTECODE`                          | 0.11        | 0.10, the code writes the variable rather than reading it                                        |
| `DEFAULT_REDIS_PORT`                               | 0.11        | 0.50, read without a visible guard or fallback                                                   |
| `ENABLE_OTEL`                                      | 0.11        | 0.10, every read compares against a literal                                                      |
| `INTERCOM_APP_ID`                                  | 0.11        | 0.05, every read falls back to a default                                                         |
| `HOME_DESIGN_TEST_DATABASE_URL`                    | 0.11        | 0.05, every read falls back to a default                                                         |
| `EVAL_REGRESSION_THRESHOLD`                        | 0.11        | 0.50, read without a visible guard or fallback                                                   |
| `PUBLIC_BASE_URL`                                  | 0.11        | 0.50, read without a visible guard or fallback                                                   |
| `SKIP_MIGRATIONS_BY_DEFAULT`                       | 0.11        | 0.50, read without a visible guard or fallback                                                   |
| `HIGHARC_DRY_RUN`                                  | 0.11        | 0.50, read without a visible guard or fallback                                                   |
| `SHOWROOM_GLTF_IMPORT_ITERATIONS`                  | 0.11        | 0.05, every read falls back to a default                                                         |
| `BROWSERSTACK_BUILD_NAME`                          | 0.11        | 0.05, every read falls back to a default                                                         |
| `BROWSERSTACK_DEVICE_NAME`                         | 0.11        | 0.05, every read falls back to a default                                                         |
| `HIGHARC_STARTUP_PROFILE`                          | 0.11        | 0.50, read without a visible guard or fallback                                                   |
| `COMPARE_MODEL`                                    | 0.10        | 0.05, every read falls back to a default                                                         |
| `AGENT_KNOWLEDGE_HUB_BASE_URL`                     | 0.10        | 0.05, every read falls back to a default                                                         |
| `INTERCOM_MESSENGER_SECRET`                        | 0.10        | 0.50, read without a visible guard or fallback                                                   |
| `HOME_DESIGN_HOMES_DIR`                            | 0.10        | 0.50, read without a visible guard or fallback                                                   |
| `UPDATE_BASELINES`                                 | 0.10        | 0.50, read without a visible guard or fallback                                                   |
| `HDS_INPUT_SLOTS_BROWSER_CASE`                     | 0.10        | 0.50, read without a visible guard or fallback                                                   |
| `HDS_CONTEXTUAL_TOOLBAR_BROWSER_CASE`              | 0.10        | 0.50, read without a visible guard or fallback                                                   |
| `LOG_LEVEL`                                        | 0.10        | 0.05, every read falls back to a default                                                         |
| `LOG_FORMAT`                                       | 0.10        | 0.50, read without a visible guard or fallback                                                   |
| `SERVER_OBSERVABILITY_ENABLED`                     | 0.10        | 0.50, read without a visible guard or fallback                                                   |
| `DRY_RUN`                                          | 0.10        | 0.50, read without a visible guard or fallback                                                   |
| `BROWSERSTACK_BROWSER`                             | 0.10        | 0.05, every read falls back to a default                                                         |
| `GITHUB_ACTIONS`                                   | 0.10        | 0.05, set by the continuous integration system                                                   |
| `DEBUG_TIMING`                                     | 0.10        | 0.50, read without a visible guard or fallback                                                   |
| `DEFAULT_REDIS_TLS`                                | 0.09        | 0.10, every read compares against a literal                                                      |
| `INTERCOM_HELP_CENTER_ID`                          | 0.09        | 0.50, read without a visible guard or fallback                                                   |
| `JEST_WORKER_ID`                                   | 0.09        | 0.50, read without a visible guard or fallback                                                   |
| `ENABLE_RENDERDOC`                                 | 0.09        | 0.50, read without a visible guard or fallback                                                   |
| `HDS_SEARCH_BROWSER_CASE`                          | 0.09        | 0.05, every read falls back to a default                                                         |
| `DEFAULT_QUEUE_PREFIX`                             | 0.09        | 0.05, every read falls back to a default                                                         |
| `ALLOW_DIRECT_COMMIT`                              | 0.09        | 0.50, read without a visible guard or fallback                                                   |
| `BROWSERSTACK_OS_VERSION`                          | 0.09        | 0.05, every read falls back to a default                                                         |
| `SKIP_READ_REPLICA`                                | 0.08        | 0.50, read without a visible guard or fallback                                                   |
| `CONSOLE_ASSERT_GUARD`                             | 0.08        | 0.10, every read compares against a literal                                                      |
| `HOME_DESIGN_WEB_URL`                              | 0.08        | 0.05, every read falls back to a default                                                         |
| `FLOOR_SPLIT_PROFILE_RUNS`                         | 0.08        | 0.05, every read falls back to a default                                                         |
| `HDS_TABLE_BROWSER_CASE`                           | 0.08        | 0.50, read without a visible guard or fallback                                                   |
| `HDS_COMBO_BROWSER_CASE`                           | 0.08        | 0.50, read without a visible guard or fallback                                                   |
| `HDS_GROUP_BROWSER_CASE`                           | 0.08        | 0.50, read without a visible guard or fallback                                                   |
| `CONTINUOUS_INTEGRATION`                           | 0.08        | 0.05, every read falls back to a default                                                         |
| `GI_MEASUREMENTS`                                  | 0.07        | 0.50, read without a visible guard or fallback                                                   |

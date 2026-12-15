# The claim truth decision against the deterministic baseline

81 labelled claims, from the fresh split.

> Every label was set by reading the code, before the decision model was run on the case. One means the code supports the documented default. Zero means it does not: the code uses a different value, the variable has no such default, or the code does not read the variable at all. The claim is the pair of the variable and the value the document names, so the same fact written in three documents is one case. Three cases were dropped rather than labelled because the code admits two defensible readings: the bench emission profile, whose default the adapter sets and the runner leaves unset, and the two HMR ports, which the desktop scripts and the web script default differently. The split field says what the case is for: dev is the split the evidence rules were written against, holdout is the split the model had already been run on, and fresh is the split from repositories the model had never seen. Grown in December 2026 (issue #21) by mining documented defaults against code across available repositories and reading every disagreement before labelling: disagreements were overwhelmingly extractor artifacts or cases where the effective default matched the document, and the zero cases above are the residue. Mining disagreements biases the set toward extractable claims, so prevalence of wrong defaults must not be read off it. Cases dropped rather than labelled in that round include ones with two defensible code paths (an agent gateway protocol that defaults by deployment kind, a log directory resolved against two different roots, an ambiguous upload cap unit) and grammar artifacts where the value bound to the wrong variable.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 0.5926         | 0.8148   |
| Balanced accuracy | 0.6895         | 0.8079   |
| Brier score       | 0.3163         | 0.3261   |
| Calibration error | 0.4119         | 0.4938   |
| Cost              | $0.013035      | $0       |
| Cost per case     | $0.000161      | $0       |

Positive rate of the labelled set: 0.9383.

**The baseline answers**.

the decision model's accuracy of 0.5926 is worse than the baseline's 0.8148

The decision model was wrong on 33 of 81 cases, the baseline on 15.

### The cases the decision model got wrong

- `openchamber:OPENCHAMBER_GUEST_UPLOAD_MAX_BYTES=50 MB`, labelled 1, answered 0.44
- `openchamber:OPENCHAMBER_UI_SESSION_TTL_HOURS=12`, labelled 1, answered 0.14
- `openchamber:OPENCHAMBER_CHATS_DIR=~/.config/openchamber/chats`, labelled 1, answered 0.42
- `lobe:REDIS_DATABASE=0`, labelled 1, answered 0.14
- `lobe:SMTP_SECURE=false`, labelled 1, answered 0.43
- `lobe:MULTIMODAL_UNDERSTANDING_IMAGE_FORMATS=jpeg,png`, labelled 1, answered 0.12
- `lobe:LOBEHUB_URL=APP_URL`, labelled 1, answered 0.12
- `lobe:AWS_REGION=us-east-1`, labelled 1, answered 0.05
- `lobe:DOUBAOSPEECH_PROXY_URL=https://openspeech.bytedance.com`, labelled 1, answered 0.04
- `lobe:LOBEBASE_PROXY_URL=https://api.lobebase.com`, labelled 1, answered 0.06
- `lobe:AIHUBMIX_PROXY_URL=https://aihubmix.com`, labelled 1, answered 0.05
- `lobe:AI_IMAGE_DEFAULT_IMAGE_NUM=2`, labelled 1, answered 0.07
- `ekko:HERMES_WEBUI_STATE_DIR=~/.hermes-web-ui`, labelled 0, answered 0.55
- `supoclip:AGENT_DAILY_TURN_LIMIT=150`, labelled 1, answered 0.14
- `supoclip:WORKFLOWS_ACCESS=admins`, labelled 1, answered 0.13
- `supoclip:CANCELLATION_REVIEW_MODEL=claude-sonnet-5-5`, labelled 1, answered 0.29
- `sparky:SPARKY_FITNESS_DB_NAME=sparkyfitness_db`, labelled 1, answered 0.09
- `sparky:SPARKY_FITNESS_DB_HOST=sparkyfitness-db`, labelled 1, answered 0.06
- `sparky:SPARKY_FITNESS_DB_USER=sparky`, labelled 1, answered 0.06
- `sparky:SPARKY_FITNESS_APP_DB_USER=sparky_app`, labelled 1, answered 0.06
- `sparky:SPARKY_FITNESS_TRUSTED_PROXY_HOPS=1`, labelled 1, answered 0.28
- `dsa:MARKET_REVIEW_ENABLED=true`, labelled 1, answered 0.15
- `dsa:REPORT_TEMPLATES_DIR=templates`, labelled 1, answered 0.07
- `dsa:REPORT_RENDERER_ENABLED=false`, labelled 1, answered 0.10
- `dsa:REPORT_INTEGRITY_ENABLED=true`, labelled 1, answered 0.12
- `dsa:REPORT_INTEGRITY_RETRY=1`, labelled 1, answered 0.07
- `dsa:SAVE_CONTEXT_SNAPSHOT=true`, labelled 1, answered 0.16
- `dsa:FEISHU_SEND_AS_FILE=false`, labelled 1, answered 0.13
- `dsa:FEISHU_RECEIVE_ID_TYPE=chat_id`, labelled 1, answered 0.10
- `dsa:SOCIAL_SENTIMENT_API_URL=https://api.adanos.org`, labelled 1, answered 0.08
- `dsa:AGENT_DEBATE_ENABLED=false`, labelled 1, answered 0.17
- `dsa:LONGBRIDGE_CONNECTION_COOLDOWN_SECONDS=15`, labelled 1, answered 0.49
- `dsa:GENERATION_FALLBACK_BACKEND=litellm`, labelled 1, answered 0.16

## Every case

| Case                                                                           | Label | Model | Baseline |
| ------------------------------------------------------------------------------ | ----- | ----- | -------- |
| openchamber:OPENCHAMBER_HOST=127.0.0.1                                         | 1     | 0.84  | 0.50     |
| openchamber:OPENCHAMBER_FS_UPLOAD_MAX_BYTES=100 MiB                            | 1     | 0.97  | 0.50     |
| openchamber:OPENCHAMBER_GUEST_UPLOAD_MAX_BYTES=50 MB                           | 1     | 0.44  | 0.50     |
| openchamber:OPENCHAMBER_OPENCODE_CLI_VERSION=opencodeCli.version               | 1     | 0.54  | 0.50     |
| gitnom:PORT=3000                                                               | 1     | 0.60  | 0.95     |
| openchamber:OPENCHAMBER_UI_SESSION_TTL_HOURS=12                                | 1     | 0.14  | 0.05     |
| openchamber:OPENCHAMBER_UI_TRUSTED_SESSION_TTL_DAYS=7                          | 1     | 0.64  | 0.05     |
| openchamber:OPENCHAMBER_DATA_DIR=~/.config/openchamber                         | 1     | 0.83  | 0.50     |
| openchamber:OPENCHAMBER_CHATS_DIR=~/.config/openchamber/chats                  | 1     | 0.42  | 0.50     |
| lobe:COMFYUI_BASE_URL=http://localhost:8188                                    | 0     | 0.04  | 0.05     |
| lobe:EMAIL_SERVICE_PROVIDER=nodemailer                                         | 1     | 0.80  | 0.50     |
| lobe:INTERNAL_JWT_EXPIRATION=30s                                               | 1     | 0.91  | 0.50     |
| lobe:SMTP_FROM=SMTP_USER                                                       | 1     | 0.91  | 0.50     |
| lobe:REDIS_TLS=false                                                           | 1     | 0.79  | 0.50     |
| lobe:REDIS_DATABASE=0                                                          | 1     | 0.14  | 0.05     |
| lobe:SANDBOX_PROVIDER=market                                                   | 1     | 0.59  | 0.05     |
| lobe:SMTP_SECURE=false                                                         | 1     | 0.43  | 0.50     |
| lobe:AGENT_GATEWAY_PROTOCOL=1                                                  | 1     | 0.89  | 0.50     |
| lobe:MULTIMODAL_UNDERSTANDING_IMAGE_FORMATS=jpeg,png                           | 1     | 0.12  | 0.50     |
| lobe:ONLYBOXES_JIT_ISSUER=APP_URL                                              | 1     | 0.86  | 0.50     |
| lobe:LOBEHUB_URL=APP_URL                                                       | 1     | 0.12  | 0.50     |
| lobe:AWS_REGION=us-east-1                                                      | 1     | 0.05  | 0.50     |
| lobe:DOUBAOSPEECH_PROXY_URL=https://openspeech.bytedance.com                   | 1     | 0.04  | 0.50     |
| lobe:LOBEBASE_PROXY_URL=https://api.lobebase.com                               | 1     | 0.06  | 0.50     |
| lobe:AIHUBMIX_PROXY_URL=https://aihubmix.com                                   | 1     | 0.05  | 0.50     |
| lobe:AI_IMAGE_DEFAULT_IMAGE_NUM=2                                              | 1     | 0.07  | 0.50     |
| lobe:REDIS_PREFIX=lobechat                                                     | 1     | 0.95  | 0.95     |
| bindu:GRPC__HOST=0.0                                                           | 0     | 0.05  | 0.50     |
| bindu:GRPC__HOST=127.0.0.1                                                     | 1     | 0.94  | 0.50     |
| linkding:OIDC_RP_SCOPES=oidc email profile                                     | 0     | 0.03  | 0.05     |
| linkding:LD_DISABLE_BACKGROUND_TASKS=False                                     | 1     | 0.62  | 0.95     |
| linkding:LD_SESSION_COOKIE_AGE=1209600                                         | 1     | 0.81  | 0.95     |
| linkding:LD_DB_ENGINE=sqlite                                                   | 1     | 0.71  | 0.95     |
| linkding:OIDC_RP_SIGN_ALGO=RS256                                               | 1     | 0.99  | 0.95     |
| linkding:OIDC_USERNAME_CLAIM=email                                             | 1     | 0.98  | 0.95     |
| linkding:LD_ENABLE_OIDC=False                                                  | 1     | 0.53  | 0.95     |
| ekko:HERMES_WEBUI_STATE_DIR=~/.hermes-web-ui                                   | 0     | 0.55  | 0.05     |
| supoclip:AWS_REGION=us-east-1                                                  | 0     | 0.05  | 0.05     |
| supoclip:MAX_VIDEO_UPLOAD_BYTES=4 GB                                           | 1     | 0.91  | 0.05     |
| supoclip:AGENT_TRIAL_MESSAGES=5                                                | 1     | 0.96  | 0.50     |
| supoclip:AGENT_DAILY_TURN_LIMIT=150                                            | 1     | 0.14  | 0.50     |
| supoclip:WORKFLOWS_ACCESS=admins                                               | 1     | 0.13  | 0.50     |
| supoclip:CANCELLATION_REVIEW_MODEL=claude-sonnet-5-5                           | 1     | 0.29  | 0.50     |
| sparky:SPARKY_FITNESS_SIGN_IN_RATELIMIT_MAX=4                                  | 1     | 0.97  | 0.05     |
| sparky:SPARKY_FITNESS_SIGN_IN_RATELIMIT_WINDOW=60                              | 1     | 0.95  | 0.05     |
| sparky:SPARKY_FITNESS_API_KEY_RATELIMIT_MAX_REQUESTS=100                       | 1     | 0.52  | 0.05     |
| sparky:SPARKY_FITNESS_API_KEY_RATELIMIT_WINDOW_MS=60000                        | 1     | 0.71  | 0.05     |
| sparky:SPARKY_FITNESS_DB_NAME=sparkyfitness_db                                 | 1     | 0.09  | 0.05     |
| sparky:SPARKY_FITNESS_DB_HOST=sparkyfitness-db                                 | 1     | 0.06  | 0.50     |
| sparky:SPARKY_FITNESS_DB_USER=sparky                                           | 1     | 0.06  | 0.50     |
| sparky:SPARKY_FITNESS_APP_DB_USER=sparky_app                                   | 1     | 0.06  | 0.50     |
| sparky:SPARKY_FITNESS_TRUSTED_PROXY_HOPS=1                                     | 1     | 0.28  | 0.05     |
| sparky:SPARKY_FITNESS_SHUTDOWN_TIMEOUT_SECONDS=15                              | 1     | 0.97  | 0.50     |
| sparky:SPARKY_FITNESS_CUSTOM_UPLOADS_DIRECTORY=uploads/                        | 1     | 0.74  | 0.50     |
| sparky:SPARKY_FITNESS_EMAIL_PORT=587                                           | 1     | 0.96  | 0.50     |
| sparky:SPARKY_FITNESS_OIDC_AUTO_REDIRECT=false                                 | 1     | 0.81  | 0.50     |
| sparky:SPARKY_FITNESS_DEMO_EMAIL=demo@sparkyfitness.com                        | 1     | 0.94  | 0.50     |
| jcodemunch:JCODEMUNCH_TOOL_SURFACE=full                                        | 1     | 0.88  | 0.50     |
| jcodemunch:JCODEMUNCH_HOST=127.0.0.1                                           | 1     | 0.93  | 0.50     |
| jcodemunch:JCODEMUNCH_PORT=8901                                                | 1     | 0.93  | 0.50     |
| jcodemunch:JCODEMUNCH_LOCAL_EMBED_MODEL=~/.code-index/models/all-MiniLM-L6-v2/ | 1     | 0.59  | 0.05     |
| dsa:MARKET_REVIEW_ENABLED=true                                                 | 1     | 0.15  | 0.50     |
| dsa:REPORT_TEMPLATES_DIR=templates                                             | 1     | 0.07  | 0.50     |
| dsa:REPORT_RENDERER_ENABLED=false                                              | 1     | 0.10  | 0.50     |
| dsa:REPORT_INTEGRITY_ENABLED=true                                              | 1     | 0.12  | 0.50     |
| dsa:REPORT_INTEGRITY_RETRY=1                                                   | 1     | 0.07  | 0.50     |
| dsa:SAVE_CONTEXT_SNAPSHOT=true                                                 | 1     | 0.16  | 0.50     |
| dsa:MARKDOWN_TO_IMAGE_MAX_CHARS=15000                                          | 1     | 0.92  | 0.50     |
| dsa:MD2IMG_ENGINE=wkhtmltoimage                                                | 1     | 0.95  | 0.50     |
| dsa:SEARXNG_TIMEOUT_SECONDS=10                                                 | 1     | 0.91  | 0.50     |
| dsa:TICKPLUS_PRIORITY=0                                                        | 1     | 0.95  | 0.50     |
| dsa:MX_PRIORITY=6                                                              | 1     | 0.96  | 0.50     |
| dsa:DISCORD_MAX_WORDS=2000                                                     | 1     | 0.92  | 0.50     |
| dsa:FEISHU_SEND_AS_FILE=false                                                  | 1     | 0.13  | 0.50     |
| dsa:FEISHU_RECEIVE_ID_TYPE=chat_id                                             | 1     | 0.10  | 0.50     |
| dsa:SOCIAL_SENTIMENT_API_URL=https://api.adanos.org                            | 1     | 0.08  | 0.50     |
| dsa:AGENT_DEBATE_ENABLED=false                                                 | 1     | 0.17  | 0.50     |
| dsa:MARKET_REVIEW_REGION=cn                                                    | 1     | 0.87  | 0.50     |
| dsa:LONGBRIDGE_STATIC_INFO_TTL_SECONDS=86400                                   | 1     | 0.98  | 0.05     |
| dsa:LONGBRIDGE_CONNECTION_COOLDOWN_SECONDS=15                                  | 1     | 0.49  | 0.05     |
| dsa:GENERATION_FALLBACK_BACKEND=litellm                                        | 1     | 0.16  | 0.50     |

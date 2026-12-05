# The claim truth decision against the deterministic baseline

11 labelled claims, from the holdout split.

> Every label was set by reading the code, before the decision model was run on the case. One means the code supports the documented default. Zero means it does not: the code uses a different value, the variable has no such default, or the code does not read the variable at all. The claim is the pair of the variable and the value the document names, so the same fact written in three documents is one case. Three cases were dropped rather than labelled because the code admits two defensible readings: the bench emission profile, whose default the adapter sets and the runner leaves unset, and the two HMR ports, which the desktop scripts and the web script default differently. The split field says what the case is for: dev is the split the evidence rules were written against, holdout is the split the model had already been run on, and fresh is the split from repositories the model had never seen.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 0.7273         | 0.9091   |
| Balanced accuracy | 0.85           | 0.95     |
| Brier score       | 0.1816         | 0.1293   |
| Calibration error | 0.2382         | 0.2045   |
| Cost              | $0.000668      | $0       |
| Cost per case     | $0.000061      | $0       |

Positive rate of the labelled set: 0.9091.

**The baseline answers**.

the decision model's accuracy of 0.7273 is worse than the baseline's 0.9091

The decision model was wrong on 3 of 11 cases, the baseline on 1.

### The cases the decision model got wrong

- `higharc:EVAL_REGRESSION_THRESHOLD=0.10`, labelled 1, answered 0.44
- `higharc:HOME_DESIGN_PARCEL_DAILY_BUDGET=100`, labelled 1, answered 0.08
- `higharc:HOME_DESIGN_BLOB_DIR=apps/home-design/.blobs`, labelled 1, answered 0.21

## Every case

| Case                                                 | Label | Model | Baseline |
| ---------------------------------------------------- | ----- | ----- | -------- |
| higharc:HEADLESS_RENDERER_BACKEND=webgl              | 0     | 0.26  | 0.05     |
| higharc:HEADLESS_WEBGPU_DRIVER=lavapipe              | 1     | 0.97  | 0.95     |
| higharc:HEADLESS_WEBGPU_ADAPTER=llvmpipe             | 1     | 0.98  | 0.95     |
| higharc:EVAL_BRAINTRUST_PROJECT=agent-eval-dev       | 1     | 0.98  | 0.95     |
| higharc:EVAL_REGRESSION_THRESHOLD=0.10               | 1     | 0.44  | 0.95     |
| higharc:DB_ENV=local                                 | 1     | 0.64  | 0.95     |
| higharc:HOME_DESIGN_TEST_DATABASE_URL=DATABASE_URL   | 1     | 0.97  | 0.05     |
| higharc:HOME_DESIGN_PARCEL_DAILY_BUDGET=100          | 1     | 0.08  | 0.50     |
| higharc:HOME_DESIGN_BLOB_DIR=apps/home-design/.blobs | 1     | 0.21  | 0.50     |
| higharc:FLOOR_SPLIT_PROFILE_RUNS=5                   | 1     | 0.89  | 0.95     |
| higharc:FRONTEND_PORT=3000                           | 1     | 0.96  | 0.95     |

# The claim truth decision against the deterministic baseline

5 labelled claims, from the fresh split.

> Every label was set by reading the code, before the decision model was run on the case. One means the code supports the documented default. Zero means it does not: the code uses a different value, the variable has no such default, or the code does not read the variable at all. The claim is the pair of the variable and the value the document names, so the same fact written in three documents is one case. Three cases were dropped rather than labelled because the code admits two defensible readings: the bench emission profile, whose default the adapter sets and the runner leaves unset, and the two HMR ports, which the desktop scripts and the web script default differently. The split field says what the case is for: dev is the split the evidence rules were written against, holdout is the split the model had already been run on, and fresh is the split from repositories the model had never seen.

|                   | Decision model | Baseline |
| ----------------- | -------------- | -------- |
| Accuracy          | 1              | 1        |
| Balanced accuracy | 0.5            | 0.5      |
| Brier score       | 0.1207         | 0.2005   |
| Calibration error | 0.3            | 0.41     |
| Cost              | $0.000316      | $0       |
| Cost per case     | $0.000063      | $0       |

Positive rate of the labelled set: 1.

**The decision model answers**.

the decision model has a Brier score of 0.1207 against the baseline's 0.2005, and its accuracy is not worse

The decision model was wrong on 0 of 5 cases, the baseline on 0.

## Every case

| Case                                                             | Label | Model | Baseline |
| ---------------------------------------------------------------- | ----- | ----- | -------- |
| openchamber:OPENCHAMBER_HOST=127.0.0.1                           | 1     | 0.83  | 0.50     |
| openchamber:OPENCHAMBER_FS_UPLOAD_MAX_BYTES=100 MiB              | 1     | 0.97  | 0.50     |
| openchamber:OPENCHAMBER_GUEST_UPLOAD_MAX_BYTES=50 MB             | 1     | 0.52  | 0.50     |
| openchamber:OPENCHAMBER_OPENCODE_CLI_VERSION=opencodeCli.version | 1     | 0.53  | 0.50     |
| gitnom:PORT=3000                                                 | 1     | 0.65  | 0.95     |

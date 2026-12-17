# @aee/cli

The command line surface.

```sh
aee scan <repo> [--json <file>] [--md <file>] [--probe <file>] [--decisions <file>] [--claims <file>]
aee report <report.json> [--md <file>]
aee diff <repo> --baseline <file> [--probe <file>] [--decisions <file>] [--claims <file>]
aee baseline <repo> --out <file> [--probe <file>] [--decisions <file>] [--claims <file>]
aee probe <repo> [--suite <file>] [--corpus <file>] [--repo-name <name>] [--model <id>] [--repeat <n>] [--record <dir>] [--observe]
aee pilot <repo> [--suite <file>] [--corpus <file>] [--repo-name <name>] [--model <id>] [--repeat <n>] [--record <dir>] [--observe]
aee replay <repo> --recording <path> [--manifest <file>] [--suite <file>] [--against <file>] [--json <file>]
aee claims <repo> [--json <file>] [--out <file>]
aee eval [--fixtures <dir>]
```

`probe` and `pilot` run an agent against the repository. `--observe` prints
per-probe token, request and payload lines as runs finish. `--record <dir>`
writes every run's captured event stream (redacted, with a manifest);
`--record-raw` records payloads verbatim instead. Both reports carry an
`observability` block with per-probe and suite token totals by kind. See
[docs/observability.md](../../docs/observability.md).

`--corpus <file>` expands the shared template corpus for the repository
instead of reading a suite file, and `--repo-name` selects the corpus key when
the checkout directory is not it (a worktree, for example). `--repeat <n>` runs
the suite n times (per arm for `pilot`), and the report's `variance` carries the
per-probe spread of success, T50 and trips. A single run reports
`variance: null`, never a spread of zero. See
[probes/README.md](../../probes/README.md).

`replay` reads recordings back and re-scores them with no model and no
credential. Each stream is verified against its manifest's SHA-256, byte count
and event count before it is parsed, so a tampered recording is refused. The
replay is compared with the observation stored in the manifest and, with
`--against`, with a live probe report; every difference carries a measured
reason (redaction, truncation, the wall clock, events dropped before
recording), and an unexplained one exits non-zero. `--record-raw` is the
exact-replay path. `--against` compares one run per probe, so it needs a
single-pass probe report: a report from `--repeat` holds several outcomes per
probe id and is refused. See [docs/probe-tier.md](../../docs/probe-tier.md).

`scan` writes a scorecard. `baseline` records the score and the evidence it
was built from: which probe report (model and repeats), which decision
report (model, answerer and routing), and which claim report (model,
answerer and routing), or none. `diff` compares a scan against a committed
baseline and exits non-zero when the score dropped or a new blocker
appeared, which is the check a pull request should run: did this change make
the repository harder for an agent?

`diff` reads the same `--probe`, `--decisions` and `--claims` artifacts as
`scan` and `baseline`. When the current scan's evidence set differs from the
baseline's, the comparison is refused: the diff exits non-zero naming the
difference instead of reporting a score fall that is really a measurement
change. Pillar deltas compare by pillar id, and a pillar measured on one
side only is reported under `notComparablePillars` rather than as a delta
against zero, and the composite delta is `null` while any pillar is not
comparable. Baselines written before evidence was recorded are read as
built with no probe, decision or claim evidence; regenerate them to record
their evidence.

`claims` lists the documented defaults and documented optional variables and
what the code says beside them.
With `--json <file>` it writes the claim artifact (`aee-claims/v1`) that
`scan --claims` merges, answered by the deterministic baseline, so it needs
no model and no key. Generate the artifact in the same run as the scan that
consumes it: the scan reads the artifact rather than recomputing it, so a
default changed in the code afterwards leaves its findings stale.

`eval` runs the fixture suite through the same module the test suite uses, so
the number a human reads in a terminal and the number CI enforces are the same
number.

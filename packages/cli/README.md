# @aee/cli

The command line surface.

```sh
aee scan <repo> [--json <file>] [--md <file>]
aee report <report.json> [--md <file>]
aee diff <repo> --baseline <file>
aee baseline <repo> --out <file>
aee probe <repo> [--suite <file>] [--model <id>] [--record <dir>] [--observe]
aee pilot <repo> [--suite <file>] [--model <id>] [--record <dir>] [--observe]
aee eval [--fixtures <dir>]
```

`probe` and `pilot` run an agent against the repository. `--observe` prints
per-probe token, request and payload lines as runs finish. `--record <dir>`
writes every run's captured event stream (redacted, with a manifest);
`--record-raw` records payloads verbatim instead. Both reports carry an
`observability` block with per-probe and suite token totals by kind. See
[docs/observability.md](../../docs/observability.md).

`scan` writes a scorecard. `diff` compares a scan against a committed baseline
and exits non-zero when the score dropped, which is the check a pull request
should run: did this change make the repository harder for an agent?

`eval` runs the fixture suite through the same module the test suite uses, so
the number a human reads in a terminal and the number CI enforces are the same
number.

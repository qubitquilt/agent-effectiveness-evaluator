#!/bin/sh
# Measure the claim truth decision against the deterministic baseline.
#
# The labelled set names a repository for every case, and the repositories
# live in three local checkouts. The paths are local, so they are written
# here with $HOME in front of them, and the measurement is one command:
#
#   OPENROUTER_API_KEY=... evals/decisions/measure-claims.sh
#
# Each split is measured three times, because a single run of a decision
# model on forty cases carries a spread. The reports are written next to this
# script, and the doc quotes the median and the range.
#
# The splits are dev and fresh. The held-out split held eleven cases from a
# private repository that is not in this repository any more, and it is empty
# until another repository can be labelled against it.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
aee=$(cd "$here/../.." && pwd)
qubitquilt=${AEE_QUBITQUILT:-$HOME/code/qubitquilt}
personal=${AEE_PERSONAL:-$HOME/code/michaelruelas}

repos="--repo boop=$qubitquilt/boop"
repos="$repos --repo openchamber=$personal/openchamber"
repos="$repos --repo gitnom=$personal/git-nom"

labels=$aee/evals/decisions/claim-truth.json
cli=$aee/packages/cli/dist/index.js

for split in dev fresh; do
  for run in 1 2 3; do
    out=$here/results/claim-$split-run$run.md
    echo "=== $split run $run ==="
    # shellcheck disable=SC2086
    node "$cli" claim-eval \
      --labels "$labels" \
      $repos \
      --split "$split" \
      --out "$out" >/dev/null
  done
  # The report a reader sees is the last run. The doc quotes the median of
  # the three, and the range, because a single run of a decision model on
  # forty cases carries a spread.
  cp "$here/results/claim-$split-run3.md" "$here/results/claim-$split.md"
  rm -f "$here/results/claim-$split-run1.md" "$here/results/claim-$split-run2.md" \
    "$here/results/claim-$split-run3.md"
done

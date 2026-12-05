#!/bin/sh
# Measure the decision tier against the deterministic baseline.
#
# The labelled set names a repository for every case, and the repositories
# live in three local checkouts. The paths are local, so they are written
# here with $HOME in front of them, and the measurement is one command:
#
#   OPENROUTER_API_KEY=... evals/decisions/measure.sh
#
# Each split is measured separately and the reports are written next to this
# script. The fresh split is the one that was measured once on repositories
# the decision model had never seen.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
aee=$(cd "$here/../.." && pwd)
qubitquilt=${AEE_QUBITQUILT:-$HOME/code/qubitquilt}
personal=${AEE_PERSONAL:-$HOME/code/michaelruelas}
bench=${AEE_BENCH:-$HOME/code/review-bench/ReviewBench/.reviewbench-repos}

repos="--repo boop=$qubitquilt/boop"
repos="$repos --repo higharc=$HOME/code/higharc-product"
repos="$repos --repo kaneo=$qubitquilt/openchamber-kaneo"
repos="$repos --repo booppr=$qubitquilt/openchamber-booppr"
repos="$repos --repo nvr=$qubitquilt/nvr-backup"
repos="$repos --repo GitLucky=$qubitquilt/GitLucky"
repos="$repos --repo dayone=$qubitquilt/dayone-monorepo"
repos="$repos --repo scavenger=$qubitquilt/simple-scavenger-hunt"
repos="$repos --repo SupaControl=$qubitquilt/SupaControl"
repos="$repos --repo fixture=$aee/evals/fixtures/undocumented-env/repo"
repos="$repos --repo kan=$personal/kan-mcp"
repos="$repos --repo picnic=$personal/family-picnic-platform"
repos="$repos --repo ai=$qubitquilt/ai-investment-calculator"
repos="$repos --repo crab=$bench/brexhq__CrabTrap/5ef0884c"
repos="$repos --repo stats=$bench/Marvell-Consulting__statswales-frontend/30ba27a5"
repos="$repos --repo emdash=$bench/simnaut__emdash/41d75006"
repos="$repos --repo gitnom=$personal/git-nom"

labels=$aee/evals/decisions/config-requirement.json
cli=$aee/packages/cli/dist/index.js

for split in dev holdout fresh; do
  out=$here/results/config-requirement-$split.md
  echo "=== $split ==="
  # shellcheck disable=SC2086
  node "$cli" decide-eval \
    --labels "$labels" \
    $repos \
    --split "$split" \
    --out "$out"
done

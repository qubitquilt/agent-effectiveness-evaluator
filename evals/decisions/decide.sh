#!/bin/sh
# Decide which configuration variables a repository cannot run without, with
# the answerer chosen by measurement.
#
# The labelled set is measured first, and the router picks between the
# decision model and the deterministic baseline. When the baseline wins the
# repository costs nothing, because the baseline reads the code.
#
#   OPENROUTER_API_KEY=... evals/decisions/decide.sh /path/to/repo
#
# The decision artifact is written to $AEE_DECISIONS_OUT, and the Markdown
# report to $AEE_DECISIONS_MD. Both default to the current directory.
set -eu

if [ $# -lt 1 ]; then
  echo "decide.sh needs a repository path" >&2
  exit 1
fi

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

out=${AEE_DECISIONS_OUT:-aee-decisions.json}
md=${AEE_DECISIONS_MD:-aee-decision-report.md}

# shellcheck disable=SC2086
exec node "$aee/packages/cli/dist/index.js" decide "$1" \
  --labels "$aee/evals/decisions/config-requirement.json" \
  $repos \
  --json "$out" \
  --out "$md"

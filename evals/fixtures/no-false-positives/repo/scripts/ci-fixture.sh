#!/usr/bin/env bash
set -euo pipefail

# A heredoc body is data. The shell writes it to a file and never runs it, so
# the environment variable the file names is not a read by this repository.
work=$(mktemp -d)

cat > "${work}/app.ts" <<'TS'
export const token = process.env.FIXTURE_HEREDOC_FLAG;
TS

cat > "${work}/config.md" <<'MD'
Set FIXTURE_HEREDOC_FLAG to run the fixture.
MD

echo "ok"

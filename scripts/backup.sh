#!/usr/bin/env bash
# PP-19 · export the production D1 to a timestamped, git-ignored SQL file.
#
# The dump contains guest names, emails and RSVP answers, so it must stay out
# of the repo: backups/ is git-ignored. Keep these files somewhere private.
#
# Prerequisite: `npx wrangler login` (the remote export needs your account).
#
# Usage: npm run db:backup
set -euo pipefail
cd "$(dirname "$0")/.."

if ! npx wrangler whoami >/dev/null 2>&1; then
  echo "Not authenticated. Run 'npx wrangler login' first." >&2
  exit 1
fi

mkdir -p backups
STAMP="$(date -u +%Y%m%d-%H%M%S)"
OUT="backups/vichisa-${STAMP}.sql"

echo "==> Exporting vichisa-db (remote) to ${OUT} …"
npx wrangler d1 export vichisa-db --remote --output "$OUT"

echo "==> Done: ${OUT}"
echo "    (git-ignored; store it somewhere private — it contains guest data.)"

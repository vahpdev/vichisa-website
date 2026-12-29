#!/usr/bin/env bash
# Clears the local login throttle counters.
#
# The login flow allows 5 code requests per hour per address and 20 per IP.
# While testing the flow locally that limit is reached quickly, and the
# endpoint then stops issuing codes without saying so. This script wipes the
# local counters so the next request works again.
#
# Local database only — never run it against the remote one.
#
# Usage: npm run db:reset:throttle
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Clearing the local login throttle counters …"
npx wrangler d1 execute vichisa-db --local \
  --command "DELETE FROM login_throttle;"

echo "==> Done. The next code request will be sent normally."

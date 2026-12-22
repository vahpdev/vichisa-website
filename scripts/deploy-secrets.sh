#!/usr/bin/env bash
# PP-18 · set the production secrets on the vichisa-worker.
#
# Prompts for each value (SESSION_SECRET is generated for you, EMAIL_FROM has a
# default), then uploads them all in one `wrangler secret bulk` call against the
# worker named in wrangler.jsonc. Values are written to a 0600 temp file that is
# deleted afterwards; nothing is committed or echoed back.
#
# Prerequisite: `npx wrangler login` (one time).
#
# Usage: npm run deploy:secrets
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Checking wrangler authentication…"
if ! npx wrangler whoami >/dev/null 2>&1; then
  echo "Not authenticated. Run 'npx wrangler login' first, then re-run this." >&2
  exit 1
fi

prompt() { # var label [default]
  local var="$1" label="$2" default="${3:-}" value
  if [ -n "$default" ]; then
    read -r -p "$label [$default]: " value
    value="${value:-$default}"
  else
    read -r -p "$label: " value
  fi
  if [ -z "$value" ]; then
    echo "A value is required for $var." >&2
    exit 1
  fi
  printf -v "$var" '%s' "$value"
}

echo "==> Generating a fresh SESSION_SECRET (openssl rand -base64 48)"
SESSION_SECRET="$(openssl rand -base64 48)"

echo "Enter the production values (input is hidden from the repo; nothing is committed)."
prompt ADMIN_EMAILS "ADMIN_EMAILS — comma-separated couple emails allowed into /admin"
prompt TURNSTILE_SITE_KEY "TURNSTILE_SITE_KEY — Turnstile widget site key"
prompt TURNSTILE_SECRET "TURNSTILE_SECRET — Turnstile widget secret key"
prompt RESEND_API_KEY "RESEND_API_KEY — Resend key (re_…)"
prompt SHEET_CSV_URL "SHEET_CSV_URL — published Google Sheet CSV URL"
prompt EMAIL_FROM "EMAIL_FROM — sender" "Isabel y Vicente <boda@vichisa.com>"

# Build the JSON safely (values may contain spaces, quotes or commas).
TMP="$(mktemp "${TMPDIR:-/tmp}/vichisa-secrets.XXXXXX.json")"
trap 'rm -f "$TMP"' EXIT
chmod 600 "$TMP"
SESSION_SECRET="$SESSION_SECRET" \
ADMIN_EMAILS="$ADMIN_EMAILS" \
TURNSTILE_SITE_KEY="$TURNSTILE_SITE_KEY" \
TURNSTILE_SECRET="$TURNSTILE_SECRET" \
RESEND_API_KEY="$RESEND_API_KEY" \
SHEET_CSV_URL="$SHEET_CSV_URL" \
EMAIL_FROM="$EMAIL_FROM" \
python3 - <<'PY' >"$TMP"
import json, os
keys = ["SESSION_SECRET", "ADMIN_EMAILS", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET", "RESEND_API_KEY", "SHEET_CSV_URL", "EMAIL_FROM"]
print(json.dumps({k: os.environ[k] for k in keys}))
PY

echo "==> Uploading secrets to vichisa-worker…"
npx wrangler secret bulk "$TMP"

echo "==> Secrets now set on the worker:"
npx wrangler secret list
echo "Done."

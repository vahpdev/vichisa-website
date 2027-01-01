#!/usr/bin/env bash
# Acceptance checks for the schema hardening migration (0002_hardening.sql).
#
# Runs against a COPY of the seeded local D1 database, so the fixtures stay
# untouched. Foreign keys are enabled per connection (D1 always enforces them;
# the sqlite3 CLI does not).
#
# Prerequisites: `npm run db:reset:local` once, plus the sqlite3 CLI.
#
# Usage: npm run db:verify
set -u
cd "$(dirname "$0")/.."

SRC=$(find .wrangler/state/v3/d1 -name '*.sqlite' ! -name 'metadata.sqlite' 2>/dev/null | head -1)
if [ -z "$SRC" ]; then
  echo "No local D1 database found. Run 'npm run db:reset:local' first." >&2
  exit 1
fi

DB=$(mktemp "${TMPDIR:-/tmp}/vichisa-db-verify.XXXXXX.sqlite")
trap 'rm -f "$DB"' EXIT
# `.backup` takes a consistent snapshot including the WAL, unlike a plain cp.
sqlite3 "$SRC" ".backup '$DB'"

fail=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then printf 'PASS  %s\n' "$1"; else printf 'FAIL  %s (expected %s, got %s)\n' "$1" "$2" "$3"; fail=1; fi
}
check_contains() { # name expected_substring actual
  case "$3" in
    *"$2"*) printf 'PASS  %s\n' "$1" ;;
    *) printf 'FAIL  %s (expected substring %q, got %q)\n' "$1" "$2" "$3"; fail=1 ;;
  esac
}
run() {
  sqlite3 "$DB" "PRAGMA foreign_keys=ON; $1" 2>&1
}
sql() { run "$1" | tail -1; }

# PP-27 · a code can only be consumed once.
check "auth_codes has consumed_at" "1" \
  "$(sql "SELECT COUNT(*) FROM pragma_table_info('auth_codes') WHERE name='consumed_at';")"
check "first consume changes 1 row" "1" \
  "$(sql "UPDATE auth_codes SET consumed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE email='ana@example.com' AND code_hmac='hmac-fresh-code' AND consumed_at IS NULL; SELECT changes();")"
check "replay changes 0 rows" "0" \
  "$(sql "UPDATE auth_codes SET consumed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE email='ana@example.com' AND code_hmac='hmac-fresh-code' AND consumed_at IS NULL; SELECT changes();")"
check "expired code cannot consume" "0" \
  "$(sql "SELECT COUNT(*) FROM auth_codes WHERE email='pareja1@example.com' AND consumed_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now');")"

# PP-29 · deleting an invitation with children fails; deactivation keeps data.
check_contains "DELETE parent is blocked" "FOREIGN KEY constraint failed" \
  "$(run "DELETE FROM invitations WHERE id=4;")"
run "UPDATE invitations SET active=0 WHERE id=4;" >/dev/null
check "RSVP survives deactivation" "1" "$(sql "SELECT COUNT(*) FROM rsvps WHERE invitation_id=4;")"
check "attendee survives deactivation" "1" "$(sql "SELECT COUNT(*) FROM attendees WHERE invitation_id=4;")"

# PP-25 · only one primary guest per invitation.
check_contains "second primary rejected" "UNIQUE constraint failed: guests.invitation_id" \
  "$(run "INSERT INTO guests (invitation_id, name, is_primary) VALUES (1, 'Dos', 1);")"
check "second non-primary allowed" "1" \
  "$(sql "INSERT INTO guests (invitation_id, name, is_primary) VALUES (1, 'Dos', 0); SELECT changes();")"

# PP-22 · updated_at refreshes on UPDATE unless the writer sets it explicitly.
run "UPDATE rsvps SET updated_at='2000-01-01T00:00:00.000Z' WHERE invitation_id=1;" >/dev/null
run "UPDATE rsvps SET attending=0 WHERE invitation_id=1;" >/dev/null
check "rsvps.updated_at refreshed by trigger" "1" \
  "$(sql "SELECT COUNT(*) FROM rsvps WHERE invitation_id=1 AND updated_at <> '2000-01-01T00:00:00.000Z';")"
run "UPDATE invitations SET updated_at='2000-01-01T00:00:00.000Z' WHERE id=1;" >/dev/null
run "UPDATE invitations SET label='Ana Sola (editada)' WHERE id=1;" >/dev/null
check "invitations.updated_at refreshed by trigger" "1" \
  "$(sql "SELECT COUNT(*) FROM invitations WHERE id=1 AND updated_at <> '2000-01-01T00:00:00.000Z';")"

# PP-23 · two syncs in the same millisecond both insert.
run "INSERT INTO sync_log (run_at, rows, invitations) VALUES ('2027-01-01T00:00:00.000Z', 1, 1);" >/dev/null
check "same-millisecond sync inserts twice" "2" \
  "$(sql "INSERT INTO sync_log (run_at, rows, invitations) VALUES ('2027-01-01T00:00:00.000Z', 2, 2); SELECT COUNT(*) FROM sync_log WHERE run_at='2027-01-01T00:00:00.000Z';")"

# PP-12 groundwork · source_key unique when present, many NULLs allowed.
check_contains "duplicate source_key rejected" "UNIQUE constraint failed: invitations.source_key" \
  "$(run "INSERT INTO invitations (label, source_key) VALUES ('Duplicada', 'grupo:ana-sola');")"
check "extra NULL source_key allowed" "1" \
  "$(sql "INSERT INTO invitations (label, source_key) VALUES ('Sin clave', NULL); SELECT changes();")"

# PP-13/PP-14 · sessions are revocable.
run "INSERT INTO sessions (token_hash, email, expires_at) VALUES ('hash-1', 'ana@example.com', strftime('%Y-%m-%dT%H:%M:%fZ','now','+30 days'));" >/dev/null
check "live session found" "1" \
  "$(sql "SELECT COUNT(*) FROM sessions WHERE token_hash='hash-1' AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now');")"
run "UPDATE sessions SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE token_hash='hash-1';" >/dev/null
check "revoked session not found" "0" \
  "$(sql "SELECT COUNT(*) FROM sessions WHERE token_hash='hash-1' AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now');")"

# PP-16 · invitation links are revocable; link sessions need no email.
run "INSERT INTO invitation_tokens (invitation_id, token_hash) VALUES (5, 'hash-link');" >/dev/null
check "live invitation link resolves" "1" \
  "$(sql "SELECT COUNT(*) FROM invitation_tokens t JOIN invitations i ON i.id=t.invitation_id WHERE t.token_hash='hash-link' AND t.revoked_at IS NULL AND i.active=1;")"
run "UPDATE invitation_tokens SET revoked_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE token_hash='hash-link';" >/dev/null
check "revoked invitation link does not resolve" "0" \
  "$(sql "SELECT COUNT(*) FROM invitation_tokens WHERE token_hash='hash-link' AND revoked_at IS NULL;")"
check "link session without email is allowed" "1" \
  "$(sql "INSERT INTO sessions (token_hash, invitation_id, expires_at) VALUES ('hash-link-session', 5, strftime('%Y-%m-%dT%H:%M:%fZ','now','+30 days')); SELECT changes();")"
check_contains "session without email or invitation rejected" "CHECK constraint failed" \
  "$(run "INSERT INTO sessions (token_hash, expires_at) VALUES ('hash-empty', strftime('%Y-%m-%dT%H:%M:%fZ','now','+30 days'));")"

# PP-58 · manual_override and admin_removed are strict booleans, default 0.
check "manual_override defaults to 0" "0" \
  "$(sql "SELECT manual_override FROM invitations WHERE id=1;")"
check_contains "manual_override rejects non-boolean" "CHECK constraint failed" \
  "$(run "UPDATE invitations SET manual_override=2 WHERE id=1;")"
check_contains "admin_removed rejects non-boolean" "CHECK constraint failed" \
  "$(run "UPDATE invitations SET admin_removed=5 WHERE id=1;")"

if [ "$fail" -eq 0 ]; then
  echo "All schema hardening checks passed."
else
  echo "Schema hardening checks failed." >&2
fi
exit "$fail"

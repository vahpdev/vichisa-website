-- Migration number: 0002 	 2026-11-28T00:00:00.000Z
-- Hardening wave 1 (security audit run-1).
-- Addresses: PP-22, PP-23, PP-25, PP-27, PP-29 + sessions/source_key groundwork.
--
-- 0001 is already applied remotely and must never be edited. SQLite cannot
-- change a foreign key in place, so child tables are rebuilt (create/copy/drop/
-- rename). Only children of `invitations` are rebuilt; the parent is untouched.
-- Indexes and triggers are recreated after each rename.

-- ---------------------------------------------------------------------------
-- PP-27 · auth_codes can represent a consumed (single-use) code.
-- Verify must consume atomically:
--   UPDATE auth_codes SET consumed_at = :now
--    WHERE email = :email AND code_hmac = :hmac
--      AND consumed_at IS NULL AND expires_at > :now;
-- and treat "0 rows changed" as a failed attempt.
-- ---------------------------------------------------------------------------
ALTER TABLE auth_codes ADD COLUMN consumed_at TEXT;

-- ---------------------------------------------------------------------------
-- PP-29 · Removing an invitation must fail loudly instead of destroying RSVPs.
-- Sync only ever sets active = 0; physical deletes on a parent with data are
-- blocked by ON DELETE RESTRICT.
-- ---------------------------------------------------------------------------
CREATE TABLE invitation_emails_new (
  email         TEXT    PRIMARY KEY COLLATE NOCASE,
  invitation_id INTEGER NOT NULL REFERENCES invitations(id) ON DELETE RESTRICT
);
INSERT INTO invitation_emails_new (email, invitation_id)
  SELECT email, invitation_id FROM invitation_emails;
DROP TABLE invitation_emails;
ALTER TABLE invitation_emails_new RENAME TO invitation_emails;
CREATE INDEX idx_invitation_emails_invitation ON invitation_emails(invitation_id);

CREATE TABLE guests_new (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  invitation_id INTEGER NOT NULL REFERENCES invitations(id) ON DELETE RESTRICT,
  name          TEXT    NOT NULL,
  is_primary    INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1))
);
INSERT INTO guests_new (id, invitation_id, name, is_primary)
  SELECT id, invitation_id, name, is_primary FROM guests;
DROP TABLE guests;
ALTER TABLE guests_new RENAME TO guests;
CREATE INDEX idx_guests_invitation ON guests(invitation_id);

-- PP-25 · At most one primary guest per invitation.
CREATE UNIQUE INDEX idx_guests_one_primary
  ON guests(invitation_id) WHERE is_primary = 1;

CREATE TABLE rsvps_new (
  invitation_id INTEGER PRIMARY KEY REFERENCES invitations(id) ON DELETE RESTRICT,
  attending     INTEGER NOT NULL CHECK (attending IN (0, 1)),
  drinks        TEXT,
  song          TEXT,
  message       TEXT,
  updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO rsvps_new (invitation_id, attending, drinks, song, message, updated_at)
  SELECT invitation_id, attending, drinks, song, message, updated_at FROM rsvps;
DROP TABLE rsvps;
ALTER TABLE rsvps_new RENAME TO rsvps;

CREATE TABLE attendees_new (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  invitation_id INTEGER NOT NULL REFERENCES invitations(id) ON DELETE RESTRICT,
  name          TEXT    NOT NULL,
  allergies     TEXT,
  intolerances  TEXT,
  diet          TEXT
);
INSERT INTO attendees_new (id, invitation_id, name, allergies, intolerances, diet)
  SELECT id, invitation_id, name, allergies, intolerances, diet FROM attendees;
DROP TABLE attendees;
ALTER TABLE attendees_new RENAME TO attendees;
CREATE INDEX idx_attendees_invitation ON attendees(invitation_id);

-- ---------------------------------------------------------------------------
-- PP-22 · updated_at refreshes on every edit unless the writer sets it itself.
-- `recursive_triggers` is off by default, and the WHEN clause stops the
-- trigger's own UPDATE from firing a second time.
-- ---------------------------------------------------------------------------
CREATE TRIGGER trg_rsvps_updated_at
AFTER UPDATE ON rsvps
FOR EACH ROW
WHEN NEW.updated_at IS OLD.updated_at
BEGIN
  UPDATE rsvps
     SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
   WHERE invitation_id = NEW.invitation_id;
END;

CREATE TRIGGER trg_invitations_updated_at
AFTER UPDATE ON invitations
FOR EACH ROW
WHEN NEW.updated_at IS OLD.updated_at
BEGIN
  UPDATE invitations
     SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
   WHERE id = NEW.id;
END;

-- ---------------------------------------------------------------------------
-- PP-23 · sync_log needs a surrogate key; two runs may share a millisecond.
-- ---------------------------------------------------------------------------
CREATE TABLE sync_log_new (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  run_at      TEXT    NOT NULL,
  rows        INTEGER NOT NULL DEFAULT 0,
  invitations INTEGER NOT NULL DEFAULT 0,
  errors      TEXT
);
INSERT INTO sync_log_new (run_at, rows, invitations, errors)
  SELECT run_at, rows, invitations, errors FROM sync_log;
DROP TABLE sync_log;
ALTER TABLE sync_log_new RENAME TO sync_log;
CREATE INDEX idx_sync_log_run_at ON sync_log(run_at);

-- ---------------------------------------------------------------------------
-- PP-12 groundwork · stable sheet key. Nullable: manual invitations and
-- incomplete rows have none; the sync report lists what it cannot match.
-- ---------------------------------------------------------------------------
ALTER TABLE invitations ADD COLUMN source_key TEXT;
CREATE UNIQUE INDEX idx_invitations_source_key
  ON invitations(source_key) WHERE source_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Sessions (PP-13/PP-14). The cookie carries an opaque random token; only its
-- SHA-256 hash is stored, so a database leak does not grant sessions.
-- The invitation is resolved through invitation_emails on every request, and
-- invitations.active is re-checked, so a re-sync cannot strand access.
-- ---------------------------------------------------------------------------
CREATE TABLE sessions (
  token_hash TEXT    PRIMARY KEY,
  email      TEXT    NOT NULL COLLATE NOCASE,
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT    NOT NULL,
  revoked_at TEXT
);
CREATE INDEX idx_sessions_email   ON sessions(email);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

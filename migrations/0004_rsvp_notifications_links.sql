-- Migration number: 0004 	 2026-12-23T00:00:00.000Z
-- PP-16 · RSVP emails, revocable invitation links and token sessions.
--
-- invitation_tokens: per-invitation links for guests without email. Only the
-- SHA-256 hash is stored; revoking sets revoked_at, never deletes the row.
--
-- rsvp_notifications: the last notified answer per invitation. The fingerprint
-- is the answer itself, so re-saving an unchanged answer sends nothing and a
-- real change sends exactly one guest confirmation + one couple notification.
--
-- sessions: rebuilt to allow invitation-link sessions (email IS NULL,
-- invitation_id set). Email sessions keep invitation_id NULL and resolve their
-- invitation through invitation_emails on every request, as before.

CREATE TABLE invitation_tokens (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  invitation_id INTEGER NOT NULL REFERENCES invitations(id) ON DELETE RESTRICT,
  token_hash    TEXT    NOT NULL UNIQUE,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  revoked_at    TEXT
);
CREATE INDEX idx_invitation_tokens_invitation ON invitation_tokens(invitation_id);

CREATE TABLE rsvp_notifications (
  invitation_id INTEGER PRIMARY KEY REFERENCES invitations(id) ON DELETE RESTRICT,
  fingerprint   TEXT    NOT NULL,
  kind          TEXT    NOT NULL CHECK (kind IN ('nueva', 'actualizada', 'cancelada')),
  sent_at       TEXT    NOT NULL
);

CREATE TABLE sessions_new (
  token_hash    TEXT    PRIMARY KEY,
  email         TEXT    COLLATE NOCASE,
  invitation_id INTEGER REFERENCES invitations(id) ON DELETE RESTRICT,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at    TEXT    NOT NULL,
  revoked_at    TEXT,
  CHECK (email IS NOT NULL OR invitation_id IS NOT NULL)
);
INSERT INTO sessions_new (token_hash, email, invitation_id, created_at, expires_at, revoked_at)
  SELECT token_hash, email, NULL, created_at, expires_at, revoked_at FROM sessions;
DROP TABLE sessions;
ALTER TABLE sessions_new RENAME TO sessions;
CREATE INDEX idx_sessions_email      ON sessions(email);
CREATE INDEX idx_sessions_expires    ON sessions(expires_at);
CREATE INDEX idx_sessions_invitation ON sessions(invitation_id);

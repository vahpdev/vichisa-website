-- Migration number: 0006 	 2026-12-28T00:00:00.000Z
-- Admin mail log: every invitation email or reminder the couple sends from
-- the panel (PP-48 follow-up).
--
--   kind = 'invitacion'   the first invitation. Sent once per invitation, so a
--                         second click of "Enviar invitaciones" only reaches
--                         new invitations (or ones whose send failed).
--   kind = 'recordatorio' a nudge for invitations still pending an RSVP. A
--                         reminder is allowed again after a 24h cooldown, so a
--                         double click cannot send twice but a later round can.
--
-- Rows are deleted when the email fails, so the next attempt retries it.

CREATE TABLE invitation_mail_log (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  invitation_id INTEGER NOT NULL REFERENCES invitations(id) ON DELETE RESTRICT,
  kind          TEXT    NOT NULL CHECK (kind IN ('invitacion', 'recordatorio')),
  sent_at       TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_invitation_mail_log_invitation ON invitation_mail_log(invitation_id, kind);

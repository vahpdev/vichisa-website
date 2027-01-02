-- Migration number: 0008 	 2027-01-02T00:00:00.000Z
-- PP-64 · access links in the invitation email.
--
-- invitation_tokens.source tells the admin panel where a link came from:
--   'email'  · minted automatically when the invitation email was sent
--   'manual' · created by hand in /admin/enlaces (guests without email)
--
-- The default is 'manual' so every link created before this migration keeps
-- working exactly as before.

ALTER TABLE invitation_tokens ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';

-- Migration number: 0007 	 2027-01-01T00:00:00.000Z
-- PP-58 · Admin invitee edits and deactivation take precedence over sheet sync.
--
-- manual_override: set to 1 when an admin edits the invitation from
-- /admin/invitados (label, seats, guests or emails) or reactivates it. Sync
-- skips manual_override groups both in upsertGroup and deactivateMissing.
--
-- admin_removed: set to 1 when an admin uses "Eliminar" in /admin (deactivation,
-- active = 0, never a physical DELETE). Cleared on reactivation. Together with
-- manual_override it guarantees a changed sheet can never reactivate a group
-- the couple removed from the panel.
--
-- Existing rows keep 0/0, so behaviour is unchanged until an admin edits or
-- removes someone from the panel.

ALTER TABLE invitations
  ADD COLUMN manual_override INTEGER NOT NULL DEFAULT 0 CHECK (manual_override IN (0, 1));

ALTER TABLE invitations
  ADD COLUMN admin_removed INTEGER NOT NULL DEFAULT 0 CHECK (admin_removed IN (0, 1));

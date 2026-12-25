-- Migration number: 0005 	 2026-12-24T00:00:00.000Z
-- PP-38 · Optional allergy and intolerance notes for each invitation's RSVP.
-- Nullable so existing RSVPs and manual inserts remain valid.

ALTER TABLE rsvps ADD COLUMN dietary_notes TEXT;

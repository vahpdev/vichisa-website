-- Migration number: 0003 	 2026-12-21T00:00:00.000Z
-- PP-12 · CSV import: the remaining sync_log columns.
--
-- sync_log already has id, run_at, rows, invitations and errors (0002). These
-- columns let an import run answer "what changed, from where, and who ran it"
-- and let the next run skip when the sheet has not changed:
--
--   source       where the CSV came from ("sheet" today; future: "upload").
--   filename     the CSV file/URL name, for traceability.
--   content_hash SHA-256 of the fetched CSV; an unchanged hash skips the run.
--   deactivated  how many invitations this run set active = 0.
--   actor        who triggered it ("cron" or an admin email).
--
-- All five are nullable so the existing fixture rows and any manual INSERT
-- that predates the import keep working.

ALTER TABLE sync_log ADD COLUMN source TEXT;
ALTER TABLE sync_log ADD COLUMN filename TEXT;
ALTER TABLE sync_log ADD COLUMN content_hash TEXT;
ALTER TABLE sync_log ADD COLUMN deactivated INTEGER;
ALTER TABLE sync_log ADD COLUMN actor TEXT;

-- The content-hash skip reads the most recent run; run_at is already indexed
-- (idx_sync_log_run_at), so no new index is needed.

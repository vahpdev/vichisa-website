# Backups, restore and retention (PP-19)

The D1 database is the only irreplaceable state: the guest list can be
re-imported from the sheet (PP-12), but **RSVP answers and attendee names live
only here**. Backups protect that. Dumps contain guest names, emails and RSVP
answers — treat them as private and keep them out of the repo (`backups/` is
git-ignored).

## Back up

```bash
npm run db:backup
```

Exports the **remote** database to `backups/vichisa-<UTC timestamp>.sql`
(requires `npx wrangler login`). Run it before any risky change (a migration, a
big import, a schema edit) and before the wedding. For an ad-hoc dump:

```bash
npx wrangler d1 export vichisa-db --remote --output backups/vichisa-manual.sql
```

## Restore

**Always rehearse into a scratch database first** — restoring over production is
a destructive, explicit step, not something to improvise.

1. **Create a scratch DB** and load the dump into it:
   ```bash
   npx wrangler d1 create vichisa-restore-check
   npx wrangler d1 execute vichisa-restore-check --remote --file backups/vichisa-<stamp>.sql
   ```
2. **Verify** — compare row counts against the dump and run the hardening checks
   (`scripts/db-verify.sh` pattern) on the scratch DB. Confirm `rsvps` and
   `attendees` match what you expect.
3. **Only then** restore over production, deliberately:
   ```bash
   npx wrangler d1 execute vichisa-db --remote --file backups/vichisa-<stamp>.sql
   ```
   This replays the dump's `CREATE`/`INSERT` statements over the live data. If
   you need a clean slate, delete the rows first (or drop/recreate) — restoring
   is additive, not a reset.
4. Delete the scratch DB when you're confident (`npx wrangler d1 delete
vichisa-restore-check`).

## Retention

**Backups (files).** Keep the last **10** dumps in `backups/` and prune older
ones by hand; before the wedding, copy the latest somewhere off-machine (an
encrypted drive or private cloud folder). These are the only copies of the RSVP
data outside D1, so don't leave the sole copy on one laptop.

**Data (in D1).** A retention cleanup runs on the same cron as the import
(every 6 hours), in `src/lib/retention.ts`:

| Table            | Policy                                                      |
| ---------------- | ----------------------------------------------------------- |
| `sessions`       | deleted once past the 30-day expiry (revoked included).     |
| `auth_codes`     | deleted once past the 10-minute expiry (single-use anyway). |
| `login_throttle` | windows older than 2 hours deleted (the window is 1 hour).  |
| `sync_log`       | only the most recent **200** rows kept.                     |

Live sessions, usable codes and current throttle windows are never touched. To
run it by hand, call `cleanupExpired(env.DB)` from a Worker context.

## QA checklist (pre-wedding / after any change)

- `npm run lint && npm run check && npm run format:check && npm run build`
- `npx vitest run` (full suite) and `npm run db:verify` (schema hardening).
- Optional accessibility scan: `npx playwright install chromium` once, then
  `npm run a11y` against a running preview. Note: the whole site sits behind the
  auth gate now, so without a session the scan only exercises `/login` and the
  404 page — it needs a session-aware pass to cover the guest pages.
- Live smoke test at `https://vichisa.com`:
  - Admin login (code by email) → `/admin` loads, Confirmaciones matches reality.
  - **Sincronizar ahora** re-imports the sheet (or reports "no ha cambiado").
  - A guest can log in, submit and edit an RSVP; it shows in the panel and the
    **Descargar CSV** export.
  - `https://vichisa.com` (apex) serves the site. `www.vichisa.com` has no DNS
    record on purpose; see `docs/deployment.md` section 2.
- `npm run db:backup` after the final pre-wedding import, stored safely.

# Database (D1)

The site stores invitations, RSVPs and login state in a single Cloudflare D1
(SQLite) database. The database name is `vichisa-db` and the Worker sees it
through the `DB` binding (`env.DB`).

- Database id: `f5cb10c7-a29c-4fa9-9347-135834911c4e` (in `wrangler.jsonc`)
- Bindings are not secrets: nothing about D1 belongs in `.dev.vars`.
- `--local` and `--remote` are two separate databases. Local data lives in
  `.wrangler/state/v3/d1/` and is disposable; remote is the real database.

## Schema

| Table                 | Columns                                                                                                            | Notes                                                                                                                                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invitations`         | `id`, `label`, `max_seats`, `active`, `updated_at`, `source_key`, `manual_override`, `admin_removed`               | One row per group. `active = 0` means deactivated (never deleted). `source_key` is the stable CSV key (nullable, unique when set). `manual_override = 1` = edited in `/admin`; `admin_removed = 1` = removed from `/admin` (migration `0007`, PP-58). |
| `invitation_emails`   | `email` (PK), `invitation_id`                                                                                      | One email belongs to exactly one invitation.                                                                                                                                                                                                          |
| `guests`              | `id`, `invitation_id`, `name`, `is_primary`                                                                        | Guest names derived from the CSV. At most one primary per invitation.                                                                                                                                                                                 |
| `rsvps`               | `invitation_id` (PK), `attending`, `dietary_notes`, `drinks`, `song`, `message`, `updated_at`                      | The PK enforces **one RSVP per invitation**. No row = pending. `dietary_notes` stores optional allergy/intolerance information.                                                                                                                       |
| `attendees`           | `id`, `invitation_id`, `name`, `allergies`, `intolerances`, `diet`                                                 | Who actually comes; replaced on every RSVP edit.                                                                                                                                                                                                      |
| `auth_codes`          | `email` (PK), `code_hmac`, `expires_at`, `attempts`, `consumed_at`                                                 | One active code per email. Single use via `consumed_at`.                                                                                                                                                                                              |
| `login_throttle`      | `key` (PK), `window_start`, `count`                                                                                | `key` is `email:…` or `ip:…`.                                                                                                                                                                                                                         |
| `sync_log`            | `id` (PK), `run_at`, `rows`, `invitations`, `errors`, `source`, `filename`, `content_hash`, `deactivated`, `actor` | One row per import run. `errors` is `NULL` or a JSON array. `content_hash` lets the next run skip an unchanged sheet. The five PP-12 columns are nullable so pre-import rows keep working.                                                            |
| `sessions`            | `token_hash` (PK), `email`, `invitation_id`, `created_at`, `expires_at`, `revoked_at`                              | Opaque cookie token; only its SHA-256 hash is stored. Email sessions keep `invitation_id` NULL; invitation-link sessions have `email` NULL and `invitation_id` set.                                                                                   |
| `invitation_tokens`   | `id`, `invitation_id`, `token_hash`, `created_at`, `revoked_at`, `source`                                          | PP-16 revocable links; PP-64 sends them in the invitation email so a guest enters with one click. Only the SHA-256 hash is stored. `source` is `email` (sent with an invitation) or `manual` (created in the panel).                                  |
| `rsvp_notifications`  | `invitation_id` (PK), `fingerprint`, `kind`, `sent_at`                                                             | PP-16 idempotency: the last answer emailed per invitation.                                                                                                                                                                                            |
| `invitation_mail_log` | `id` (PK), `invitation_id`, `kind`, `sent_at`                                                                      | Every invitation (`invitacion`) or reminder (`recordatorio`) sent from the panel. Drives once-only default invitations (explicit resends append more rows), the 24h reminder cooldown and failure rollback by row `id`.                               |

Conventions:

- Timestamps are `TEXT` ISO-8601 in UTC (`2027-02-01T10:00:00.000Z`). Format for
  display, compare as strings, never rely on the server timezone.
- Booleans are `INTEGER` `0`/`1` with `CHECK` constraints.
- Emails are stored trimmed and lowercase; email columns use `COLLATE NOCASE`.
- Foreign keys are always enforced by D1 (no `PRAGMA` needed, and `PRAGMA` is
  not allowed in migrations). Child rows use `ON DELETE RESTRICT`: a DELETE on
  an invitation with RSVPs, guests, attendees or emails **fails**. Removing a
  sheet row or an invitee from `/admin` means `active = 0`, never `DELETE`.
- `updated_at` is refreshed by an `AFTER UPDATE` trigger unless the writer sets
  it explicitly in the same statement.
- `auth_codes` is single-use through `consumed_at`, so verification must be one
  atomic statement (see below) and treat "0 rows changed" as a failed attempt.
- Indexes exist for reverse lookups by `invitation_id`, sync timestamps, and
  session expiry.

## Migrations

Files live in `migrations/` and are applied in filename order. Never edit or
rename a migration that has run anywhere: D1 records applied filenames in
`d1_migrations` and will not re-run them. Add a new numbered file instead.

```bash
npm run db:list                     # applied/pending, local
npm run db:migrate:local            # apply pending migrations locally
npm run db:migrate:remote           # apply pending migrations to production
npm run db:seed:local               # load fixtures/edge-cases.sql
npm run db:reset:local              # wipe local state, migrate and seed
npm run db:verify                   # hardening + constraint checks (sqlite3)
npm run db:query:local -- "SELECT * FROM invitations"
```

Creating a migration:

```bash
npx wrangler d1 migrations create vichisa-db <name>
```

## Fixtures

`fixtures/edge-cases.sql` is **synthetic data only** — real guests never enter
the repository or the fixtures. It is loaded with `npm run db:seed:local` and
covers:

- 1-seat, 2-seat and 4-seat invitations, including two emails for one group.
- An invitation with no email and no guests (incomplete CSV row).
- An inactive invitation that still has an RSVP (import deactivation must not
  delete answers).
- An "attending" RSVP with fewer attendees than seats and a "not attending"
  RSVP with zero attendees.
- Accented, quoted and emoji names plus every diet field.
- Fresh, expired and already consumed auth codes, both throttle keys, a clean
  and a partial sync.

Expected counts after seeding locally:

| Table               | Rows |
| ------------------- | ---- |
| `invitations`       | 7    |
| `invitation_emails` | 4    |
| `guests`            | 9    |
| `rsvps`             | 5    |
| `attendees`         | 7    |
| `auth_codes`        | 3    |
| `login_throttle`    | 2    |
| `sync_log`          | 2    |
| `sessions`          | 0    |

The remote database must stay empty until the CSV import (PP-12) runs. Do not
seed it.

## Auth contracts (PP-13 / PP-14)

- **Verifying a code** is one atomic statement; `consumed_at` makes it
  single-use:
  ```sql
  UPDATE auth_codes
     SET consumed_at = :now, attempts = attempts + 1
   WHERE email = :email AND code_hmac = :hmac
     AND consumed_at IS NULL AND expires_at > :now;
  ```
  If `meta.changes !== 1`, the attempt failed (expired, wrong or replayed).
  Compare the HMAC in constant time and always return the same response shape.
- **Sessions** store only `sha256(token)`. The cookie is
  `HttpOnly; Secure; SameSite=Lax` and holds the raw token. On every gated
  request, look up the hash with `revoked_at IS NULL AND expires_at > :now`,
  then resolve the invitation through `invitation_emails` and require
  `invitations.active = 1`. This is what makes logout and revocation real.
- **Cleanup** can delete `sessions WHERE expires_at < :now` and
  `auth_codes WHERE expires_at < :now` on a cron; no PII is needed to keep.

### Implemented in PP-13 / PP-14

- Endpoints: `POST /api/auth/request`, `POST /api/auth/verify`,
  `POST /api/auth/logout`. All three are native form POSTs; the first two always
  redirect to the same `/login` state so the guest list cannot be enumerated.
- Codes are HMAC-SHA256 over `email:expires_at:code` with `SESSION_SECRET`
  (required, ≥32 chars), compared in constant time. Five wrong submissions kill
  the code (`attempts`), and requesting a new code resets the counter.
- Throttling is 5/hour per `email:` key and 20/hour per `ip:` key in
  `login_throttle`, counted for every request, known address or not.
- The cookie is `vichisa_session`, `HttpOnly; SameSite=Lax; Path=/`, 30 days,
  plus `Secure` whenever the request is HTTPS (so local HTTP dev still works).
- **Admin bypass:** an `ADMIN_EMAILS` address may request a code and hold a
  session without being a guest, otherwise the couple could lock themselves
  out. Guests still need `invitations.active = 1`.
- The middleware fails closed: a D1 error while resolving a session returns 500
  instead of anonymous access, and HTML/JSON responses are `Cache-Control:
no-store`.

## RSVP (PP-15)

One response per invitation (`rsvps.invitation_id` is the PK), editable until
the deadline in `src/config.ts` (`RSVP_DEADLINE`).

- The form asks **attending (sí/no)** and, on "sí", **who is coming** (a
  checklist of the invitation's `guests`, pre-filled from the CSV import) plus
  optional allergy/intolerance notes. Drinks, song and message are not asked,
  so `rsvps.drinks`/`song`/`message` stay NULL.
- Saving upserts `rsvps.attending` and `rsvps.dietary_notes`, and replaces
  `attendees` (one row per confirmed name). A "no" clears both the attendee
  list and dietary notes.
- `POST /api/rsvp` resolves the invitation from the session (an admin without
  an invitation gets `error=invitacion`), enforces the deadline server-side
  (`error=cerrado`), requires at least one name on "sí" (`error=nadie`), rejects
  more names than `max_seats` (`error=plazas`), and caps dietary notes at 2,000
  characters (`error=alimentacion`). It redirects back to `/rsvp?guardado=1`
  (or `?error=…`), so the flow works without JavaScript; `GET /rsvp`
  server-renders the pre-filled form.

## RSVP emails, edits and invitation links (PP-16)

- **One write path.** `submitRsvp` (`src/lib/rsvp-submit.ts`) validates and saves
  for both `POST /api/rsvp` (guest) and `POST /admin/rsvp` (the couple answering
  on someone's behalf). Deadline, empty-selection, seat-limit and dietary-note
  rules cannot drift between them. Edits still replace `attendees`; no duplicates.
- **Notifications.** After a save, `notifyRsvpChange` compares the previous and
  new answers, including dietary notes. A real change emails the invitation's
  addresses (if any) and the couple (`ADMIN_EMAILS`): `nueva`, `actualizada` or
  `cancelada`. Re-saving an identical answer sends nothing. Dietary notes appear
  only in the couple's email, not the guest confirmation.
- **Idempotency.** `rsvp_notifications` stores the last notified fingerprint per
  invitation and is claimed with a conditional upsert before sending, so a
  repeated or concurrent submission cannot duplicate emails. Delivery is
  best-effort: a Resend failure is logged and never rolls back the RSVP.
- **Invitation links.** `/admin/enlaces` creates and revokes per-invitation
  tokens for guests without email. `GET /invitacion?token=…` is public and
  exchanges a live token on an active invitation for a normal session cookie
  (`sessions.email` NULL, `sessions.invitation_id` set). Revoking a token also
  revokes the sessions it minted; email-login sessions are untouched.

## Admin mail: invitations and reminders

The panel (`GET /admin`) lists invitees in a height-bounded, searchable and
filterable list; search and filters are client-side (`src/lib/invitee-filter.ts`)
and never touch the database.

Every row has a checkbox and a **Seleccionar todos** toggle (which selects the
rows currently visible under the search and filters). The action buttons are
disabled until at least one invitation is selected, and the server also
refuses an empty selection.

- **Enviar invitaciones** sends `invitationEmail` to the selected, active
  invitations that have at least one email and no `invitacion` row in
  `invitation_mail_log`. A second attempt only reaches unsent (or failed)
  selections.
- **Reenviar invitaciones** (PP-59) sends `invitationEmail` to every selected,
  active invitation with an email — even those already logged as invited or
  with an RSVP answer (pending, Sí or No). Only missing-email and inactive
  groups are skipped. `planInvitationMails` and `sendInvitationMails` take a
  trailing `{ resend: true }` options argument that bypasses only the
  `invitacion` `lastSent` skip (reminder cooldown/answered rules ignore it).
  It posts `preparar-reenvio-invitaciones` / `enviar-reenvio-invitaciones`
  (button label «Confirmar reenvío», explicit warning that already-invited
  guests receive it again). Each successful resend appends a new `kind =
'invitacion'` log row, so `MAX(sent_at)` moves forward and the regular
  «Enviar invitaciones» button still skips that group afterwards. On provider
  failure only the newly inserted `logId` is deleted; earlier history stays.
  Result URLs carry `reenvio=1` so the notice reads «Se han reenviado N
  invitaciones.». No schema change: `invitation_mail_log` has no unique
  constraint on `(invitation_id, kind)`.
- **Enviar recordatorios** sends `reminderEmail` only to the selected
  invitations whose RSVP is still pending (`attending IS NULL`), have an
  email, and have no `recordatorio` row from the last 24 hours
  (`REMINDER_COOLDOWN_MS`).
- All three buttons POST `invitation` ids to `/admin` behind the same-origin guard
  (`preparar-*` actions render the confirmation and `enviar-*` perform the
  send), are refused with an empty selection or once the RSVP deadline has
  passed, and confirm with the invitation and address counts of that
  selection.
- **Shared email layout & invitation artwork (PP-59 / PP-63 / PP-64):** all five
  templates in `src/lib/email/templates.ts` (`invitationEmail`, `reminderEmail`,
  `loginCodeEmail`, `rsvpGuestEmail`, `rsvpCoupleEmail`) render through the same
  `mailFrame` helper: dark olive frame (`#1b2b04`), cream card (`#f3f1e5`,
  `max-width: 600px`), serif heading/italic subtitle, hairline dividers
  (`#d9d7cb`) and wide dark olive CTA button (`#1b2b03`). Copy is Spanish in a
  neutral Latin American / Venezuelan register (`ustedes`, tuteo, no `vosotros`).
  The same register is used by the guest-facing RSVP block in
  `src/components/SinglePage.astro` and by the couple's guide in
  `docs/guia-novios.md`; `tests/email-templates.test.ts` and
  `tests/guia-novios.test.ts` guard against the peninsular forms returning.
  Only `invitationEmail` includes the card image, a lossless `jpegtran` block
  crop (`public/img/invitacion-2027-crop.jpg`, `912×1312` at offset `+144+64` —
  pure JPEG coefficient copy with no re-encoding, ~166 KB vs ~211 KB) served at a
  fresh URL (`https://vichisa.com/img/invitacion-2027-crop.jpg`). Cropping away
  excess outer background margin makes the inner paper invite fill ~89% of image
  width instead of ~67% (~31% larger on screen at the same display width, at
  native pixel sharpness). Invitation body text is limited to Vicente's exact
  lines: `¡Nos casamos!`, the italic invitation sentence, escaped
  `Invitación: ${escapeHtml(label)}`, the `Confirmar asistencia` button (linking
  to the per-guest `accessUrl`), the deadline sentence with the `vichisa.com/login`
  fallback (`href` to `https://vichisa.com/login`) and `¿Preguntas? Escríbannos a
boda@vichisa.com` (no outer header/footer text, no date/venue blocks, no
  `¡Los esperamos!`). Older image URLs (`/img/invitacion.jpg` and
  `/img/invitacion-2027.jpg`) stay on the server unchanged for previously
  delivered emails.
- **Gmail dark-mode opt-out (PP-62):** Gmail iOS dark mode does full luminance
  inversion (turns light cream dark _and_ dark olive backgrounds/buttons pale
  green). Every template therefore ships `<meta name="color-scheme"
content="light only">` and `<meta name="supported-color-schemes"
content="light only">` (exact lowercase values per Google's 2026 spec for
  Google accounts) plus `:root { color-scheme: only light; }`, matching `bgcolor`
  attributes and `-webkit-text-size-adjust:100%`.
- Sends go through Resend's `/emails/batch` endpoint (100 emails per request).
  Each log row is claimed before the request; a rejected batch deletes only
  those rows, so the next attempt retries the failed invitations and never
  duplicates the ones already accepted.
- Invitations without an email are skipped (the page reports how many); those
  guests use an invitation link (`/admin/enlaces`).

## Constraints to check by hand

`npm run db:verify` runs all of these against a copy of the seeded database
(requires the `sqlite3` CLI) and exits non-zero on failure.

Each of these must fail after seeding locally:

```bash
# One RSVP per invitation -> UNIQUE constraint failed: rsvps.invitation_id
npm run db:query:local -- "INSERT INTO rsvps (invitation_id, attending) VALUES (1, 0)"

# No orphans -> FOREIGN KEY constraint failed
npm run db:query:local -- "INSERT INTO attendees (invitation_id, name) VALUES (999, 'Fantasma')"

# One invitation per email -> UNIQUE constraint failed: invitation_emails.email
npm run db:query:local -- "INSERT INTO invitation_emails (email, invitation_id) VALUES ('ana@example.com', 2)"

# Boolean guard -> CHECK constraint failed
npm run db:query:local -- "INSERT INTO invitations (label, active) VALUES ('Mala', 5)"

# Removing an invitation with data is blocked -> FOREIGN KEY constraint failed
npm run db:query:local -- "DELETE FROM invitations WHERE id = 4"

# Only one primary guest -> UNIQUE constraint failed: guests.invitation_id
npm run db:query:local -- "INSERT INTO guests (invitation_id, name, is_primary) VALUES (1, 'Dos', 1)"

# Stable CSV key is unique -> UNIQUE constraint failed: invitations.source_key
npm run db:query:local -- "INSERT INTO invitations (label, source_key) VALUES ('Duplicada', 'grupo:ana-sola')"

# A consumed code cannot be consumed twice -> changes() = 0
npm run db:query:local -- "UPDATE auth_codes SET consumed_at = '2027-01-01T00:00:00.000Z' WHERE email = 'ana@example.com' AND consumed_at IS NULL AND expires_at > '2027-01-01T00:00:00.000Z'"
```

`npm run db:reset:local` after the checks, so the fixtures are clean again.

## Backups

Run `npm run db:backup` to export the remote database to a timestamped,
git-ignored file in `backups/`. Do this before risky changes and before the
wedding. The full backup/restore runbook and the retention policy (backup files

- the cron data cleanup) are in **`docs/backup-restore.md`**.

## CSV import (PP-12)

The CSV import lives in `src/lib/sync/` and reconciles the database with the
published Google Sheet (`SHEET_CSV_URL`). It runs two ways: the admin
"Sincronizar ahora" button (`POST /admin/sync`, actor = the admin email) and a
Cloudflare Cron Trigger (`scheduled` in `src/worker.ts`, actor = `cron`,
wired as `main` in `wrangler.jsonc`).

Sheet shape — one row per guest; rows sharing an `ID` form one group, first row
is the primary guest:

```
ID,Invitado,Correo,Plazas
3,María Núñez,mar@example.com,4
3,Pedro Núñez,,4
```

Behaviour:

- `ID` → `invitations.source_key`, `Invitado` → `guests.name` and the group
  `label` (first row), `Correo` → `invitation_emails.email`, `Plazas` →
  `max_seats` (first row's value; a mismatch is flagged).
- Matching is by `source_key`; guests and emails are replaced to mirror the
  sheet. Re-running on an unchanged sheet is a no-op (`content_hash`) and
  writes no `sync_log` row.
- A group that vanishes from the sheet is deactivated (`active = 0`), never
  deleted, so its RSVPs survive. Manual invitations (NULL `source_key`) are
  never touched.
- **Panel wins over the sheet (PP-58):** `upsertGroup` skips any group with
  `manual_override = 1` or `admin_removed = 1` (so sheet changes never overwrite
  a panel-edited group and never reactivate a group removed from the panel).
  `deactivateMissing` also skips `manual_override = 1`, so a panel-managed group
  stays active even if it is not in the sheet. `sync_log.invitations` and
  `SyncSummary.invitations` count only the groups actually upserted.
- Row problems (missing ID/name, invalid email, mismatched Plazas) go into
  `sync_log.errors` and never abort the run.
- Each run writes one `sync_log` row (`source`, `filename`, `content_hash`,
  `deactivated`, `actor` were added in migration `0003`).

## Admin invitee edits and removal (PP-58)

- **Edit** (`src/pages/admin/invitados.astro`, logic in
  `src/lib/admin-invitees.ts`): `GET /admin/invitados?id=…` renders the form,
  `POST /admin/invitados` (`action=save`) validates against current DB state and
  applies everything in one atomic `db.batch`. Middleware gates `/admin/*` to
  `ADMIN_EMAILS`, and handlers check `isSameOriginRequest` and redirect `303`
  with `?guardado=1` or `?error=…` (works without JavaScript).
- Fields: `label` (1–160 chars), `max_seats` (1–999 and ≥ current confirmed
  attendees), `guests` (explicit `guests.id` keys so renames are unambiguous,
  one `is_primary`, remove/add rows) and `invitation_emails` (0 or more,
  normalized lowercase, `isValidEmail`, unique across other invitations).
- RSVP consistency: renames of existing members update matching `attendees`
  names; removed members also leave `attendees`; added members are not added to
  `attendees` (headcount only changes through RSVPs). An `attending = 1` RSVP
  cannot drop to 0 `attendees` (`error=nadie`). `rsvps` rows and notification
  fingerprints are not written, so metadata edits send no RSVP emails.
- Emails removed or replaced are also removed from `invitation_emails`; their
  `sessions` are revoked (`revoked_at`) and their `auth_codes` deleted in the
  same batch, and `resolveSession` already re-checks `invitation_emails` on
  every request.
- **Remove = deactivate** (`active = 0`), never physical DELETE. Two-step:
  `GET /admin?baja=<id>` renders the confirmation card; `POST /admin` with
  `action=confirmar-baja` sets `active = 0, admin_removed = 1, manual_override = 1`
  and redirects `303` to `/admin?eliminado=1`. Access stops on the next request
  because sessions, links, `/admin/rsvp`, `/admin/enlaces`, mail planning and the
  CSV/list overview all check `active = 1`. Deactivation and reactivation POSTs
  bypass mail selection and RSVP deadline checks.
- **Reactivate:** `POST /admin` with `action=reactivar` sets
  `active = 1, admin_removed = 0, manual_override = 1` (so the sheet neither
  overwrites it nor deactivates it). Available from `/admin?eliminados=1`
  (outside the mail checkbox form and excluded from active stats) and from
  `/admin/invitados?id=…`.

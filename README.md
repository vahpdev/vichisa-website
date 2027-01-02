# vichisa.com

Private wedding website for **Isabel y Vicente** — 9 July 2027, Vigo.

The site is invite-only: only email addresses registered in the guest list can
sign in. Guests confirm attendance and dietary needs through the site, and the
couple manages every response from a private admin panel. The site is in
Spanish.

## The page

The site is **one scrolling page**: the background changes colour as you go
down, the menu jumps to a section and a seaweed marks the progress. Each
section carries its own palette with `data-palette`.

The paths that existed before still answer — `/boda` serves the whole page
and opens on La boda — so the links that were sent out keep working.

| Section      | Content                                       |
| ------------ | --------------------------------------------- |
| `#inicio`    | Save-the-date, countdown, RSVP CTA            |
| `#boda`      | Ceremony, celebration, timeline and maps      |
| `#rsvp`      | Attendance confirmation                       |
| `#dresscode` | What to wear                                  |
| `#preguntas` | Frequently asked questions                    |
| `#viaje`     | Airports, trains, hotels and the special rate |
| `#belleza`   | Hair and makeup                               |
| `#vigo`      | Plans, beaches and restaurants                |
| `#regalo`    | Gift details                                  |

Three routes are not sections: `/login` (email + 6-digit code, the fallback when
the access link does not work), `/invitacion` (exchanges an access link for a
session) and `/admin` (private panel for the couple).

## Stack

Astro 7 on Cloudflare Workers (SSR), D1 for data, Resend for email, Turnstile
on login. Spanish only, no analytics. Bindings are read from
`cloudflare:workers` (Astro 6 removed `Astro.locals.runtime.env`).

## Repository

- `reference/` — original design prototype
- `assets/` — logos and save-the-date
- `src/` — Astro application

## Database (D1)

Invitations and RSVPs live in D1 (`vichisa-db`, exposed as the `DB` binding).
The schema and migrations are documented in [`docs/database.md`](docs/database.md).

```bash
npm run db:migrate:local   # apply migrations to the local database
npm run db:seed:local      # load synthetic edge-case fixtures
npm run db:reset:local     # wipe local state, migrate and seed
```

The local database is separate from production; never seed the remote one.

## Auth (PP-13 / PP-14 / PP-64)

Every route except `/login`, `/invitacion`, `/api/auth/*` and the static
assets requires a session; the middleware in `src/middleware.ts` redirects
anonymous visitors to `/login?next=…` and answers `401` to API/fetch calls.
`/admin` additionally requires an `ADMIN_EMAILS` address and returns `403`
otherwise.

Guests normally enter with **one click**: the invitation email carries an
access link (`/invitacion?token=…`) that exchanges for a session and lands them
on Inicio with their invitation attached. Only the SHA-256 hash of the token is
stored, a deactivated invitation stops resolving it, and revoking a link kills
the sessions it minted. Each send mints a fresh token, so an older email keeps
working and every link can be revoked on its own from `/admin/enlaces`.

The 6-digit code by email is the **fallback** for when the link does not work:
the guest types their email on `/login`, gets a code by email (10 minutes,
single use, five attempts, throttled to 5/hour per email and 20/hour per IP),
and the login screen then asks only for the code. The session cookie is opaque
and only its SHA-256 hash is stored, so logout and deactivating an
invitation both revoke access. `docs/database.md` has the SQL contracts.

```bash
cp .dev.vars.example .dev.vars   # then fill in SESSION_SECRET
npm run dev
```

Local development conveniences (never active in a production build):

- Empty `TURNSTILE_SECRET` skips the widget verification; Cloudflare's test key
  pair is documented in `.dev.vars.example` if you want the real widget.
- Empty `RESEND_API_KEY` prints the login code to `npx astro dev logs` instead
  of sending email, so the whole flow works without any external account.

Admins receive a code even when they are not on the guest list. Fixtures give
you `ana@example.com` (guest) and `admin1@example.com` (admin, if listed in
`ADMIN_EMAILS`) to try both paths.

## Tests

`npm test` builds the site and runs the suite inside workerd (Miniflare) against
the real Worker, the real middleware and a migrated local D1. Turnstile and
Resend are stubbed in `tests/helpers.ts`; no network or secrets are needed.

```bash
npm test            # build + the full suite
npm run test:watch  # rebuild manually after changing src/
```

Coverage: identical responses for known/unknown addresses, code expiry,
single-use and attempt limits, replay, safe `next`, session revocation,
deactivation, the admin gate and the security headers.

## Handover

[`docs/guia-novios.md`](docs/guia-novios.md) is the non-technical guide for the
couple: how to sync the guest sheet, read and export the RSVPs, answer on
someone's behalf, resend a login code, use invitation links and publish a text
change. `docs/deployment.md` holds the production runbook and
[`docs/database.md`](docs/database.md) the schema and SQL contracts.

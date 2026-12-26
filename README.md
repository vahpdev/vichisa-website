# vichisa.com

Private wedding website for **Isabel y Vicente** — 9 July 2027, Vigo.

The site is invite-only: only email addresses registered in the guest list can
sign in. Guests confirm attendance and dietary needs through the site, and the
couple manages every response from a private admin panel. The site is in
Spanish.

## Pages

| Route      | Content                                       |
| ---------- | --------------------------------------------- |
| `/`        | Home — save-the-date, countdown, RSVP CTA     |
| `/boda`    | Ceremony, celebration, timeline and maps      |
| `/rsvp`    | Attendance confirmation                       |
| `/viaje`   | Airports, trains, hotels and the special rate |
| `/belleza` | Hair and makeup                               |
| `/vigo`    | Plans, beaches and restaurants                |
| `/regalo`  | Gift details                                  |
| `/faq`     | Frequently asked questions                    |
| `/login`   | Email + 6-digit code                          |
| `/admin`   | Private panel for the couple                  |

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

## Auth (PP-13 / PP-14)

Every route except `/login`, `/api/auth/*` and the static assets requires a
session; the middleware in `src/middleware.ts` redirects anonymous visitors to
`/login?next=…` and answers `401` to API/fetch calls. `/admin` additionally
requires an `ADMIN_EMAILS` address and returns `403` otherwise.

Login is a 6-digit code emailed through Resend (10 minutes, single use, five
attempts, throttled to 5/hour per email and 20/hour per IP). The session cookie
is opaque and only its SHA-256 hash is stored, so logout and deactivating an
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

## Accessibility

Both scans need a running server (`npm run preview` or `wrangler dev`) and use
axe over the WCAG 2.1 A/AA tags; they fail on any serious or critical
violation.

```bash
npm run a11y        # the public routes
npm run a11y:auth   # the pages behind the session gate
```

`scripts/a11y-scan.js` covers the public routes, but every guest page
redirects to `/login`, so the RSVP form was never actually audited.
`scripts/a11y-scan-auth.js` seeds a known login code in the **local** D1 and
logs in through the real flow, so the guest pages, the admin panel and the
manual RSVP form are checked too.

## Handover

[`docs/guia-novios.md`](docs/guia-novios.md) is the non-technical guide for the
couple: how to sync the guest sheet, read and export the RSVPs, answer on
someone's behalf, resend a login code, use invitation links and publish a text
change. `docs/deployment.md` holds the production runbook and
[`docs/database.md`](docs/database.md) the schema and SQL contracts.

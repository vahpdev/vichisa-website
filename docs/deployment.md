# Deploying to production (PP-18)

The Cloudflare **Workers Builds** git integration deploys to production on every
merge to `main`, so the latest code is already live on the worker's
`workers.dev` URL. Going fully live at **vichisa.com** is four things: secrets,
custom domain, the remote migration, and the guest import.

Prerequisites (one time):

- `npx wrangler login` — needed for `wrangler secret` and `db:migrate:remote`.
- vichisa.com is a zone on this Cloudflare account (it is).
- Resend: `vichisa.com` verified and `boda@vichisa.com` an allowed sender (done).
- Turnstile widget for vichisa.com, both keys in hand (done).

## 1. Set the secrets

```bash
npm run deploy:secrets
```

Interactive: generates `SESSION_SECRET`, then prompts for `ADMIN_EMAILS`,
`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`, `RESEND_API_KEY`, `SHEET_CSV_URL` and
`EMAIL_FROM` (default provided), and uploads them in one `wrangler secret bulk`
call. Nothing is committed. Run it any time to rotate a value.

| Var                  | Kind         | Notes                                                     |
| -------------------- | ------------ | --------------------------------------------------------- |
| `SESSION_SECRET`     | generated    | `openssl rand -base64 48`; fails closed if missing/short. |
| `ADMIN_EMAILS`       | you          | Comma-separated; these log in even off the guest list.    |
| `TURNSTILE_SECRET`   | Turnstile    | Server-side `siteverify` only.                            |
| `TURNSTILE_SITE_KEY` | Turnstile    | Public by design (rendered on `/login`).                  |
| `RESEND_API_KEY`     | Resend       | `re_…`.                                                   |
| `SHEET_CSV_URL`      | Google Sheet | Published-CSV guest list (PP-12).                         |
| `EMAIL_FROM`         | default      | `Isabel y Vicente <boda@vichisa.com>`.                    |

All seven are stored as Worker **secrets** (kept out of git; the guest-list URL
stays private). The code reads them identically from `env`.

## 2. Deploy + attach the domain

Merging to `main` deploys and, because `wrangler.jsonc` declares the
`vichisa.com` custom domain, attaches it. Set the secrets **before** merging so
the site works on first deploy.

`www.vichisa.com` is **not** served and has **no DNS record** (NXDOMAIN). It is
deliberately not listed in `wrangler.jsonc`: attaching it as a serving custom
domain made the deploy fail (error 100117, existing DNS records). If the `www`
variant is ever wanted, it needs a DNS record plus a Redirect Rule to the apex,
configured in the Cloudflare dashboard — not a Worker route.

```bash
git push   # then merge the PR on GitHub, or:
npm run deploy   # manual alternative: astro build && wrangler deploy
```

## 3. Apply the remote migration

The remote D1 stays empty until now. Apply the schema (0001–0008):

```bash
npm run db:migrate:remote
```

> [!IMPORTANT]
> Apply the migration **before** merging the code that reads it. PP-64's
> `0008_invitation_token_source.sql` adds `invitation_tokens.source`, and the
> admin links page selects that column.

## 4. Import the guest list

With `SHEET_CSV_URL` set and the schema in place, run the import. Either log in
at `https://vichisa.com/login` with an `ADMIN_EMAILS` address and press
**Sincronizar ahora** in `/admin`, or wait for the 6-hourly cron. Guests can
then log in and RSVP.

## 5. Verify

- [ ] `https://vichisa.com/login` renders the Turnstile widget (CSP allows it).
- [ ] Admin login: code arrives by email (Resend), verify → `/admin` loads.
- [ ] **Sincronizar ahora** imports the sheet; `/admin` shows the Confirmaciones
      panel with the right headcount.
- [ ] A guest email from the sheet can log in and submit an RSVP; it appears in
      the panel and in the **Descargar CSV** export.
- [ ] That RSVP emails the guest a confirmation and the couple a notification;
      editing and cancelling each send exactly one more (PP-16).
- [ ] **Responder por un invitado** saves an answer on someone's behalf with the
      same seat-limit validation, and **Enlaces de invitación** logs in a guest
      without email; a revoked link stops working (PP-16).
- [ ] **Enviar invitaciones** sends an invitation email whose button carries an
      access link; clicking it lands the guest on Inicio with their invitation
      attached, and no code is needed (PP-64).
- [ ] A second sync on an unchanged sheet reports "no ha cambiado" (content-hash
      skip).
- [ ] `https://vichisa.com` serves the site and `https://www.vichisa.com` does
      resolve to anything (it is NXDOMAIN by design; only the apex is served).

## Security checklist (the "revisión de seguridad")

Already enforced in code — confirm at verify time:

- **Default-deny gate:** every route except `/login`, the auth endpoints and
  static assets requires a session; `/admin/*` additionally requires
  `ADMIN_EMAILS` (403 otherwise).
- **Auth:** 6-digit codes, HMAC-SHA256 (`SESSION_SECRET`), single-use, 10-min
  expiry, 5-attempt cap, per-email + per-IP throttling, anti-enumeration
  responses, Turnstile on `/login`.
- **Sessions:** opaque token, only `sha256` stored, `HttpOnly; SameSite=Lax;
Secure` (on HTTPS), revocation on logout, re-validated against
  `invitations.active` every request.
- **Headers:** strict CSP (self-hosted assets; Turnstile origin only on
  `/login`), HSTS, `nosniff`, `X-Frame-Options: DENY`, `no-store` on HTML/JSON,
  `noindex`.
- **CSRF:** cookie-authenticated POSTs check `Origin`/`Sec-Fetch-Site`.
- **Data:** `ON DELETE RESTRICT` everywhere; the import deactivates instead of
  deleting; secrets never committed (`.dev.vars` is git-ignored).

## Rollback

The git integration keeps every deployment; redeploy a previous build from the
Cloudflare dashboard (Workers → vichisa-worker → Deployments). The database is
untouched by a code rollback — back it up first (see `docs/database.md` →
Backups) before any risky change.

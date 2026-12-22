/// <reference types="astro/client" />
/// <reference types="@cloudflare/workers-types" />

/**
 * Worker bindings. `DB` comes from `wrangler.jsonc`; the rest are secrets read
 * from `.dev.vars` locally and from `wrangler secret put` in production.
 *
 * `Cloudflare.Env` is the augmentation point workers-types and the Vitest
 * integration both read; the global `Env` alias keeps app code short.
 *
 * Astro 6+ exposes the bindings through `cloudflare:workers` (see src/lib/env.ts).
 */
type Env = Cloudflare.Env;

declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    /** HMAC key for login codes. Required, at least 32 characters. */
    SESSION_SECRET: string;
    /** Comma-separated couple emails allowed into /admin. */
    ADMIN_EMAILS?: string;
    TURNSTILE_SECRET?: string;
    /** Public by design: it is rendered into the /login markup. */
    TURNSTILE_SITE_KEY?: string;
    RESEND_API_KEY?: string;
    /** Optional override, defaults to "Isabel y Vicente <boda@vichisa.com>". */
    EMAIL_FROM?: string;
    /** Published Google Sheet CSV the PP-12 import syncs invitations from. */
    SHEET_CSV_URL?: string;
  }
}

declare namespace App {
  interface Locals {
    /** Resolved on every request by `src/middleware.ts`; null when anonymous. */
    session: import("./lib/auth/session").SessionUser | null;
  }
}

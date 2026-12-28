import { env, SELF } from "cloudflare:test";

import { hmacCode } from "../src/lib/auth/codes";

export const GUEST = "ana@example.com";
export const ADMIN = "admin1@example.com";
export const CODE = "123456";

export interface SentEmail {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
}

const realFetch = globalThis.fetch;

/**
 * Stubs the two third-party calls the login flow makes. The built Worker runs
 * in the same isolate as the tests, so replacing `globalThis.fetch` also covers
 * the requests it makes. Every other URL falls through to the real fetch.
 */
export function mockOutbound(sentEmails: SentEmail[]): void {
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const hostname = new URL(request.url).hostname;

    if (hostname === "challenges.cloudflare.com") {
      return Response.json({ success: true });
    }
    if (hostname === "api.resend.com") {
      const payload = (await request.json()) as SentEmail | SentEmail[];
      if (new URL(request.url).pathname.endsWith("/batch")) {
        const batch = Array.isArray(payload) ? payload : [];
        const start = sentEmails.length;
        sentEmails.push(...batch);
        return Response.json({
          data: batch.map((_, index) => ({ id: `email_${start + index + 1}` })),
        });
      }
      sentEmails.push(payload as SentEmail);
      return Response.json({ id: `email_${sentEmails.length}` });
    }
    return realFetch(input, init);
  };
}

export function restoreFetch(): void {
  globalThis.fetch = realFetch;
}

export function postForm(
  path: string,
  data: Record<string, string | string[]>,
  cookie?: string,
): Promise<Response> {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) {
      for (const entry of value) body.append(key, entry);
    } else {
      body.append(key, value);
    }
  }
  return SELF.fetch(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body.toString(),
    redirect: "manual",
  });
}

export function getPage(path: string, cookie?: string): Promise<Response> {
  return SELF.fetch(`http://localhost${path}`, {
    headers: cookie ? { Cookie: cookie } : {},
    redirect: "manual",
  });
}

export function requestCode(email: string, next = "/"): Promise<Response> {
  return postForm("/api/auth/request", { email, next, "cf-turnstile-response": "test-token" });
}

export async function seedGuest(email = GUEST, invitationId = 1, active = 1): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO invitations (id, label, max_seats, active) VALUES (?1, 'Invitación de prueba', 2, ?2)",
  )
    .bind(invitationId, active)
    .run();
  await env.DB.prepare("INSERT INTO invitation_emails (email, invitation_id) VALUES (?1, ?2)")
    .bind(email, invitationId)
    .run();
}

/** Writes an auth_codes row exactly the way issueCode would, with a known code. */
export async function seedCode(
  email: string,
  code = CODE,
  options: { expired?: boolean; consumed?: boolean } = {},
): Promise<void> {
  const expiresAt = new Date(Date.now() + (options.expired ? -60_000 : 600_000)).toISOString();
  const digest = await hmacCode(env.SESSION_SECRET, email, code, expiresAt);
  await env.DB.prepare(
    `INSERT INTO auth_codes (email, code_hmac, expires_at, attempts, consumed_at)
     VALUES (?1, ?2, ?3, 0, ?4)
     ON CONFLICT(email) DO UPDATE SET
       code_hmac = excluded.code_hmac, expires_at = excluded.expires_at,
       attempts = 0, consumed_at = excluded.consumed_at`,
  )
    .bind(email, digest, expiresAt, options.consumed ? new Date().toISOString() : null)
    .run();
}

export function sessionCookie(response: Response): string {
  const setCookie = response.headers.get("Set-Cookie") ?? "";
  const match = /vichisa_session=([^;]+)/.exec(setCookie);
  if (!match) {
    throw new Error(`No session cookie: ${response.status} ${response.headers.get("Location")}`);
  }
  return `vichisa_session=${match[1]}`;
}

/** Logs in through the real verify endpoint and returns the Cookie header. */
export async function loginAs(email: string, next = "/"): Promise<string> {
  await seedCode(email);
  const response = await postForm("/api/auth/verify", { email, code: CODE, next });
  return sessionCookie(response);
}

import { DAY_MS, nowIso, toIso } from "../time";
import { isAdminEmail } from "./admin";

export const SESSION_COOKIE = "vichisa_session";
export const SESSION_TTL_MS = 30 * DAY_MS;

export interface SessionUser {
  /** Null for invitation-link sessions, which belong to no mailbox. */
  email: string | null;
  /** Null for admin accounts that are not guests themselves. */
  invitationId: number | null;
  isAdmin: boolean;
}

const encoder = new TextEncoder();

/** 32 random bytes, base64url: opaque, unguessable, safe in a cookie. */
export function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function sessionCookieOptions(url: URL, maxAge = SESSION_TTL_MS / 1000) {
  return {
    path: "/",
    httpOnly: true,
    sameSite: "lax" as const,
    // `Secure` over plain http would make local development impossible.
    secure: url.protocol === "https:",
    maxAge,
  };
}

export async function createSession(
  db: D1Database,
  email: string | null,
  invitationId: number | null = null,
): Promise<{ token: string; expiresAt: string }> {
  const token = generateSessionToken();
  const expiresAt = toIso(Date.now() + SESSION_TTL_MS);
  await db
    .prepare(
      "INSERT INTO sessions (token_hash, email, invitation_id, expires_at) VALUES (?1, ?2, ?3, ?4)",
    )
    .bind(await sha256Hex(token), email, invitationId, expiresAt)
    .run();
  return { token, expiresAt };
}

interface SessionRow {
  email: string | null;
  invitation_id: number | null;
  active: number | null;
}

/**
 * Resolves the cookie on every gated request. Only the token hash is looked up,
 * revocation and expiry are enforced in SQL, and the invitation is re-checked so
 * a CSV import that deactivates a group also cuts its access. Admins keep access
 * even when they are not guests.
 */
export async function resolveSession(
  db: D1Database,
  token: string,
  admins: readonly string[],
): Promise<SessionUser | null> {
  if (token.length < 20 || token.length > 128) return null;
  const row = await db
    .prepare(
      `SELECT s.email AS email,
              COALESCE(ie.invitation_id, s.invitation_id) AS invitation_id,
              i.active AS active
         FROM sessions s
         LEFT JOIN invitation_emails ie ON ie.email = s.email
         LEFT JOIN invitations i ON i.id = COALESCE(ie.invitation_id, s.invitation_id)
        WHERE s.token_hash = ?1 AND s.revoked_at IS NULL AND s.expires_at > ?2`,
    )
    .bind(await sha256Hex(token), nowIso())
    .first<SessionRow>();

  if (!row) return null;
  const isAdmin = isAdminEmail(row.email ?? "", admins);
  const invitationId = row.active === 1 ? row.invitation_id : null;
  if (!isAdmin && invitationId === null) return null;
  return { email: row.email, invitationId, isAdmin };
}

export async function revokeSession(db: D1Database, token: string): Promise<void> {
  if (!token) return;
  await db
    .prepare("UPDATE sessions SET revoked_at = ?2 WHERE token_hash = ?1 AND revoked_at IS NULL")
    .bind(await sha256Hex(token), nowIso())
    .run();
}

import { nowIso } from "../time";
import { generateSessionToken, sha256Hex } from "./session";

/**
 * PP-16 · revocable per-invitation links for guests without email. The link
 * carries an opaque token; only its SHA-256 hash is stored, exactly like a
 * session cookie. Revoking keeps the row (audit trail) and sets revoked_at.
 * An invitation deactivated by the CSV import also stops resolving.
 *
 * PP-64 · the same links are now sent inside the invitation email, so a guest
 * is one click away from the site. `source` records where a link came from.
 */
export type InvitationLinkSource = "email" | "manual";

export interface InvitationLinkRow {
  id: number;
  invitationId: number;
  label: string;
  createdAt: string;
  revokedAt: string | null;
  source: InvitationLinkSource;
}

/**
 * Creates a token and returns it once; it cannot be recovered later. Only its
 * hash is stored, so a new token is minted for every send rather than reusing
 * a previous one: an older email keeps working, and each send carries a
 * distinct link the couple can revoke from /admin/enlaces.
 */
export async function createInvitationLink(
  db: D1Database,
  invitationId: number,
  source: InvitationLinkSource = "manual",
): Promise<string> {
  const token = generateSessionToken();
  await db
    .prepare(
      "INSERT INTO invitation_tokens (invitation_id, token_hash, source) VALUES (?1, ?2, ?3)",
    )
    .bind(invitationId, await sha256Hex(token), source)
    .run();
  return token;
}

/**
 * The absolute URL a guest clicks to enter the site. The token is the
 * credential, so it travels as a query parameter on the public /invitacion
 * route, which the middleware already allowlists.
 */
export function invitationLinkUrl(base: string, token: string): string {
  const url = new URL("/invitacion", base);
  url.searchParams.set("token", token);
  return url.toString();
}

/** Resolves a link token to an active invitation, or null when unusable. */
export async function resolveInvitationLink(db: D1Database, token: string): Promise<number | null> {
  if (token.length < 20 || token.length > 128) return null;
  const row = await db
    .prepare(
      `SELECT t.invitation_id AS invitation_id
         FROM invitation_tokens t
         JOIN invitations i ON i.id = t.invitation_id
        WHERE t.token_hash = ?1 AND t.revoked_at IS NULL AND i.active = 1`,
    )
    .bind(await sha256Hex(token))
    .first<{ invitation_id: number }>();
  return row?.invitation_id ?? null;
}

/**
 * Revokes by row id; a second revoke is a no-op. Sessions minted from that
 * invitation's links (email IS NULL) die with it, so a leaked link can be cut
 * off completely without touching guests who logged in by email.
 */
export async function revokeInvitationLink(db: D1Database, id: number): Promise<boolean> {
  const result = await db
    .prepare("UPDATE invitation_tokens SET revoked_at = ?2 WHERE id = ?1 AND revoked_at IS NULL")
    .bind(id, nowIso())
    .run();
  if (result.meta.changes !== 1) return false;

  await db
    .prepare(
      `UPDATE sessions SET revoked_at = ?2
        WHERE email IS NULL AND revoked_at IS NULL
          AND invitation_id = (SELECT invitation_id FROM invitation_tokens WHERE id = ?1)`,
    )
    .bind(id, nowIso())
    .run();
  return true;
}

export async function listInvitationLinks(db: D1Database): Promise<InvitationLinkRow[]> {
  const { results } = await db
    .prepare(
      `SELECT t.id AS id, t.invitation_id AS invitationId, i.label AS label,
              t.created_at AS createdAt, t.revoked_at AS revokedAt, t.source AS source
         FROM invitation_tokens t
         JOIN invitations i ON i.id = t.invitation_id
        ORDER BY t.revoked_at IS NULL DESC, t.id DESC`,
    )
    .bind()
    .all<InvitationLinkRow>();
  return results ?? [];
}

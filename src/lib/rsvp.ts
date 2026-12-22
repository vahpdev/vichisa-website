import { RSVP_DEADLINE } from "../config";

/**
 * PP-15 · RSVP. One response per invitation (`rsvps.invitation_id` is the PK),
 * editable until the deadline. Confirmed guests are mirrored into `attendees`
 * and replaced on every save. Diet/allergies, drinks, song and message are not
 * asked, so those columns stay NULL.
 */

export interface RsvpState {
  /** true = viene · false = no viene · null = aún sin responder. */
  attending: boolean | null;
  /** Confirmed names (empty when not attending or unanswered). */
  attendees: string[];
}

/** Reject a name longer than this instead of silently truncating it. */
export const ATTENDEE_NAME_MAX = 120;

/** The form hides after the deadline; the API enforces it too. */
export function rsvpOpen(now = Date.now()): boolean {
  return new Date(RSVP_DEADLINE).getTime() > now;
}

export async function readRsvp(db: D1Database, invitationId: number): Promise<RsvpState> {
  const rsvp = await db
    .prepare("SELECT attending FROM rsvps WHERE invitation_id = ?1")
    .bind(invitationId)
    .first<{ attending: number }>();
  if (!rsvp) return { attending: null, attendees: [] };

  const { results } = await db
    .prepare("SELECT name FROM attendees WHERE invitation_id = ?1 ORDER BY id")
    .bind(invitationId)
    .all<{ name: string }>();
  return { attending: rsvp.attending === 1, attendees: (results ?? []).map((row) => row.name) };
}

/** Normalizes posted attendee names: trim, collapse spaces, drop blanks, dedupe. */
export function parseAttendees(values: string[]): string[] {
  const names: string[] = [];
  for (const value of values) {
    const name = value.trim().replace(/\s+/g, " ");
    if (name === "" || name.length > ATTENDEE_NAME_MAX) continue;
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

export async function saveRsvp(
  db: D1Database,
  invitationId: number,
  attending: boolean,
  attendees: string[],
): Promise<void> {
  // One row per invitation; editing updates it (updated_at bumps via trigger).
  await db
    .prepare(
      `INSERT INTO rsvps (invitation_id, attending) VALUES (?1, ?2)
       ON CONFLICT(invitation_id) DO UPDATE SET attending = excluded.attending`,
    )
    .bind(invitationId, attending ? 1 : 0)
    .run();

  await db.prepare("DELETE FROM attendees WHERE invitation_id = ?1").bind(invitationId).run();
  for (const name of attendees) {
    await db
      .prepare("INSERT INTO attendees (invitation_id, name) VALUES (?1, ?2)")
      .bind(invitationId, name)
      .run();
  }
}

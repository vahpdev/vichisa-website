import { RSVP_DEADLINE } from "../config";

/**
 * PP-15 / PP-38 · RSVP. One response per invitation (`rsvps.invitation_id` is
 * the PK), editable until the deadline. Confirmed guests are mirrored into
 * `attendees` and replaced on every save. Allergy and intolerance notes are
 * stored once per invitation; drinks, song and message are not asked.
 */

export interface RsvpState {
  /** true = viene · false = no viene · null = aún sin responder. */
  attending: boolean | null;
  /** Confirmed names (empty when not attending or unanswered). */
  attendees: string[];
  /** Optional allergy/intolerance notes (null when blank or not attending). */
  dietaryNotes: string | null;
}

/** Reject a name longer than this instead of silently truncating it. */
export const ATTENDEE_NAME_MAX = 120;
export const DIETARY_NOTES_MAX = 2000;

/** The form hides after the deadline; the API enforces it too. */
export function rsvpOpen(now = Date.now()): boolean {
  return new Date(RSVP_DEADLINE).getTime() > now;
}

export async function readRsvp(db: D1Database, invitationId: number): Promise<RsvpState> {
  const rsvp = await db
    .prepare("SELECT attending, dietary_notes FROM rsvps WHERE invitation_id = ?1")
    .bind(invitationId)
    .first<{ attending: number; dietary_notes: string | null }>();
  if (!rsvp) return { attending: null, attendees: [], dietaryNotes: null };

  const { results } = await db
    .prepare("SELECT name FROM attendees WHERE invitation_id = ?1 ORDER BY id")
    .bind(invitationId)
    .all<{ name: string }>();
  return {
    attending: rsvp.attending === 1,
    attendees: (results ?? []).map((row) => row.name),
    dietaryNotes: rsvp.dietary_notes,
  };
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
  dietaryNotes: string | null,
): Promise<void> {
  // One row per invitation; editing updates it (updated_at bumps via trigger).
  await db
    .prepare(
      `INSERT INTO rsvps (invitation_id, attending, dietary_notes) VALUES (?1, ?2, ?3)
       ON CONFLICT(invitation_id) DO UPDATE SET
         attending = excluded.attending, dietary_notes = excluded.dietary_notes`,
    )
    .bind(invitationId, attending ? 1 : 0, attending ? dietaryNotes : null)
    .run();

  await db.prepare("DELETE FROM attendees WHERE invitation_id = ?1").bind(invitationId).run();
  for (const name of attendees) {
    await db
      .prepare("INSERT INTO attendees (invitation_id, name) VALUES (?1, ?2)")
      .bind(invitationId, name)
      .run();
  }
}

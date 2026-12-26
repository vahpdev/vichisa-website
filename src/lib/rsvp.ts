import { RSVP_DEADLINE } from "../config";

/**
 * PP-15 / PP-38 / PP-43 · RSVP. One response per invitation
 * (`rsvps.invitation_id` is the PK), editable until the deadline. Confirmed
 * guests are mirrored into `attendees` and replaced on every save.
 *
 * The dietary answer (the prototype's allergy, intolerance and diet pills
 * plus the free-text details) lives in the single `dietary_notes` column, and
 * drinks, song and message have their own columns — all three created by
 * migration 0001 and used as of PP-43.
 */

export interface RsvpState {
  /** true = viene · false = no viene · null = aún sin responder. */
  attending: boolean | null;
  /** Confirmed names (empty when not attending or unanswered). */
  attendees: string[];
  /**
   * The dietary answer as stored: the pill lines and the free-text details
   * together (see `rsvp-diet.ts`). Null when blank or not attending.
   */
  dietaryNotes: string | null;
  /** "¿Qué te apetece beber?" — the drinks the guest picked. */
  drinks: string | null;
  /** "Una canción que no puede faltar". */
  song: string | null;
  /** "Mensaje para los novios". */
  message: string | null;
}

/** Reject a name longer than this instead of silently truncating it. */
export const ATTENDEE_NAME_MAX = 120;
export const DIETARY_NOTES_MAX = 2000;
/** The free-text fields the prototype adds: drink, song and message. */
export const DRINKS_MAX = 500;
export const SONG_MAX = 200;
export const MESSAGE_MAX = 2000;

/** The form hides after the deadline; the API enforces it too. */
export function rsvpOpen(now = Date.now()): boolean {
  return new Date(RSVP_DEADLINE).getTime() > now;
}

export async function readRsvp(db: D1Database, invitationId: number): Promise<RsvpState> {
  const rsvp = await db
    .prepare(
      "SELECT attending, dietary_notes, drinks, song, message FROM rsvps WHERE invitation_id = ?1",
    )
    .bind(invitationId)
    .first<{
      attending: number;
      dietary_notes: string | null;
      drinks: string | null;
      song: string | null;
      message: string | null;
    }>();
  if (!rsvp) {
    return {
      attending: null,
      attendees: [],
      dietaryNotes: null,
      drinks: null,
      song: null,
      message: null,
    };
  }

  const { results } = await db
    .prepare("SELECT name FROM attendees WHERE invitation_id = ?1 ORDER BY id")
    .bind(invitationId)
    .all<{ name: string }>();
  return {
    attending: rsvp.attending === 1,
    attendees: (results ?? []).map((row) => row.name),
    dietaryNotes: rsvp.dietary_notes,
    drinks: rsvp.drinks,
    song: rsvp.song,
    message: rsvp.message,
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

export interface RsvpSaveInput {
  attending: boolean;
  attendees: string[];
  /** The dietary answer as stored (pill lines + free text). */
  dietaryNotes: string | null;
  drinks: string | null;
  song: string | null;
  message: string | null;
}

export async function saveRsvp(
  db: D1Database,
  invitationId: number,
  input: RsvpSaveInput,
): Promise<void> {
  // One row per invitation; editing updates it (updated_at bumps via trigger).
  await db
    .prepare(
      `INSERT INTO rsvps (invitation_id, attending, dietary_notes, drinks, song, message)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(invitation_id) DO UPDATE SET
         attending = excluded.attending,
         dietary_notes = excluded.dietary_notes,
         drinks = excluded.drinks,
         song = excluded.song,
         message = excluded.message`,
    )
    .bind(
      invitationId,
      input.attending ? 1 : 0,
      input.attending ? input.dietaryNotes : null,
      input.attending ? input.drinks : null,
      input.attending ? input.song : null,
      input.attending ? input.message : null,
    )
    .run();

  await db.prepare("DELETE FROM attendees WHERE invitation_id = ?1").bind(invitationId).run();
  for (const name of input.attendees) {
    await db
      .prepare("INSERT INTO attendees (invitation_id, name) VALUES (?1, ?2)")
      .bind(invitationId, name)
      .run();
  }
}

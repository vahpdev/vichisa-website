import { parseAttendees, readRsvp, rsvpOpen, saveRsvp, type RsvpState } from "./rsvp";

/**
 * PP-16 · the single RSVP write path. The guest form (/api/rsvp) and the admin
 * manual entry share this validation, so an answer entered on someone's behalf
 * obeys exactly the same deadline, "at least one name" and seat-limit rules.
 */
export type RsvpSubmitError = "cerrado" | "asistencia" | "nadie" | "plazas";

export type RsvpSubmitResult =
  { ok: true; previous: RsvpState; next: RsvpState } | { ok: false; error: RsvpSubmitError };

export async function submitRsvp(
  db: D1Database,
  invitationId: number,
  attendingRaw: FormDataEntryValue | null,
  attendeeValues: FormDataEntryValue[],
): Promise<RsvpSubmitResult> {
  if (!rsvpOpen()) return { ok: false, error: "cerrado" };

  const attending = attendingRaw === "si" ? true : attendingRaw === "no" ? false : null;
  if (attending === null) return { ok: false, error: "asistencia" };

  let attendees: string[] = [];
  if (attending) {
    attendees = parseAttendees(attendeeValues.map(String));
    if (attendees.length === 0) return { ok: false, error: "nadie" };

    const invitation = await db
      .prepare("SELECT max_seats FROM invitations WHERE id = ?1")
      .bind(invitationId)
      .first<{ max_seats: number }>();
    const maxSeats = invitation?.max_seats ?? 1;
    if (attendees.length > maxSeats) return { ok: false, error: "plazas" };
  }

  const previous = await readRsvp(db, invitationId);
  await saveRsvp(db, invitationId, attending, attendees);
  return { ok: true, previous, next: { attending, attendees } };
}

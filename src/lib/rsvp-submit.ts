import {
  DIETARY_NOTES_MAX,
  DRINKS_MAX,
  MESSAGE_MAX,
  SONG_MAX,
  parseAttendees,
  readRsvp,
  rsvpOpen,
  saveRsvp,
  type RsvpState,
} from "./rsvp";
import { formatDietaryNotes, parseDietaryNotes, type DietaryAnswer } from "./rsvp-diet";

/**
 * PP-16 / PP-38 / PP-43 · the single RSVP write path. The guest form
 * (/api/rsvp) and the admin manual entry share this validation, so an answer
 * entered on someone's behalf obeys exactly the same deadline, selection,
 * seat-limit and dietary rules.
 */
export type RsvpSubmitError =
  | "cerrado"
  | "asistencia"
  | "nadie"
  | "plazas"
  | "alimentacion"
  | "bebidas"
  | "cancion"
  | "mensaje";

export type RsvpSubmitResult =
  { ok: true; previous: RsvpState; next: RsvpState } | { ok: false; error: RsvpSubmitError };

/**
 * The dietary answer as the form sends it: the three pill groups and the
 * free-text details, still separate.
 */
export interface DietaryFormInput {
  allergies: string[];
  intolerances: string[];
  diet: string[];
  details: string;
}

/** The extra free-text fields the prototype asks for. */
export interface ExtraFormInput {
  drinks: string | null;
  song: string | null;
  message: string | null;
}

/** Trims a free-text field and returns null when it is empty. */
function cleanText(value: FormDataEntryValue | string | null): string {
  return String(value ?? "").trim();
}

export async function submitRsvp(
  db: D1Database,
  invitationId: number,
  attendingRaw: FormDataEntryValue | null,
  attendeeValues: FormDataEntryValue[],
  dietary: DietaryFormInput,
  extra: ExtraFormInput,
): Promise<RsvpSubmitResult> {
  if (!rsvpOpen()) return { ok: false, error: "cerrado" };

  const attending = attendingRaw === "si" ? true : attendingRaw === "no" ? false : null;
  if (attending === null) return { ok: false, error: "asistencia" };

  const details = cleanText(dietary.details);
  if (details.length > DIETARY_NOTES_MAX) return { ok: false, error: "alimentacion" };

  const answer: DietaryAnswer = {
    allergies: dietary.allergies,
    intolerances: dietary.intolerances,
    diet: dietary.diet,
    details,
  };
  // The pills and the details share one column, so the limit covers both.
  const dietaryNotes = formatDietaryNotes(answer);
  if (dietaryNotes.length > DIETARY_NOTES_MAX) return { ok: false, error: "alimentacion" };

  const drinks = cleanText(extra.drinks);
  if (drinks.length > DRINKS_MAX) return { ok: false, error: "bebidas" };

  const song = cleanText(extra.song);
  if (song.length > SONG_MAX) return { ok: false, error: "cancion" };

  const message = cleanText(extra.message);
  if (message.length > MESSAGE_MAX) return { ok: false, error: "mensaje" };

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

  // A "no" clears everything but the answer itself, like the attendee list.
  const savedDietaryNotes = attending ? dietaryNotes || null : null;
  const savedDrinks = attending ? drinks || null : null;
  const savedSong = attending ? song || null : null;
  const savedMessage = attending ? message || null : null;

  const previous = await readRsvp(db, invitationId);
  await saveRsvp(db, invitationId, {
    attending,
    attendees,
    dietaryNotes: savedDietaryNotes,
    drinks: savedDrinks,
    song: savedSong,
    message: savedMessage,
  });
  return {
    ok: true,
    previous,
    next: {
      attending,
      attendees,
      dietaryNotes: savedDietaryNotes,
      drinks: savedDrinks,
      song: savedSong,
      message: savedMessage,
    },
  };
}

/**
 * Reads the dietary answer back out of the stored text, so a form can be
 * pre-filled with what the guest picked.
 */
export function readDietaryAnswer(dietaryNotes: string | null): DietaryAnswer {
  return parseDietaryNotes(dietaryNotes);
}

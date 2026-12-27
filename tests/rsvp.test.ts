import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DIETARY_NOTES_MAX, parseAttendees, readRsvp, rsvpOpen, saveRsvp } from "../src/lib/rsvp";
import { ADMIN, getPage, loginAs, mockOutbound, restoreFetch, type SentEmail } from "./helpers";

// Saving an RSVP now also sends notifications (PP-16); keep Resend mocked.
const sentEmails: SentEmail[] = [];
beforeEach(() => {
  sentEmails.length = 0;
  mockOutbound(sentEmails);
});
afterEach(() => restoreFetch());

/** Seeds an active invitation with an email and a guest list. */
async function seedInvitation(options: {
  email: string;
  invitationId: number;
  maxSeats: number;
  guests: string[];
}): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO invitations (id, label, max_seats, active, source_key) VALUES (?1, 'Prueba', ?2, 1, ?3)",
  )
    .bind(options.invitationId, options.maxSeats, `key:${options.invitationId}`)
    .run();
  await env.DB.prepare("INSERT INTO invitation_emails (email, invitation_id) VALUES (?1, ?2)")
    .bind(options.email, options.invitationId)
    .run();
  for (const [index, name] of options.guests.entries()) {
    await env.DB.prepare("INSERT INTO guests (invitation_id, name, is_primary) VALUES (?1, ?2, ?3)")
      .bind(options.invitationId, name, index === 0 ? 1 : 0)
      .run();
  }
}

/** Posts the RSVP form; supports repeated `attendee` values. */
function postRsvp(
  cookie: string,
  data: { attending?: string; attendees?: string[]; dietaryNotes?: string },
): Promise<Response> {
  const params = new URLSearchParams();
  if (data.attending !== undefined) params.set("attending", data.attending);
  if (data.dietaryNotes !== undefined) params.set("dietaryNotes", data.dietaryNotes);
  for (const name of data.attendees ?? []) params.append("attendee", name);
  return SELF.fetch("http://localhost/api/rsvp", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
    body: params.toString(),
    redirect: "manual",
  });
}

async function attendingOf(invitationId: number): Promise<number | null> {
  const row = await env.DB.prepare("SELECT attending FROM rsvps WHERE invitation_id = ?1")
    .bind(invitationId)
    .first<{ attending: number }>();
  return row?.attending ?? null;
}
async function dietaryNotesOf(invitationId: number): Promise<string | null> {
  const row = await env.DB.prepare("SELECT dietary_notes FROM rsvps WHERE invitation_id = ?1")
    .bind(invitationId)
    .first<{ dietary_notes: string | null }>();
  return row?.dietary_notes ?? null;
}
async function attendeeNames(invitationId: number): Promise<string[]> {
  const { results } = await env.DB.prepare(
    "SELECT name FROM attendees WHERE invitation_id = ?1 ORDER BY id",
  )
    .bind(invitationId)
    .all<{ name: string }>();
  return (results ?? []).map((r) => r.name);
}

const GUEST = "ana@example.com";
const INVITATION = 1;

describe("rsvp lib", () => {
  it("rsvpOpen is true before the deadline and false after", () => {
    const deadline = new Date("2027-05-15T23:59:59+02:00").getTime();
    expect(rsvpOpen(deadline - 1)).toBe(true);
    expect(rsvpOpen(deadline)).toBe(false);
    expect(rsvpOpen(deadline + 1)).toBe(false);
  });

  it("parseAttendees trims, dedupes, drops blanks and over-long names", () => {
    expect(
      parseAttendees(["  Ana  Sola ", "Ana Sola", "", "   ", "Pedro", "x".repeat(200)]),
    ).toEqual(["Ana Sola", "Pedro"]);
  });

  it("saveRsvp/readRsvp round-trips and replaces attendees on edit", async () => {
    await seedInvitation({
      email: GUEST,
      invitationId: INVITATION,
      maxSeats: 2,
      guests: ["Ana", "Pedro"],
    });

    expect(await readRsvp(env.DB, INVITATION)).toEqual({
      attending: null,
      attendees: [],
      dietaryNotes: null,
    });

    await saveRsvp(env.DB, INVITATION, true, ["Ana", "Pedro"], "Frutos secos");
    expect(await readRsvp(env.DB, INVITATION)).toEqual({
      attending: true,
      attendees: ["Ana", "Pedro"],
      dietaryNotes: "Frutos secos",
    });

    // Edit: only Ana comes now — one rsvps row, attendee list and notes replaced.
    await saveRsvp(env.DB, INVITATION, true, ["Ana"], "Lactosa");
    expect(await readRsvp(env.DB, INVITATION)).toEqual({
      attending: true,
      attendees: ["Ana"],
      dietaryNotes: "Lactosa",
    });
    const { results } = await env.DB.prepare("SELECT COUNT(*) AS n FROM rsvps")
      .bind()
      .all<{ n: number }>();
    expect(results?.[0]?.n).toBe(1);

    // Switch to "no": attendees and dietary notes are cleared.
    await saveRsvp(env.DB, INVITATION, false, [], "Frutos secos");
    expect(await readRsvp(env.DB, INVITATION)).toEqual({
      attending: false,
      attendees: [],
      dietaryNotes: null,
    });
  });
});

describe("POST /api/rsvp", () => {
  it("saves a 'sí' with the confirmed guests and dietary notes", async () => {
    await seedInvitation({
      email: GUEST,
      invitationId: INVITATION,
      maxSeats: 2,
      guests: ["Ana", "Pedro"],
    });
    const cookie = await loginAs(GUEST);

    const response = await postRsvp(cookie, {
      attending: "si",
      attendees: ["Ana", "Pedro"],
      dietaryNotes: "  Frutos secos y lactosa  ",
    });
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/rsvp?guardado=1");
    expect(await attendingOf(INVITATION)).toBe(1);
    expect(await attendeeNames(INVITATION)).toEqual(["Ana", "Pedro"]);
    expect(await dietaryNotesOf(INVITATION)).toBe("Frutos secos y lactosa");
  });

  it("saves a 'no' and clears attendees and dietary notes", async () => {
    await seedInvitation({
      email: GUEST,
      invitationId: INVITATION,
      maxSeats: 2,
      guests: ["Ana", "Pedro"],
    });
    const cookie = await loginAs(GUEST);

    await postRsvp(cookie, {
      attending: "si",
      attendees: ["Ana"],
      dietaryNotes: "Frutos secos",
    });
    const response = await postRsvp(cookie, { attending: "no", dietaryNotes: "Frutos secos" });
    expect(response.headers.get("Location")).toBe("/rsvp?guardado=1");
    expect(await attendingOf(INVITATION)).toBe(0);
    expect(await attendeeNames(INVITATION)).toEqual([]);
    expect(await dietaryNotesOf(INVITATION)).toBeNull();
  });

  it("rejects a 'sí' with nobody selected", async () => {
    await seedInvitation({ email: GUEST, invitationId: INVITATION, maxSeats: 2, guests: ["Ana"] });
    const cookie = await loginAs(GUEST);

    const response = await postRsvp(cookie, { attending: "si", attendees: [] });
    expect(response.headers.get("Location")).toBe("/rsvp?error=nadie");
    expect(await attendingOf(INVITATION)).toBeNull();
  });

  it("rejects more attendees than the invitation's seats", async () => {
    await seedInvitation({ email: GUEST, invitationId: INVITATION, maxSeats: 1, guests: ["Ana"] });
    const cookie = await loginAs(GUEST);

    const response = await postRsvp(cookie, { attending: "si", attendees: ["Ana", "Colado"] });
    expect(response.headers.get("Location")).toBe("/rsvp?error=plazas");
    expect(await attendingOf(INVITATION)).toBeNull();
  });

  it("rejects dietary notes over the length limit", async () => {
    await seedInvitation({ email: GUEST, invitationId: INVITATION, maxSeats: 1, guests: ["Ana"] });
    const cookie = await loginAs(GUEST);

    const response = await postRsvp(cookie, {
      attending: "si",
      attendees: ["Ana"],
      dietaryNotes: "x".repeat(DIETARY_NOTES_MAX + 1),
    });
    expect(response.headers.get("Location")).toBe("/rsvp?error=alimentacion");
    expect(await attendingOf(INVITATION)).toBeNull();
  });

  it("requires an attending choice", async () => {
    await seedInvitation({ email: GUEST, invitationId: INVITATION, maxSeats: 2, guests: ["Ana"] });
    const cookie = await loginAs(GUEST);

    const response = await postRsvp(cookie, {});
    expect(response.headers.get("Location")).toBe("/rsvp?error=asistencia");
  });

  it("an admin without an invitation cannot RSVP", async () => {
    const cookie = await loginAs(ADMIN);
    const response = await postRsvp(cookie, { attending: "si", attendees: ["Ana"] });
    expect(response.headers.get("Location")).toBe("/rsvp?error=invitacion");
  });

  it("rejects anonymous callers", async () => {
    const response = await postRsvp("", { attending: "si", attendees: ["Ana"] });
    expect(response.status).toBe(401);
  });
});

describe("GET /rsvp", () => {
  it("renders the guest checklist for a guest", async () => {
    await seedInvitation({
      email: GUEST,
      invitationId: INVITATION,
      maxSeats: 2,
      guests: ["Ana", "Pedro"],
    });
    const cookie = await loginAs(GUEST);

    const response = await getPage("/rsvp", cookie);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('name="attendee"');
    expect(html).toContain('name="dietaryNotes"');
    expect(html).toContain("¿Tienes alguna alergia o intolerancia?");
    expect(html).toContain("<title>RSVP · Isabel y Vicente</title>");
    expect(html).toContain("Ana");
    expect(html).toContain("Pedro");
    expect(html).toContain("2"); // max_seats hint
  });

  it("shows the saved state after a guardado redirect", async () => {
    await seedInvitation({
      email: GUEST,
      invitationId: INVITATION,
      maxSeats: 2,
      guests: ["Ana", "Pedro"],
    });
    const cookie = await loginAs(GUEST);
    await saveRsvp(env.DB, INVITATION, true, ["Ana"], "Frutos secos");

    const response = await getPage("/rsvp?guardado=1", cookie);
    const html = await response.text();
    expect(html).toContain("Respuesta guardada");
    expect(html).toContain("Ana");
    expect(html).toContain("Frutos secos");
  });

  it("tells an admin without an invitation the page is for guests", async () => {
    const cookie = await loginAs(ADMIN);
    const response = await getPage("/rsvp", cookie);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("solo para invitados");
  });
});

import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ADMIN, getPage, loginAs, mockOutbound, restoreFetch, type SentEmail } from "./helpers";

const sentEmails: SentEmail[] = [];
beforeEach(() => {
  sentEmails.length = 0;
  mockOutbound(sentEmails);
});
afterEach(() => restoreFetch());

async function seedInvitation() {
  await env.DB.prepare(
    "INSERT INTO invitations (id, label, max_seats, active) VALUES (1, 'Familia Prueba', 2, 1)",
  ).run();
  await env.DB.prepare(
    "INSERT INTO invitation_emails (email, invitation_id) VALUES ('ana@example.com', 1)",
  ).run();
  for (const [index, name] of ["Ana", "Pedro"].entries()) {
    await env.DB.prepare("INSERT INTO guests (invitation_id, name, is_primary) VALUES (1, ?1, ?2)")
      .bind(name, index === 0 ? 1 : 0)
      .run();
  }
}

function postAdminRsvp(cookie: string, data: Record<string, string | string[]>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(data)) {
    for (const item of Array.isArray(value) ? value : [value]) params.append(key, item);
  }
  return SELF.fetch("http://localhost/admin/rsvp", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
    body: params.toString(),
    redirect: "manual",
  });
}

describe("admin manual RSVP entry", () => {
  it("saves through the shared validation and sends the same notifications", async () => {
    await seedInvitation();
    const cookie = await loginAs(ADMIN);

    const response = await postAdminRsvp(cookie, {
      invitation: "1",
      attending: "si",
      attendee: ["Ana", "Pedro"],
      allergy: ["Frutos secos"],
      dietaryDetails: "Frutos secos",
    });
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/admin/rsvp?invitacion=1&guardado=1");

    expect(
      await env.DB.prepare(
        "SELECT attending, dietary_notes FROM rsvps WHERE invitation_id = 1",
      ).first(),
    ).toEqual({ attending: 1, dietary_notes: "Alergias: Frutos secos\nFrutos secos" });
    await vi.waitFor(() => expect(sentEmails).toHaveLength(2));
    expect(sentEmails[0]?.to).toEqual(["ana@example.com"]);
    expect(sentEmails[1]?.subject).toContain("Nueva respuesta");

    // Editing on someone's behalf replaces attendees and notifies once more.
    await postAdminRsvp(cookie, {
      invitation: "1",
      attending: "si",
      attendee: ["Ana"],
      intolerance: ["Lactosa"],
      dietaryDetails: "Lactosa",
    });
    const { results } = await env.DB.prepare(
      "SELECT name FROM attendees WHERE invitation_id = 1",
    ).all<{ name: string }>();
    expect(results?.map((row) => row.name)).toEqual(["Ana"]);
    await vi.waitFor(() => expect(sentEmails).toHaveLength(4));

    const page = await getPage("/admin/rsvp?invitacion=1", cookie);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("Familia Prueba");
    expect(html).toContain("Lactosa");
  });

  it("enforces the seat limit and rejects an unknown invitation", async () => {
    await seedInvitation();
    const cookie = await loginAs(ADMIN);

    const tooMany = await postAdminRsvp(cookie, {
      invitation: "1",
      attending: "si",
      attendee: ["Ana", "Pedro", "Colado"],
    });
    expect(tooMany.headers.get("Location")).toBe("/admin/rsvp?invitacion=1&error=plazas");

    const nobody = await postAdminRsvp(cookie, { invitation: "1", attending: "si" });
    expect(nobody.headers.get("Location")).toBe("/admin/rsvp?invitacion=1&error=nadie");

    const missing = await postAdminRsvp(cookie, { invitation: "99", attending: "no" });
    expect(missing.headers.get("Location")).toBe("/admin/rsvp?error=invitacion");
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM rsvps").first<{ n: number }>()).toEqual({
      n: 0,
    });
    expect(sentEmails).toHaveLength(0);
  });

  it("pre-fills the saved answer so a correction does not wipe it", async () => {
    await seedInvitation();
    const cookie = await loginAs(ADMIN);

    await postAdminRsvp(cookie, {
      invitation: "1",
      attending: "si",
      attendee: ["Ana"],
      allergy: ["Marisco"],
      dietaryDetails: "Marcos: grave",
      drinks: ["Vino"],
      song: "Dancing Queen",
      message: "¡Con ganas!",
    });

    const html = await (await getPage("/admin/rsvp?invitacion=1", cookie)).text();

    // The pills that were picked come back checked, the rest do not.
    expect(html).toContain('name="allergy" value="Marisco" checked');
    expect(html).not.toContain('name="allergy" value="Cacahuete" checked');
    expect(html).toContain('name="drinks" value="Vino" checked');

    // The free text and the extra fields come back in their own boxes.
    expect(html).toContain("Marcos: grave");
    expect(html).toContain("Dancing Queen");
    expect(html).toContain("¡Con ganas!");
  });

  it("is closed to guests", async () => {
    await seedInvitation();
    const guestCookie = await loginAs("ana@example.com");
    const response = await postAdminRsvp(guestCookie, { invitation: "1", attending: "no" });
    expect(response.status).toBe(403);
  });
});

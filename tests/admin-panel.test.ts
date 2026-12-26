import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { buildRsvpCsv, listRsvpOverview, statusLabel } from "../src/lib/panel";
import { ADMIN, GUEST, getPage, loginAs, seedGuest } from "./helpers";

/** Seeds an invitation, optionally with an RSVP and confirmed attendees. */
async function seed(options: {
  id: number;
  label: string;
  maxSeats?: number;
  active?: number;
  attending?: boolean | null;
  attendees?: string[];
  dietaryNotes?: string;
  drinks?: string;
  song?: string;
  message?: string;
}): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO invitations (id, label, max_seats, active, source_key) VALUES (?1, ?2, ?3, ?4, ?5)",
  )
    .bind(
      options.id,
      options.label,
      options.maxSeats ?? 2,
      options.active ?? 1,
      `key:${options.id}`,
    )
    .run();
  if (options.attending !== undefined && options.attending !== null) {
    await env.DB.prepare(
      `INSERT INTO rsvps (invitation_id, attending, dietary_notes, drinks, song, message)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    )
      .bind(
        options.id,
        options.attending ? 1 : 0,
        options.dietaryNotes ?? null,
        options.drinks ?? null,
        options.song ?? null,
        options.message ?? null,
      )
      .run();
  }
  for (const name of options.attendees ?? []) {
    await env.DB.prepare("INSERT INTO attendees (invitation_id, name) VALUES (?1, ?2)")
      .bind(options.id, name)
      .run();
  }
}

describe("listRsvpOverview", () => {
  it("counts statuses, sums headcount and sorts pending first", async () => {
    await seed({
      id: 1,
      label: "Zeta Viene",
      attending: true,
      attendees: ["Zeta", "Compañero"],
      dietaryNotes: "Frutos secos",
    });
    await seed({ id: 2, label: "Beta Pendiente" }); // no RSVP
    await seed({ id: 3, label: "Alfa No", attending: false });
    await seed({
      id: 4,
      label: "Gamma Inactiva",
      active: 0,
      attending: true,
      attendees: ["Gamma"],
    });

    const overview = await listRsvpOverview(env.DB);

    // Inactive invitation 4 is excluded everywhere.
    expect(overview.totalInvitations).toBe(3);
    expect(overview.responded).toBe(2);
    expect(overview.attending).toBe(1);
    expect(overview.declined).toBe(1);
    expect(overview.pending).toBe(1);
    expect(overview.headcount).toBe(2);

    // Order: pendiente → sí → no.
    expect(overview.rows.map((r) => r.label)).toEqual(["Beta Pendiente", "Zeta Viene", "Alfa No"]);
    expect(overview.rows[1]?.attendees).toEqual(["Zeta", "Compañero"]);
    expect(overview.rows[1]?.dietaryNotes).toBe("Frutos secos");
  });

  it("handles an empty guest list", async () => {
    const overview = await listRsvpOverview(env.DB);
    expect(overview.totalInvitations).toBe(0);
    expect(overview.headcount).toBe(0);
    expect(overview.rows).toEqual([]);
  });
});

describe("buildRsvpCsv", () => {
  it("emits a header, one row per invitation, CRLF, and escapes commas", async () => {
    await seed({
      id: 1,
      label: 'Núñez, "Los 4"',
      attending: true,
      attendees: ["María", "Pedro"],
      dietaryNotes: "Frutos secos, lactosa",
    });
    await seed({ id: 2, label: "Ana Sola" });
    const csv = buildRsvpCsv(await listRsvpOverview(env.DB));

    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(
      "Invitación,Estado,Plazas,Confirmados,Nombres,Alergias e intolerancias,Bebidas,Canción,Mensaje",
    );
    expect(csv.endsWith("\r\n")).toBe(true);

    const nunez = lines.find((l) => l.includes("Núñez"));
    expect(nunez).toBe('"Núñez, ""Los 4""",Sí,2,2,María; Pedro,"Frutos secos, lactosa",,,');

    const ana = lines.find((l) => l.includes("Ana Sola"));
    expect(ana).toBe("Ana Sola,Pendiente,2,0,,,,,");
  });

  it("escapes the message so commas, quotes and newlines do not break the CSV", async () => {
    await seed({
      id: 1,
      label: "Ana Sola",
      attending: true,
      attendees: ["Ana"],
      dietaryNotes: "Alergias: Marisco",
      drinks: "Vino, Cerveza",
      song: "Dancing Queen",
      message: 'Nos vemos allí, "con ganas"\ny os dejo un beso',
    });
    const csv = buildRsvpCsv(await listRsvpOverview(env.DB));

    const lines = csv.split("\r\n");
    // A field only needs quoting when it holds a comma, a quote or a newline.
    // The dietary notes have a colon but nothing that breaks the CSV.
    expect(lines[1]).toBe(
      'Ana Sola,Sí,2,1,Ana,Alergias: Marisco,"Vino, Cerveza",Dancing Queen,"Nos vemos allí, ""con ganas""\ny os dejo un beso"',
    );

    // The quoted newline does not split the row: the record stays one row.
    const row = lines[1] ?? "";
    expect(row.replace(/""/g, '"').split("\n")).toHaveLength(2);
  });

  it("statusLabel maps the three states", () => {
    expect(statusLabel(true)).toBe("Sí");
    expect(statusLabel(false)).toBe("No");
    expect(statusLabel(null)).toBe("Pendiente");
  });
});

describe("/admin panel", () => {
  it("shows the stats and rows to an admin", async () => {
    await seed({
      id: 1,
      label: "Familia Prueba",
      attending: true,
      attendees: ["María", "Pedro"],
      dietaryNotes: "Frutos secos",
      drinks: "Vino, Cerveza",
      song: "Dancing Queen",
      message: "¡Con ganas!",
    });
    await seed({ id: 2, label: "Ana Pendiente" });
    const cookie = await loginAs(ADMIN);

    const response = await getPage("/admin", cookie);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Confirmaciones");
    expect(html).toContain("personas confirmadas");
    expect(html).toContain("1 de 2 invitaciones han respondido");
    expect(html).toContain("Familia Prueba");
    expect(html).toContain("María, Pedro");
    expect(html).toContain("Alergias e intolerancias:");
    expect(html).toContain("Frutos secos");
    // The new fields reach the panel too (PP-43).
    expect(html).toContain("Bebidas:");
    expect(html).toContain("Vino, Cerveza");
    expect(html).toContain("Canción:");
    expect(html).toContain("Dancing Queen");
    expect(html).toContain("Mensaje:");
    expect(html).toContain("¡Con ganas!");
    expect(html).toContain("Ana Pendiente");
    expect(html).toContain("Pendiente");
    expect(html).toContain("/admin/export");
  });

  it("forbids a guest", async () => {
    await seedGuest();
    const cookie = await loginAs(GUEST);
    const response = await getPage("/admin", cookie);
    expect(response.status).toBe(403);
  });
});

describe("/admin/export", () => {
  it("downloads the CSV for an admin", async () => {
    await seed({
      id: 1,
      label: "Familia Prueba",
      attending: true,
      attendees: ["María"],
      dietaryNotes: "Sin gluten",
    });
    const cookie = await loginAs(ADMIN);

    const response = await getPage("/admin/export", cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/csv");
    expect(response.headers.get("Content-Disposition")).toContain("attachment");
    expect(response.headers.get("Content-Disposition")).toContain("confirmaciones-");

    const body = await response.text();
    expect(body.split("\r\n")[0]).toBe(
      "Invitación,Estado,Plazas,Confirmados,Nombres,Alergias e intolerancias,Bebidas,Canción,Mensaje",
    );
    expect(body).toContain("Familia Prueba,Sí,2,1,María,Sin gluten");
  });

  it("forbids a guest and redirects an anonymous caller to login", async () => {
    await seedGuest();
    const guestCookie = await loginAs(GUEST);
    expect((await getPage("/admin/export", guestCookie)).status).toBe(403);

    const anonymous = await getPage("/admin/export");
    expect(anonymous.status).toBe(303);
    expect(anonymous.headers.get("Location")).toContain("/login");
  });
});

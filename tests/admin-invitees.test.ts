import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_INVITEE_FILTERS,
  matchesInviteeFilters,
  normalizeSearch,
  type InviteeFilters,
  type InviteeForFilter,
} from "../src/lib/invitee-filter";
import {
  ADMIN,
  GUEST,
  getPage,
  loginAs,
  mockOutbound,
  postForm,
  restoreFetch,
  seedGuest,
  type SentEmail,
} from "./helpers";

const sentEmails: SentEmail[] = [];
beforeEach(() => {
  sentEmails.length = 0;
  mockOutbound(sentEmails);
});
afterEach(() => restoreFetch());

const card = (overrides: Partial<InviteeForFilter> = {}): InviteeForFilter => ({
  search: "Familia Núñez María Pedro",
  status: "si",
  seats: 2,
  confirmed: 2,
  dietary: true,
  ...overrides,
});

const filters = (overrides: Partial<InviteeFilters> = {}): InviteeFilters => ({
  ...DEFAULT_INVITEE_FILTERS,
  ...overrides,
});

describe("matchesInviteeFilters", () => {
  it("matches everything with the default filters", () => {
    expect(matchesInviteeFilters(card(), filters())).toBe(true);
  });

  it("searches without accents or case", () => {
    expect(normalizeSearch("  Familia   NÚÑEZ ")).toBe("familia nunez");
    expect(matchesInviteeFilters(card(), filters({ search: "nunez" }))).toBe(true);
    expect(matchesInviteeFilters(card(), filters({ search: "MARIA" }))).toBe(true);
    expect(matchesInviteeFilters(card(), filters({ search: "pedro" }))).toBe(true);
    expect(matchesInviteeFilters(card(), filters({ search: "gomez" }))).toBe(false);
  });

  it("filters by status", () => {
    expect(matchesInviteeFilters(card({ status: "si" }), filters({ status: "si" }))).toBe(true);
    expect(matchesInviteeFilters(card({ status: "si" }), filters({ status: "no" }))).toBe(false);
    expect(
      matchesInviteeFilters(card({ status: "pendiente" }), filters({ status: "pendiente" })),
    ).toBe(true);
  });

  it("filters by seats, with 4+ meaning four or more", () => {
    expect(matchesInviteeFilters(card({ seats: 2 }), filters({ seats: "2" }))).toBe(true);
    expect(matchesInviteeFilters(card({ seats: 2 }), filters({ seats: "3" }))).toBe(false);
    expect(matchesInviteeFilters(card({ seats: 4 }), filters({ seats: "4+" }))).toBe(true);
    expect(matchesInviteeFilters(card({ seats: 6 }), filters({ seats: "4+" }))).toBe(true);
    expect(matchesInviteeFilters(card({ seats: 3 }), filters({ seats: "4+" }))).toBe(false);
  });

  it("filters by confirmed count, with 3+ meaning three or more", () => {
    expect(matchesInviteeFilters(card({ confirmed: 0 }), filters({ confirmed: "0" }))).toBe(true);
    expect(matchesInviteeFilters(card({ confirmed: 2 }), filters({ confirmed: "2" }))).toBe(true);
    expect(matchesInviteeFilters(card({ confirmed: 3 }), filters({ confirmed: "3+" }))).toBe(true);
    expect(matchesInviteeFilters(card({ confirmed: 2 }), filters({ confirmed: "3+" }))).toBe(false);
  });

  it("filters by dietary notes and combines every filter", () => {
    expect(matchesInviteeFilters(card({ dietary: true }), filters({ dietary: "con" }))).toBe(true);
    expect(matchesInviteeFilters(card({ dietary: false }), filters({ dietary: "con" }))).toBe(
      false,
    );

    const combined = filters({
      search: "nunez",
      status: "si",
      seats: "2",
      confirmed: "2",
      dietary: "con",
    });
    expect(matchesInviteeFilters(card(), combined)).toBe(true);
    expect(matchesInviteeFilters(card({ dietary: false }), combined)).toBe(false);
  });
});

async function seedInvitation(options: {
  id: number;
  label: string;
  emails?: string[];
  guests?: string[];
  maxSeats?: number;
  attending?: boolean | null;
  attendees?: string[];
  dietaryNotes?: string;
}): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO invitations (id, label, max_seats, active) VALUES (?1, ?2, ?3, 1)",
  )
    .bind(options.id, options.label, options.maxSeats ?? 2)
    .run();
  for (const email of options.emails ?? []) {
    await env.DB.prepare("INSERT INTO invitation_emails (email, invitation_id) VALUES (?1, ?2)")
      .bind(email, options.id)
      .run();
  }
  for (const [index, name] of (options.guests ?? []).entries()) {
    await env.DB.prepare("INSERT INTO guests (invitation_id, name, is_primary) VALUES (?1, ?2, ?3)")
      .bind(options.id, name, index === 0 ? 1 : 0)
      .run();
  }
  if (options.attending === true || options.attending === false) {
    await env.DB.prepare(
      "INSERT INTO rsvps (invitation_id, attending, dietary_notes) VALUES (?1, ?2, ?3)",
    )
      .bind(
        options.id,
        options.attending ? 1 : 0,
        options.attending ? (options.dietaryNotes ?? null) : null,
      )
      .run();
  }
  for (const name of options.attendees ?? []) {
    await env.DB.prepare("INSERT INTO attendees (invitation_id, name) VALUES (?1, ?2)")
      .bind(options.id, name)
      .run();
  }
}

describe("/admin invitee list", () => {
  it("renders the search bar, filter toolbar, bounded grid and card data", async () => {
    await seedInvitation({
      id: 1,
      label: "Familia Núñez",
      emails: ["ana@example.com"],
      guests: ["María Núñez", "Pedro Núñez"],
      maxSeats: 4,
      attending: true,
      attendees: ["María Núñez", "Pedro Núñez"],
      dietaryNotes: "Frutos secos",
    });
    await seedInvitation({
      id: 2,
      label: "Ana Pendiente",
      emails: ["pendiente@example.com"],
      guests: ["Ana Pérez"],
    });
    await seedInvitation({ id: 3, label: "Sin Correo", guests: ["Luis Sin Correo"] });

    const cookie = await loginAs(ADMIN);
    const response = await getPage("/admin", cookie);
    expect(response.status).toBe(200);
    const html = await response.text();

    expect(html).toContain('id="invitee-search"');
    expect(html).toContain('aria-label="Buscar invitados"');
    expect(html).toContain('id="filter-status"');
    expect(html).toContain('id="filter-seats"');
    expect(html).toContain('id="filter-confirmed"');
    expect(html).toContain('id="filter-dietary"');
    expect(html).toContain('id="invitee-clear"');
    expect(html).toContain("Mostrando 3 de 3 invitaciones");

    expect(html).toContain('class="invitee-scroll"');
    expect(html).toContain('id="invitees-list"');
    expect(html).toContain('class="invitee-list"');
    expect(html).toContain('class="invitee-item ');
    expect(html).toContain("data-invitee");
    expect(html).toContain('data-status="si"');
    expect(html).toContain('data-status="pendiente"');
    expect(html).toContain('data-seats="4"');
    expect(html).toContain('data-confirmed="2"');
    expect(html).toContain('data-dietary="con"');
    expect(html).toContain("María Núñez");
    expect(html).toContain("Pedro Núñez");
    expect(html).toContain("Frutos secos");

    // Action buttons: two invitations with email can be invited; one pending
    // invitation with email can be reminded (the no-email one cannot).
    expect(html).toContain("Enviar invitaciones (2)");
    expect(html).toContain("Enviar recordatorios (1)");
    expect(html).toContain('href="/admin?accion=invitaciones"');
    expect(html).toContain('href="/admin?accion=recordatorios"');
  });

  it("shows the confirmation step before sending invites", async () => {
    await seedInvitation({ id: 1, label: "Pareja A", emails: ["a@example.com", "b@example.com"] });
    await seedInvitation({ id: 2, label: "Sin Correo" });

    const cookie = await loginAs(ADMIN);
    const html = await (await getPage("/admin?accion=invitaciones", cookie)).text();

    expect(html).toContain("Enviar invitaciones");
    expect(html).toContain("Se enviarán");
    expect(html).toMatch(/1<\/strong>\s*invitación/);
    expect(html).toMatch(/2<\/strong>\s*direcciones de correo/);
    expect(html).toContain('name="action" value="enviar-invitaciones"');
    expect(html).toContain("Confirmar envío");
    expect(html).toContain("Cancelar");
    // The confirmation alone sends nothing.
    expect(sentEmails).toHaveLength(0);
  });

  it("sends invitations on POST, reports counts and skips them on a second POST", async () => {
    await seedInvitation({ id: 1, label: "Pareja A", emails: ["a@example.com", "b@example.com"] });
    await seedInvitation({ id: 2, label: "Sin Correo" });
    const cookie = await loginAs(ADMIN);

    const first = await postForm("/admin", { action: "enviar-invitaciones" }, cookie);
    expect(first.status).toBe(303);
    const location = new URL(first.headers.get("Location") ?? "", "http://localhost");
    expect(location.pathname).toBe("/admin");
    expect(location.searchParams.get("envio")).toBe("invitacion");
    expect(location.searchParams.get("enviados")).toBe("1");
    expect(location.searchParams.get("fallidos")).toBe("0");
    expect(location.searchParams.get("sincorreo")).toBe("1");

    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]?.to).toEqual(["a@example.com", "b@example.com"]);

    const notice = await (await getPage(`${location.pathname}${location.search}`, cookie)).text();
    expect(notice).toContain("Se ha enviado 1 invitación.");
    expect(notice).toContain("1 sin correo");

    const second = await postForm("/admin", { action: "enviar-invitaciones" }, cookie);
    expect(second.status).toBe(303);
    const secondLocation = new URL(second.headers.get("Location") ?? "", "http://localhost");
    expect(secondLocation.searchParams.get("enviados")).toBe("0");
    expect(secondLocation.searchParams.get("omitidos")).toBe("1");
    expect(sentEmails).toHaveLength(1);
  });

  it("sends reminders only to pending invitations", async () => {
    await seedInvitation({ id: 1, label: "Pendiente", emails: ["p@example.com"] });
    await seedInvitation({
      id: 2,
      label: "Confirmado",
      emails: ["si@example.com"],
      attending: true,
      attendees: ["Confirmado"],
    });
    const cookie = await loginAs(ADMIN);

    const response = await postForm("/admin", { action: "enviar-recordatorios" }, cookie);
    expect(response.status).toBe(303);
    const location = new URL(response.headers.get("Location") ?? "", "http://localhost");
    expect(location.searchParams.get("envio")).toBe("recordatorio");
    expect(location.searchParams.get("enviados")).toBe("1");

    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]?.to).toEqual(["p@example.com"]);
    expect(sentEmails[0]?.subject).toContain("Recordatorio");
  });

  it("does not let a guest send mail", async () => {
    await seedGuest();
    const cookie = await loginAs(GUEST);
    const response = await postForm("/admin", { action: "enviar-invitaciones" }, cookie);
    expect(response.status).toBe(403);
    expect(sentEmails).toHaveLength(0);
  });
});

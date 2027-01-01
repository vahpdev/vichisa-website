import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readInvitationDetail } from "../src/lib/admin-invitees";
import { createInvitationLink } from "../src/lib/auth/invitation-links";
import { planInvitationMails } from "../src/lib/invitation-mail";
import { isSameOriginRequest } from "../src/lib/http";
import {
  ADMIN,
  CODE,
  GUEST,
  getPage,
  loginAs,
  mockOutbound,
  postForm,
  restoreFetch,
  seedCode,
  type SentEmail,
} from "./helpers";

const sentEmails: SentEmail[] = [];
beforeEach(() => {
  sentEmails.length = 0;
  mockOutbound(sentEmails);
});
afterEach(() => restoreFetch());

async function seedGroup(options: {
  id: number;
  label: string;
  maxSeats?: number;
  active?: number;
  sourceKey?: string | null;
  emails?: string[];
  guests?: string[];
  attending?: boolean | null;
  attendees?: string[];
}): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO invitations (id, label, max_seats, active, source_key) VALUES (?1, ?2, ?3, ?4, ?5)",
  )
    .bind(
      options.id,
      options.label,
      options.maxSeats ?? 4,
      options.active ?? 1,
      options.sourceKey === undefined ? `sheet:${options.id}` : options.sourceKey,
    )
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
    await env.DB.prepare("INSERT INTO rsvps (invitation_id, attending) VALUES (?1, ?2)")
      .bind(options.id, options.attending ? 1 : 0)
      .run();
  }
  for (const name of options.attendees ?? []) {
    await env.DB.prepare("INSERT INTO attendees (invitation_id, name) VALUES (?1, ?2)")
      .bind(options.id, name)
      .run();
  }
}

/** Builds a POST body pre-filled from the current database rows. */
async function editPayload(
  id: number,
  overrides: Record<string, string | string[]> = {},
): Promise<Record<string, string | string[]>> {
  const detail = await readInvitationDetail(env.DB, id);
  if (!detail) throw new Error(`No invitation ${id}`);
  return {
    action: "save",
    invitation: String(id),
    label: detail.label,
    maxSeats: String(detail.maxSeats),
    memberKey: detail.members.map((m) => `id:${m.id}`),
    memberName: detail.members.map((m) => m.name),
    primaryKey: `id:${detail.members.find((m) => m.isPrimary)?.id ?? detail.members[0]?.id ?? 0}`,
    memberRemove: [],
    emailKey: detail.emails,
    emailValue: detail.emails,
    emailRemove: [],
    ...overrides,
  };
}

function locationOf(response: Response): URL {
  return new URL(response.headers.get("Location") ?? "", "http://localhost");
}

async function memberRows(id: number) {
  const { results } = await env.DB.prepare(
    "SELECT id, name, is_primary FROM guests WHERE invitation_id = ?1 ORDER BY id",
  )
    .bind(id)
    .all<{ id: number; name: string; is_primary: number }>();
  return results ?? [];
}

async function attendeeNames(id: number): Promise<string[]> {
  const detail = await readInvitationDetail(env.DB, id);
  return detail?.attendees ?? [];
}

async function emailList(id: number): Promise<string[]> {
  const { results } = await env.DB.prepare(
    "SELECT email FROM invitation_emails WHERE invitation_id = ?1 ORDER BY email",
  )
    .bind(id)
    .all<{ email: string }>();
  return (results ?? []).map((r) => r.email);
}

async function postWithOrigin(
  path: string,
  data: Record<string, string>,
  cookie: string,
  origin: string,
) {
  const body = new URLSearchParams(data);
  return SELF.fetch(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: origin,
      "Sec-Fetch-Site": "cross-site",
      Cookie: cookie,
    },
    body: body.toString(),
    redirect: "manual",
  });
}

describe("gating and CSRF on invitee edit and delete", () => {
  it("redirects anonymous callers and returns 403 for guests on both routes and actions", async () => {
    await seedGroup({ id: 1, label: "Grupo Uno", guests: ["Uno"], emails: [GUEST] });
    const guestCookie = await loginAs(GUEST);

    const anonGet = await getPage("/admin/invitados?id=1");
    expect(anonGet.status).toBe(303);
    expect(anonGet.headers.get("Location")).toContain("/login");

    expect((await getPage("/admin/invitados?id=1", guestCookie)).status).toBe(403);
    expect((await postForm("/admin/invitados", await editPayload(1), guestCookie)).status).toBe(
      403,
    );

    for (const action of ["confirmar-baja", "reactivar"]) {
      expect((await postForm("/admin", { action, invitation: "1" }, guestCookie)).status).toBe(403);
    }
  });

  it("rejects cross-origin POSTs without changing anything", async () => {
    await seedGroup({ id: 1, label: "Original", guests: ["Uno"] });
    const cookie = await loginAs(ADMIN);

    const edit = await postWithOrigin(
      "/admin/invitados",
      { action: "save", invitation: "1", label: "Cambiado", maxSeats: "2" },
      cookie,
      "https://evil.example",
    );
    // Astro checkOrigin rejects cross-origin form POSTs with 403 first.
    expect(edit.status).toBe(403);

    const del = await postWithOrigin(
      "/admin",
      { action: "confirmar-baja", invitation: "1" },
      cookie,
      "https://evil.example",
    );
    expect(del.status).toBe(403);

    // Second layer inside our handlers also refuses mismatched origins.
    expect(
      isSameOriginRequest(
        new Request("http://localhost/admin/invitados", {
          method: "POST",
          headers: { Origin: "https://evil.example" },
        }),
      ),
    ).toBe(false);

    const row = await env.DB.prepare("SELECT label, active FROM invitations WHERE id = 1").first<{
      label: string;
      active: number;
    }>();
    expect(row).toEqual({ label: "Original", active: 1 });
  });

  it("redirects to /admin with an error when the invitation does not exist", async () => {
    const cookie = await loginAs(ADMIN);
    const missing = await getPage("/admin/invitados?id=999", cookie);
    expect(locationOf(missing).pathname).toBe("/admin");
    expect(locationOf(missing).searchParams.get("error")).toBe("invitacion");

    const bad = await postForm(
      "/admin/invitados",
      { action: "save", invitation: "abc", label: "X", maxSeats: "1" },
      cookie,
    );
    expect(locationOf(bad).searchParams.get("error")).toBe("invitacion");
  });
});

describe("/admin/invitados page and saving edits", () => {
  it("pre-fills the form for an admin, with links from the panel rows", async () => {
    await seedGroup({
      id: 1,
      label: "Familia López",
      maxSeats: 3,
      emails: ["familia@example.com"],
      guests: ["Ana López", "Pedro López"],
    });
    const cookie = await loginAs(ADMIN);

    const panelHtml = await (await getPage("/admin", cookie)).text();
    expect(panelHtml).toContain('href="/admin/invitados?id=1"');
    expect(panelHtml).toContain('href="/admin?baja=1"');

    const page = await getPage("/admin/invitados?id=1", cookie);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('value="Familia López"');
    expect(html).toContain('value="3"');
    expect(html).toContain('value="Ana López"');
    expect(html).toContain('value="Pedro López"');
    expect(html).toContain('value="familia@example.com"');
    expect(html).toContain('name="action" value="save"');
  });

  it("updates group, members, primary and emails atomically, keeping attendees consistent", async () => {
    await seedGroup({
      id: 1,
      label: "Ana López",
      maxSeats: 4,
      emails: ["ana@example.com", "segundo@example.com"],
      guests: ["Ana López", "Pedro López"],
      attending: true,
      attendees: ["Ana López", "Pedro López"],
    });
    const adminCookie = await loginAs(ADMIN);
    const oldGuestCookie = await loginAs("ana@example.com");
    expect((await getPage("/rsvp", oldGuestCookie)).status).toBe(200);

    const [m1, m2] = await memberRows(1);
    const payload = await editPayload(1, {
      label: "Ana López", // unchanged in the form -> follows the primary rename
      maxSeats: "3",
      memberKey: [`id:${m1!.id}`, `id:${m2!.id}`, "new:0", "new:1"],
      memberName: ["  Ana   García ", "Pedro López", "Bea López", ""],
      primaryKey: `id:${m1!.id}`,
      emailKey: ["ana@example.com", "segundo@example.com", "", ""],
      emailValue: ["Ana.Nueva@Example.com ", "segundo@example.com", "extra@example.com", ""],
    });

    const response = await postForm("/admin/invitados", payload, adminCookie);
    expect(response.status).toBe(303);
    const loc = locationOf(response);
    expect(loc.pathname).toBe("/admin/invitados");
    expect(loc.searchParams.get("id")).toBe("1");
    expect(loc.searchParams.get("guardado")).toBe("1");

    const group = await env.DB.prepare(
      "SELECT label, max_seats, manual_override FROM invitations WHERE id = 1",
    ).first<{ label: string; max_seats: number; manual_override: number }>();
    expect(group).toEqual({ label: "Ana García", max_seats: 3, manual_override: 1 });

    const members = await memberRows(1);
    expect(members.map((m) => [m.name, m.is_primary])).toEqual([
      ["Ana García", 1],
      ["Pedro López", 0],
      ["Bea López", 0],
    ]);

    // Ana's confirmed name follows the rename; Bea is not auto-confirmed.
    expect(await attendeeNames(1)).toEqual(["Ana García", "Pedro López"]);
    expect(await emailList(1)).toEqual([
      "ana.nueva@example.com",
      "extra@example.com",
      "segundo@example.com",
    ]);

    // RSVP answer itself was not rewritten and no RSVP notification was sent.
    expect(
      await env.DB.prepare("SELECT attending FROM rsvps WHERE invitation_id = 1").first(),
    ).toEqual({ attending: 1 });
    expect(sentEmails).toHaveLength(0);

    // The replaced email lost access (old session revoked); the new email can log in.
    expect(
      await env.DB.prepare(
        "SELECT revoked_at FROM sessions WHERE email = 'ana@example.com' ORDER BY created_at DESC LIMIT 1",
      ).first<{ revoked_at: string | null }>(),
    ).toEqual({ revoked_at: expect.any(String) });
    const oldRetry = await getPage("/rsvp", oldGuestCookie);
    expect(oldRetry.status).toBe(303);
    expect(oldRetry.headers.get("Location")).toContain("/login");

    const newGuestCookie = await loginAs("ana.nueva@example.com");
    expect((await getPage("/rsvp", newGuestCookie)).status).toBe(200);

    // Panel shows the manual-override badge.
    const panelHtml = await (await getPage("/admin", adminCookie)).text();
    expect(panelHtml).toContain("Editado a mano");
  });

  it("supports changing the primary guest and removing a confirmed member plus the primary", async () => {
    await seedGroup({
      id: 1,
      label: "Custom Label",
      guests: ["Uno", "Dos", "Tres"],
      attending: true,
      attendees: ["Uno", "Dos"],
    });
    const cookie = await loginAs(ADMIN);
    const [m1, m2, m3] = await memberRows(1);

    // 1) Just change primary to "Dos".
    const p1 = await editPayload(1, { primaryKey: `id:${m2!.id}` });
    expect((await postForm("/admin/invitados", p1, cookie)).status).toBe(303);
    let members = await memberRows(1);
    expect(members.map((m) => [m.name, m.is_primary])).toEqual([
      ["Uno", 0],
      ["Dos", 1],
      ["Tres", 0],
    ]);

    // 2) Remove "Uno" (confirmed) and "Tres" (not confirmed); keep "Dos" primary.
    const p2 = await editPayload(1, {
      memberRemove: [`id:${m1!.id}`, `id:${m3!.id}`],
      primaryKey: `id:${m2!.id}`,
    });
    expect((await postForm("/admin/invitados", p2, cookie)).status).toBe(303);
    members = await memberRows(1);
    expect(members.map((m) => [m.name, m.is_primary])).toEqual([["Dos", 1]]);
    expect(await attendeeNames(1)).toEqual(["Dos"]);
  });

  it("allows removing every email from a group (link-only guests)", async () => {
    await seedGroup({
      id: 1,
      label: "Sin Email",
      emails: ["a@example.com", "b@example.com"],
      guests: ["A"],
    });
    const cookie = await loginAs(ADMIN);
    const payload = await editPayload(1, {
      emailRemove: ["a@example.com", "b@example.com"],
    });
    const response = await postForm("/admin/invitados", payload, cookie);
    expect(locationOf(response).searchParams.get("guardado")).toBe("1");
    expect(await emailList(1)).toEqual([]);
  });

  it("ignores tampered member keys belonging to other groups", async () => {
    await seedGroup({ id: 1, label: "G1", guests: ["Uno"] });
    await seedGroup({ id: 2, label: "G2", guests: ["Intocable"] });
    const cookie = await loginAs(ADMIN);
    const otherMember = (await memberRows(2))[0]!;

    const payload = await editPayload(1, {
      memberKey: ["id:" + (await memberRows(1))[0]!.id, `id:${otherMember.id}`],
      memberName: ["Uno Editado", "Hackeado"],
      memberRemove: [`id:${otherMember.id}`],
    });
    const response = await postForm("/admin/invitados", payload, cookie);
    expect(locationOf(response).searchParams.get("guardado")).toBe("1");

    expect((await memberRows(2)).map((m) => m.name)).toEqual(["Intocable"]);
    expect((await memberRows(1)).map((m) => m.name)).toEqual(["Uno Editado"]);
  });

  it("rejects invalid edits with specific error codes and writes nothing on failure", async () => {
    await seedGroup({
      id: 1,
      label: "Grupo A",
      maxSeats: 4,
      emails: ["a@example.com"],
      guests: ["Ana", "Bea"],
      attending: true,
      attendees: ["Ana", "Bea"],
    });
    await seedGroup({ id: 2, label: "Grupo B", emails: ["otro@example.com"], guests: ["Otro"] });
    const cookie = await loginAs(ADMIN);
    const [m1, m2] = await memberRows(1);
    const k1 = `id:${m1!.id}`;
    const k2 = `id:${m2!.id}`;

    const cases: { name: string; patch: Record<string, string | string[]>; error: string }[] = [
      { name: "plazas below confirmed", patch: { maxSeats: "1" }, error: "plazas" },
      { name: "zero seats", patch: { maxSeats: "0" }, error: "plazas" },
      { name: "non-integer seats", patch: { maxSeats: "2.5" }, error: "plazas" },
      { name: "trailing junk seats", patch: { maxSeats: "2abc" }, error: "plazas" },
      { name: "blank label", patch: { label: "   " }, error: "label" },
      { name: "long label", patch: { label: "x".repeat(161) }, error: "label" },
      { name: "remove all members", patch: { memberRemove: [k1, k2] }, error: "miembros" },
      {
        name: "existing member blank without remove",
        patch: { memberName: ["Ana", ""] },
        error: "miembro-vacio",
      },
      {
        name: "overlong member name",
        patch: { memberName: ["Ana", "x".repeat(121)] },
        error: "nombre",
      },
      {
        name: "duplicate member names",
        patch: { memberName: ["Ana", "  Ana "], memberKey: [k1, "new:0"], memberRemove: [k2] },
        error: "miembro-duplicado",
      },
      {
        name: "leaving attending group with zero confirmed",
        patch: {
          memberKey: [k1, k2, "new:0"],
          memberRemove: [k1, k2],
          memberName: ["", "", "Carla"],
        },
        error: "nadie",
      },
      {
        name: "invalid new email",
        patch: { emailKey: ["a@example.com", ""], emailValue: ["a@example.com", "no-correo"] },
        error: "correo",
      },
      {
        name: "blank existing email without remove",
        patch: { emailValue: [""] },
        error: "correo",
      },
      {
        name: "email owned by another group",
        patch: {
          emailKey: ["a@example.com", ""],
          emailValue: ["a@example.com", "OTRO@example.com"],
        },
        error: "correo-duplicado",
      },
      {
        name: "duplicate email inside form",
        patch: { emailKey: ["a@example.com", ""], emailValue: ["a@example.com", "A@example.com"] },
        error: "correo-duplicado",
      },
    ];

    for (const c of cases) {
      const beforeGuests = await memberRows(1);
      const beforeEmails = await emailList(1);
      const response = await postForm("/admin/invitados", await editPayload(1, c.patch), cookie);
      expect(response.status, c.name).toBe(303);
      expect(locationOf(response).searchParams.get("error"), c.name).toBe(c.error);
      expect(locationOf(response).searchParams.get("guardado"), c.name).toBeNull();

      expect(await memberRows(1), c.name).toEqual(beforeGuests);
      expect(await emailList(1), c.name).toEqual(beforeEmails);
      expect(await attendeeNames(1), c.name).toEqual(["Ana", "Bea"]);
      expect(
        await env.DB.prepare("SELECT manual_override FROM invitations WHERE id = 1").first(),
        c.name,
      ).toEqual({ manual_override: 0 });
    }
  });

  it("revokes sessions and auth codes of removed emails", async () => {
    await seedGroup({ id: 1, label: "G", emails: ["victima@example.com"], guests: ["V"] });
    await loginAs("victima@example.com"); // leaves an auth_codes row (consumed) and a live session
    const liveBefore = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM sessions WHERE email = 'victima@example.com' AND revoked_at IS NULL",
    ).first<{ n: number }>();
    expect(liveBefore?.n).toBe(1);

    const cookie = await loginAs(ADMIN);
    const response = await postForm(
      "/admin/invitados",
      await editPayload(1, { emailRemove: ["victima@example.com"] }),
      cookie,
    );
    expect(locationOf(response).searchParams.get("guardado")).toBe("1");
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM sessions WHERE email = 'victima@example.com' AND revoked_at IS NULL",
      ).first<{ n: number }>(),
    ).toEqual({ n: 0 });
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM auth_codes WHERE email = 'victima@example.com'",
      ).first(),
    ).toEqual({ n: 0 });
  });
});

describe("deactivate (Eliminar) and reactivate from /admin", () => {
  it("confirms first, then deactivates (revoking access everywhere) and reactivates cleanly", async () => {
    await seedGroup({
      id: 1,
      label: "Familia Borrada",
      emails: ["borrada@example.com"],
      guests: ["Borrada Uno"],
      attending: true,
      attendees: ["Borrada Uno"],
    });
    await seedGroup({ id: 2, label: "Familia Activa", guests: ["Activa"] });
    const token = await createInvitationLink(env.DB, 1);
    const adminCookie = await loginAs(ADMIN);
    const guestCookie = await loginAs("borrada@example.com");
    expect((await getPage("/rsvp", guestCookie)).status).toBe(200);

    // Step 1: GET confirmation box changes nothing.
    const confirmPage = await getPage("/admin?baja=1", adminCookie);
    expect(confirmPage.status).toBe(200);
    const confirmHtml = await confirmPage.text();
    expect(confirmHtml).toContain("Confirmar eliminación");
    expect(confirmHtml).toContain("Vas a quitar a");
    expect(confirmHtml).toContain("Familia Borrada");
    expect(await env.DB.prepare("SELECT active FROM invitations WHERE id = 1").first()).toEqual({
      active: 1,
    });

    // Step 2: POST confirmar-baja.
    const removed = await postForm(
      "/admin",
      { action: "confirmar-baja", invitation: "1" },
      adminCookie,
    );
    expect(removed.status).toBe(303);
    expect(locationOf(removed).searchParams.get("eliminado")).toBe("1");

    // Soft-deleted: row + RSVP survive, flags set.
    const row = await env.DB.prepare(
      "SELECT active, admin_removed, manual_override FROM invitations WHERE id = 1",
    ).first();
    expect(row).toEqual({ active: 0, admin_removed: 1, manual_override: 1 });
    expect(
      await env.DB.prepare("SELECT attending FROM rsvps WHERE invitation_id = 1").first(),
    ).toEqual({
      attending: 1,
    });
    expect(await attendeeNames(1)).toEqual(["Borrada Uno"]);

    // Guest session is cut on the very next request.
    const cutSession = await getPage("/rsvp", guestCookie);
    expect(cutSession.status).toBe(303);
    expect(cutSession.headers.get("Location")).toContain("/login");

    // Invitation link no longer exchanges for a session.
    const linkAttempt = await getPage(`/invitacion?token=${token}`);
    expect(linkAttempt.status).toBe(303);
    expect(linkAttempt.headers.get("Location")).toContain("/login");
    expect(linkAttempt.headers.get("Set-Cookie")).toBeNull();

    // New email code verification also fails closed: no session is minted.
    await seedCode("borrada@example.com");
    const verifyAttempt = await postForm("/api/auth/verify", {
      email: "borrada@example.com",
      code: CODE,
      next: "/rsvp",
    });
    expect(verifyAttempt.headers.get("Location")).toContain("error=codigo");
    expect(verifyAttempt.headers.get("Set-Cookie")).toBeNull();

    // Hidden from active panel stats and CSV, and excluded from bulk mail even if selected.
    const panelHtml = await (await getPage("/admin", adminCookie)).text();
    expect(panelHtml).not.toContain("Familia Borrada");
    expect(panelHtml).toContain("Ver eliminados (1)");
    expect(panelHtml).toContain("0 de 1 invitaciones han respondido");
    expect(panelHtml).toMatch(/<strong[^>]*>0<\/strong>\s*personas confirmadas/);

    const csv = await (await getPage("/admin/export", adminCookie)).text();
    expect(csv).not.toContain("Familia Borrada");
    expect(csv).toContain("Familia Activa");

    const mailPlan = await planInvitationMails(env.DB, "invitacion", Date.now(), [1]);
    expect(mailPlan.eligible).toHaveLength(0);

    // Shown under "Ver eliminados" with Reactivar, and without a mail checkbox.
    const delHtml = await (await getPage("/admin?eliminados=1", adminCookie)).text();
    expect(delHtml).toContain("Familia Borrada");
    expect(delHtml).toContain("Eliminados (1)");
    expect(delHtml).toContain("Reactivar");
    expect(delHtml).toContain("Ocultar eliminados");
    const checkboxCount = (delHtml.match(/type="checkbox" name="invitation"/g) ?? []).length;
    expect(checkboxCount).toBe(1); // only Familia Activa

    // Deactivated edit page loads and offers Reactivate.
    const editInactive = await getPage("/admin/invitados?id=1", adminCookie);
    expect(editInactive.status).toBe(200);
    expect(await editInactive.text()).toContain("Reactivar invitación");

    // Reactivate from the edit page (volver=editar).
    const reactivated = await postForm(
      "/admin",
      { action: "reactivar", invitation: "1", volver: "editar" },
      adminCookie,
    );
    expect(reactivated.status).toBe(303);
    expect(reactivated.headers.get("Location")).toBe("/admin/invitados?id=1");
    expect(
      await env.DB.prepare(
        "SELECT active, admin_removed, manual_override FROM invitations WHERE id = 1",
      ).first(),
    ).toEqual({ active: 1, admin_removed: 0, manual_override: 1 });

    // Old session works again because it was never destroyed, only inactive-gated.
    expect((await getPage("/rsvp", guestCookie)).status).toBe(200);
    const backOnPanel = await (await getPage("/admin", adminCookie)).text();
    expect(backOnPanel).toContain("Familia Borrada");

    // Unknown ids redirect with a clean error instead of throwing.
    const bogus = await postForm(
      "/admin",
      { action: "confirmar-baja", invitation: "999" },
      adminCookie,
    );
    expect(locationOf(bogus).searchParams.get("error")).toBe("invitacion");
  });

  it("still deactivates when no mail checkboxes are selected and works without rsvpOpen coupling", async () => {
    await seedGroup({ id: 1, label: "Solo Baja", guests: ["A"] });
    const cookie = await loginAs(ADMIN);
    const response = await postForm(
      "/admin",
      { action: "confirmar-baja", invitation: "1" },
      cookie,
    );
    expect(locationOf(response).searchParams.get("error")).toBeNull();
    expect(locationOf(response).searchParams.get("eliminado")).toBe("1");
  });

  it("renders a single container box and keeps forms free of extra card chrome", async () => {
    await seedGroup({ id: 1, label: "Uno", guests: ["Uno"] });
    const cookie = await loginAs(ADMIN);
    const html = await (await getPage("/admin", cookie)).text();

    // Only one bordered container wraps the toolbar: .invitee-box, not a <form>.
    const boxIndex = html.indexOf('class="invitee-box"');
    const formIndex = html.indexOf('id="invitee-select-form"');
    expect(boxIndex).toBeGreaterThan(-1);
    expect(formIndex).toBeGreaterThan(-1);
    expect(formIndex).toBeLessThan(boxIndex);
    // Standalone empty form: nothing between its tags.
    expect(html).toMatch(/id="invitee-select-form"[^>]*><\/form>/);
    expect(html).toContain('form="invitee-select-form"');
  });
});

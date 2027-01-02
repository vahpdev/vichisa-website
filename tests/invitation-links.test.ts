import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createInvitationLink, resolveInvitationLink } from "../src/lib/auth/invitation-links";
import {
  ADMIN,
  getPage,
  loginAs,
  mockOutbound,
  postForm,
  restoreFetch,
  sessionCookie,
  type SentEmail,
} from "./helpers";

const sentEmails: SentEmail[] = [];
beforeEach(() => {
  sentEmails.length = 0;
  mockOutbound(sentEmails);
});
afterEach(() => restoreFetch());

async function seedInvitation() {
  await env.DB.prepare(
    "INSERT INTO invitations (id, label, max_seats, active) VALUES (1, 'Sin Correo', 2, 1)",
  ).run();
  await env.DB.prepare(
    "INSERT INTO guests (invitation_id, name, is_primary) VALUES (1, 'Invitado Sin Correo', 1)",
  ).run();
}

describe("invitation links", () => {
  it("resolves only live tokens on active invitations", async () => {
    await seedInvitation();
    const token = await createInvitationLink(env.DB, 1);
    expect(await resolveInvitationLink(env.DB, token)).toBe(1);
    expect(await resolveInvitationLink(env.DB, "token-inventado-que-no-existe")).toBeNull();

    await env.DB.prepare("UPDATE invitations SET active = 0 WHERE id = 1").run();
    expect(await resolveInvitationLink(env.DB, token)).toBeNull();
  });

  it("logs a guest in without email and revoking kills link and session", async () => {
    await seedInvitation();
    const adminCookie = await loginAs(ADMIN);

    const created = await postForm(
      "/admin/enlaces",
      { action: "create", invitation: "1" },
      adminCookie,
    );
    expect(created.status).toBe(303);
    const location = created.headers.get("Location") ?? "";
    const newLink = new URL(location, "http://localhost").searchParams.get("nuevo");
    expect(newLink).toBeTruthy();
    const token = new URL(newLink ?? "").searchParams.get("token") ?? "";
    expect(token.length).toBeGreaterThan(20);

    const exchange = await getPage(`/invitacion?token=${encodeURIComponent(token)}`);
    expect(exchange.status).toBe(303);
    // PP-64 · the guest lands on Inicio, the top of the single page.
    expect(exchange.headers.get("Location")).toBe("/");
    const guestCookie = sessionCookie(exchange);

    const home = await getPage("/", guestCookie);
    expect(home.status).toBe(200);
    expect(await home.text()).toContain("Invitado Sin Correo");

    const rsvp = await getPage("/rsvp", guestCookie);
    expect(rsvp.status).toBe(200);
    expect(await rsvp.text()).toContain("Invitado Sin Correo");

    const row = await env.DB.prepare("SELECT id FROM invitation_tokens").first<{ id: number }>();
    const revoked = await postForm(
      "/admin/enlaces",
      { action: "revoke", id: String(row?.id) },
      adminCookie,
    );
    expect(revoked.status).toBe(303);

    const reused = await getPage(`/invitacion?token=${encodeURIComponent(token)}`);
    expect(reused.headers.get("Location")).toBe("/login?error=enlace");
    expect(reused.headers.get("Set-Cookie")).toBeNull();

    // The session the link had already minted is revoked too.
    const after = await getPage("/rsvp", guestCookie);
    expect(after.status).toBe(303);
    expect(after.headers.get("Location")).toContain("/login");
  });

  it("does not let a guest manage links", async () => {
    await seedInvitation();
    await env.DB.prepare(
      "INSERT INTO invitation_emails (email, invitation_id) VALUES ('ana@example.com', 1)",
    ).run();
    const guestCookie = await loginAs("ana@example.com");
    const response = await postForm(
      "/admin/enlaces",
      { action: "create", invitation: "1" },
      guestCookie,
    );
    expect(response.status).toBe(403);
    expect(
      await env.DB.prepare("SELECT COUNT(*) AS n FROM invitation_tokens").first<{ n: number }>(),
    ).toEqual({ n: 0 });
  });
});

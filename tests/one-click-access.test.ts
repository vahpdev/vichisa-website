import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { resolveInvitationLink } from "../src/lib/auth/invitation-links";
import { sendInvitationMails } from "../src/lib/invitation-mail";
import {
  ADMIN,
  CODE,
  getPage,
  loginAs,
  mockOutbound,
  postForm,
  restoreFetch,
  seedCode,
  sessionCookie,
  type SentEmail,
} from "./helpers";

/**
 * PP-64 · one-click access.
 *
 * The invitation email carries an access link. Clicking it puts the guest
 * inside the site, on Inicio, with their invitation already attached. The
 * 6-digit code stays as the fallback for when the link does not work.
 */

const sentEmails: SentEmail[] = [];
const NOW = Date.parse("2026-12-01T10:00:00.000Z");

beforeEach(() => {
  sentEmails.length = 0;
  mockOutbound(sentEmails);
});
afterEach(() => restoreFetch());

async function seedInvitation(
  id: number,
  label: string,
  emails: string[] = [],
  active = 1,
): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO invitations (id, label, max_seats, active) VALUES (?1, ?2, 2, ?3)",
  )
    .bind(id, label, active)
    .run();
  for (const email of emails) {
    await env.DB.prepare("INSERT INTO invitation_emails (email, invitation_id) VALUES (?1, ?2)")
      .bind(email, id)
      .run();
  }
  await env.DB.prepare("INSERT INTO guests (invitation_id, name, is_primary) VALUES (?1, ?2, 1)")
    .bind(id, `${label} Invitado`)
    .run();
}

/** Pulls the access link out of an email body. */
function accessLink(mail: SentEmail): string {
  const match = /href="(https:\/\/vichisa\.com\/invitacion\?token=[^"]+)"/.exec(mail.html);
  if (!match?.[1]) throw new Error(`No access link in: ${mail.html.slice(0, 400)}`);
  return match[1].replace(/&amp;/g, "&");
}

describe("PP-64 · one-click access from the invitation email", () => {
  it("sends an access link in the invitation email and keeps the button wording", async () => {
    await seedInvitation(1, "Familia Uno", ["uno@example.com"]);

    const result = await sendInvitationMails(env, "invitacion", false, NOW);
    expect(result).toMatchObject({ sent: 1, failed: 0 });

    const mail = sentEmails[0];
    expect(mail?.subject).toBe("Invitación de boda - Isabel America y Vicente Andrés");
    // The button keeps its wording; only the target changes.
    expect(mail?.html).toContain(">Confirmar asistencia</a>");
    expect(mail?.html).toContain('href="https://vichisa.com/invitacion?token=');
    expect(mail?.html).not.toContain('href="https://vichisa.com/rsvp"');
    expect(mail?.text).toContain("https://vichisa.com/invitacion?token=");
    // The login line stays as the explicit fallback.
    expect(mail?.html).toContain("Si el enlace no funciona");
  });

  it("lands the guest on Inicio with their invitation attached", async () => {
    await seedInvitation(1, "Familia Dos", ["dos@example.com"]);

    await sendInvitationMails(env, "invitacion", false, NOW);
    const link = accessLink(sentEmails[0]!);

    const exchange = await getPage(link.replace("https://vichisa.com", ""));
    expect(exchange.status).toBe(303);
    // Inicio, the top of the single page.
    expect(exchange.headers.get("Location")).toBe("/");
    const cookie = sessionCookie(exchange);

    const home = await getPage("/", cookie);
    expect(home.status).toBe(200);
    const html = await home.text();
    // The guest is signed in and their own invitation is on the page.
    expect(html).toContain("Familia Dos Invitado");
    expect(html).toContain("Tu invitación (<strong>Familia Dos</strong>)");
    // The page opens on Inicio: the palette starts at "inicio" and there is no
    // scroll-to-section script (that only runs for the legacy section paths).
    expect(html).toContain('data-page="inicio"');
    expect(html).not.toContain("history.replaceState");
  });

  it("keeps the access link working after a resend, with a distinct token", async () => {
    await seedInvitation(1, "Familia Tres", ["tres@example.com"]);

    await sendInvitationMails(env, "invitacion", false, NOW);
    const firstLink = accessLink(sentEmails[0]!);
    const firstToken = new URL(firstLink).searchParams.get("token") ?? "";

    await sendInvitationMails(env, "invitacion", false, NOW, [1], { resend: true });
    const secondLink = accessLink(sentEmails[1]!);
    const secondToken = new URL(secondLink).searchParams.get("token") ?? "";

    // Each send carries its own link.
    expect(secondToken).not.toBe(firstToken);
    expect(secondToken.length).toBeGreaterThan(20);

    // The link from the first email still works.
    const first = await getPage(`/invitacion?token=${encodeURIComponent(firstToken)}`);
    expect(first.status).toBe(303);
    expect(first.headers.get("Location")).toBe("/");

    // And so does the new one.
    const second = await getPage(`/invitacion?token=${encodeURIComponent(secondToken)}`);
    expect(second.status).toBe(303);
    expect(second.headers.get("Location")).toBe("/");
  });

  it("gives no access to a link on a deactivated invitation", async () => {
    await seedInvitation(1, "Familia Cuatro", ["cuatro@example.com"]);

    await sendInvitationMails(env, "invitacion", false, NOW);
    const token = new URL(accessLink(sentEmails[0]!)).searchParams.get("token") ?? "";

    await env.DB.prepare("UPDATE invitations SET active = 0 WHERE id = 1").run();

    const attempt = await getPage(`/invitacion?token=${encodeURIComponent(token)}`);
    expect(attempt.status).toBe(303);
    expect(attempt.headers.get("Location")).toContain("/login");
    expect(attempt.headers.get("Set-Cookie")).toBeNull();
    expect(await resolveInvitationLink(env.DB, token)).toBeNull();
  });

  it("gives no access once the couple revokes the link", async () => {
    await seedInvitation(1, "Familia Cinco", ["cinco@example.com"]);

    await sendInvitationMails(env, "invitacion", false, NOW);
    const token = new URL(accessLink(sentEmails[0]!)).searchParams.get("token") ?? "";

    const row = await env.DB.prepare(
      "SELECT id FROM invitation_tokens WHERE invitation_id = 1",
    ).first<{ id: number }>();
    expect(row?.id).toBeGreaterThan(0);

    const adminCookie = await loginAs(ADMIN);
    const revoked = await postForm(
      "/admin/enlaces",
      { action: "revoke", id: String(row?.id) },
      adminCookie,
    );
    expect(revoked.status).toBe(303);

    const attempt = await getPage(`/invitacion?token=${encodeURIComponent(token)}`);
    expect(attempt.status).toBe(303);
    expect(attempt.headers.get("Location")).toContain("/login");
    expect(attempt.headers.get("Set-Cookie")).toBeNull();
  });

  it("stores only the hash of the token, never the token itself", async () => {
    await seedInvitation(1, "Familia Seis", ["seis@example.com"]);

    await sendInvitationMails(env, "invitacion", false, NOW);
    const token = new URL(accessLink(sentEmails[0]!)).searchParams.get("token") ?? "";

    const rows = await env.DB.prepare("SELECT token_hash, source FROM invitation_tokens").all<{
      token_hash: string;
      source: string;
    }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results?.[0]?.source).toBe("email");
    // The raw token is nowhere in the row.
    expect(JSON.stringify(rows.results)).not.toContain(token);
    expect(rows.results?.[0]?.token_hash).not.toBe(token);
  });

  it("keeps the code login working as the fallback", async () => {
    await seedInvitation(1, "Familia Siete", ["siete@example.com"]);

    await seedCode("siete@example.com", CODE);
    const verify = await postForm("/api/auth/verify", {
      email: "siete@example.com",
      code: CODE,
      next: "/",
    });
    expect(verify.status).toBe(303);
    expect(verify.headers.get("Location")).toBe("/");
    expect(sessionCookie(verify)).toBeTruthy();
  });

  it("shows only the code field after requesting one, and keeps the email on a wrong code", async () => {
    await seedInvitation(1, "Familia Ocho", ["ocho@example.com"]);
    await seedCode("ocho@example.com", CODE);

    const requested = await postForm("/api/auth/request", {
      email: "ocho@example.com",
      next: "/",
      "cf-turnstile-response": "test-token",
    });
    expect(requested.status).toBe(303);
    const location = requested.headers.get("Location") ?? "";
    expect(location).toContain("enviado=1");

    const page = await getPage(location);
    const html = await page.text();
    // The code is the only thing left to type.
    expect(html).toContain('name="code"');
    expect(html).not.toContain('type="email" name="email"');

    // A wrong code keeps the guest on the code screen with their email.
    const wrong = await postForm("/api/auth/verify", {
      email: "ocho@example.com",
      code: "999999",
      next: "/",
    });
    expect(wrong.status).toBe(303);
    const wrongLocation = wrong.headers.get("Location") ?? "";
    expect(wrongLocation).toContain("enviado=1");
    expect(wrongLocation).toContain("error=codigo");
    expect(wrongLocation).toContain("email=ocho%40example.com");
  });
});

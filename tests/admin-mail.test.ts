import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  planInvitationMails,
  REMINDER_COOLDOWN_MS,
  sendInvitationMails,
} from "../src/lib/invitation-mail";
import { mockOutbound, restoreFetch, type SentEmail } from "./helpers";

const sentEmails: SentEmail[] = [];
const NOW = new Date("2026-12-28T12:00:00.000Z").getTime();

beforeEach(() => {
  sentEmails.length = 0;
  mockOutbound(sentEmails);
});
afterEach(() => restoreFetch());

async function seed(
  id: number,
  label: string,
  options: { emails?: string[]; attending?: boolean | null; active?: number } = {},
): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO invitations (id, label, max_seats, active) VALUES (?1, ?2, 2, ?3)",
  )
    .bind(id, label, options.active ?? 1)
    .run();
  for (const email of options.emails ?? []) {
    await env.DB.prepare("INSERT INTO invitation_emails (email, invitation_id) VALUES (?1, ?2)")
      .bind(email, id)
      .run();
  }
  if (options.attending === true || options.attending === false) {
    await env.DB.prepare("INSERT INTO rsvps (invitation_id, attending) VALUES (?1, ?2)")
      .bind(id, options.attending ? 1 : 0)
      .run();
  }
}

async function log(invitationId: number, kind: "invitacion" | "recordatorio", sentAt: string) {
  await env.DB.prepare(
    "INSERT INTO invitation_mail_log (invitation_id, kind, sent_at) VALUES (?1, ?2, ?3)",
  )
    .bind(invitationId, kind, sentAt)
    .run();
}

async function mailLogCount(): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM invitation_mail_log").first<{
    n: number;
  }>();
  return row?.n ?? 0;
}

describe("planInvitationMails", () => {
  it("invitations: only active, with email, and never sent before", async () => {
    await seed(1, "Pareja A", { emails: ["a@example.com", "b@example.com"] });
    await seed(2, "Ya enviada", { emails: ["c@example.com"] });
    await seed(3, "Sin correo");
    await seed(4, "Inactiva", { emails: ["d@example.com"], active: 0 });
    await log(2, "invitacion", "2026-12-01T00:00:00.000Z");

    const plan = await planInvitationMails(env.DB, "invitacion", NOW);

    expect(plan.eligible).toEqual([
      { id: 1, label: "Pareja A", emails: ["a@example.com", "b@example.com"] },
    ]);
    expect(plan.skippedAlready).toBe(1);
    expect(plan.skippedNoEmail).toBe(1);
    expect(plan.skippedAnswered).toBe(0);
  });

  it("reminders: only pending with email, respecting the 24h cooldown", async () => {
    await seed(1, "Pendiente", { emails: ["p@example.com"] });
    await seed(2, "Va", { emails: ["si@example.com"], attending: true });
    await seed(3, "No va", { emails: ["no@example.com"], attending: false });
    await seed(4, "Pendiente sin correo");
    await seed(5, "Recordada hace 2h", { emails: ["r@example.com"] });
    await seed(6, "Recordada hace 2 días", { emails: ["s@example.com"] });
    await log(5, "recordatorio", new Date(NOW - 2 * 60 * 60 * 1000).toISOString());
    await log(6, "recordatorio", new Date(NOW - REMINDER_COOLDOWN_MS - 60_000).toISOString());

    const plan = await planInvitationMails(env.DB, "recordatorio", NOW);

    expect(plan.eligible.map((target) => target.id)).toEqual([1, 6]);
    expect(plan.skippedAnswered).toBe(2);
    expect(plan.skippedNoEmail).toBe(1);
    expect(plan.skippedAlready).toBe(1);
  });

  it("a reminder log does not count as an invitation already sent", async () => {
    await seed(1, "Pendiente", { emails: ["p@example.com"] });
    await log(1, "recordatorio", "2026-12-27T00:00:00.000Z");

    const plan = await planInvitationMails(env.DB, "invitacion", NOW);
    expect(plan.eligible.map((target) => target.id)).toEqual([1]);
  });
});

describe("sendInvitationMails", () => {
  it("sends each invitation once and skips it on the next click", async () => {
    await seed(1, "Pareja A", { emails: ["a@example.com", "b@example.com"] });
    await seed(2, "Familia B", { emails: ["c@example.com"], attending: true });
    await seed(3, "Sin correo");

    const first = await sendInvitationMails(env, "invitacion", false, NOW);
    expect(first).toMatchObject({ sent: 2, failed: 0, addresses: 3, skippedNoEmail: 1 });

    // Ordered by label: Familia B, then Pareja A.
    expect(sentEmails).toHaveLength(2);
    expect(sentEmails[0]?.to).toEqual(["c@example.com"]);
    expect(sentEmails[0]?.text).toContain("Invitación: Familia B");
    expect(sentEmails[1]?.to).toEqual(["a@example.com", "b@example.com"]);
    expect(sentEmails[1]?.subject).toBe("Invitación de boda - Isabel America y Vicente Andrés");
    expect(sentEmails[1]?.text).toContain("Invitación: Pareja A");
    expect(sentEmails[1]?.text).toContain("https://vichisa.com/login");
    expect(sentEmails[1]?.text).toContain("15 de mayo de 2027");
    expect(sentEmails[1]?.text).toContain("Igrexa de Santa Baia de Alcabre");
    expect(sentEmails[1]?.text).toContain("Pazo Los Escudos");
    expect(sentEmails[1]?.text).toContain("5:00 p. m.");
    expect(sentEmails[1]?.html).toContain("vichisa.com/login");
    expect(sentEmails[1]?.html).toContain("https://vichisa.com/img/invitacion.jpg");
    expect(sentEmails[1]?.html).toContain("Confirmar asistencia");
    expect(sentEmails[1]?.html).toContain("Pareja A");
    expect(await mailLogCount()).toBe(2);

    const second = await sendInvitationMails(env, "invitacion", false, NOW);
    expect(second).toMatchObject({ sent: 0, failed: 0, skippedAlready: 2, skippedNoEmail: 1 });
    expect(sentEmails).toHaveLength(2);
    expect(await mailLogCount()).toBe(2);
  });

  it("reminds only pending invitations and allows another round after the cooldown", async () => {
    await seed(1, "Pendiente", { emails: ["p@example.com"] });
    await seed(2, "Ya respondió", { emails: ["si@example.com"], attending: true });

    const first = await sendInvitationMails(env, "recordatorio", false, NOW);
    expect(first).toMatchObject({ sent: 1, failed: 0, skippedAnswered: 1 });
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]?.to).toEqual(["p@example.com"]);
    expect(sentEmails[0]?.subject).toContain("Recordatorio");
    expect(sentEmails[0]?.text).toContain("Todavía no hemos recibido su confirmación");
    expect(sentEmails[0]?.text).toContain("Invitación: Pendiente");
    expect(sentEmails[0]?.html).toContain("Pendiente");
    expect(sentEmails[0]?.html).toContain("Confirmar asistencia");
    expect(sentEmails[0]?.html).not.toContain("invitacion.jpg");

    // A double click right after must not send a second reminder.
    const again = await sendInvitationMails(env, "recordatorio", false, NOW);
    expect(again).toMatchObject({ sent: 0, skippedAlready: 1 });
    expect(sentEmails).toHaveLength(1);

    // A later round (after 24h) is allowed.
    const later = await sendInvitationMails(
      env,
      "recordatorio",
      false,
      NOW + REMINDER_COOLDOWN_MS + 60_000,
    );
    expect(later).toMatchObject({ sent: 1, failed: 0, skippedAlready: 0 });
    expect(sentEmails).toHaveLength(2);
  });

  it("rolls the log row back when the provider rejects the batch, so it can retry", async () => {
    await seed(1, "Pareja A", { emails: ["a@example.com"] });
    const failingFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("provider down", { status: 500 });

    const failed = await sendInvitationMails(env, "invitacion", false, NOW);
    expect(failed).toMatchObject({ sent: 0, failed: 1 });
    expect(await mailLogCount()).toBe(0);

    globalThis.fetch = failingFetch;
    const retry = await sendInvitationMails(env, "invitacion", false, NOW);
    expect(retry).toMatchObject({ sent: 1, failed: 0 });
    expect(sentEmails).toHaveLength(1);
    expect(await mailLogCount()).toBe(1);
  });
});

describe("invitation email image", () => {
  it("is served publicly so email clients can load it without a session", async () => {
    const response = await SELF.fetch("http://localhost/img/invitacion.jpg", {
      redirect: "manual",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("image/jpeg");
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(10_000);
  });
});

describe("personalized labels", () => {
  it("escapes the invitation label in HTML but keeps it raw in text", async () => {
    await seed(1, 'Familia <b>López</b> & "Hijos"', { emails: ["l@example.com"] });

    await sendInvitationMails(env, "invitacion", false, NOW);
    expect(sentEmails[0]?.html).toContain(
      "Invitación: <strong>Familia &lt;b&gt;López&lt;/b&gt; &amp; &quot;Hijos&quot;</strong>",
    );
    expect(sentEmails[0]?.html).not.toContain("<b>López</b>");
    expect(sentEmails[0]?.text).toContain('Invitación: Familia <b>López</b> & "Hijos"');

    await sendInvitationMails(env, "recordatorio", false, NOW);
    expect(sentEmails[1]?.html).toContain("&lt;b&gt;López&lt;/b&gt;");
    expect(sentEmails[1]?.text).toContain('Invitación: Familia <b>López</b> & "Hijos"');
  });
});

describe("selected invitees only", () => {
  it("plans and sends only for the given ids", async () => {
    await seed(1, "A", { emails: ["a@example.com"] });
    await seed(2, "B", { emails: ["b@example.com"] });
    await seed(3, "C", { emails: ["c@example.com"] });

    const plan = await planInvitationMails(env.DB, "invitacion", NOW, [2, 3, 999]);
    expect(plan.eligible.map((t) => t.id)).toEqual([2, 3]);

    const result = await sendInvitationMails(env, "invitacion", false, NOW, [2]);
    expect(result).toMatchObject({ sent: 1, failed: 0 });
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]?.to).toEqual(["b@example.com"]);

    const reminders = await planInvitationMails(env.DB, "recordatorio", NOW, [1]);
    expect(reminders.eligible.map((t) => t.id)).toEqual([1]);
  });
});

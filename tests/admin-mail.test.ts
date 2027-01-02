import { env, SELF } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  planInvitationMails,
  REMINDER_COOLDOWN_MS,
  sendInvitationMails,
} from "../src/lib/invitation-mail";
import { invitationEmail } from "../src/lib/email/templates";
import {
  ADMIN,
  CODE,
  getPage,
  loginAs,
  mockOutbound,
  postForm,
  restoreFetch,
  seedCode,
  seedGuest,
  type SentEmail,
} from "./helpers";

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
    expect(sentEmails[1]?.to).toEqual(["a@example.com", "b@example.com"]);
    for (const [mail, label] of [
      [sentEmails[0]!, "Familia B"],
      [sentEmails[1]!, "Pareja A"],
    ] as const) {
      expect(mail.subject).toBe("Invitación de boda - Isabel America y Vicente Andrés");
      expect(mail.html).toContain('src="https://vichisa.com/img/invitacion-2027-crop.jpg"');
      expect(mail.html).not.toContain('src="https://vichisa.com/img/invitacion.jpg"');
      expect(mail.html).not.toContain('src="https://vichisa.com/img/invitacion-2027.jpg"');
      expect(mail.html).toContain("¡Nos casamos!");
      expect(mail.html).toContain("15 de mayo de 2027");
      expect(mail.html).toContain(`Invitación: ${label}`);
      // PP-64 · the button carries the access link, not the plain RSVP path.
      expect(mail.html).toContain('href="https://vichisa.com/invitacion?token=');
      expect(mail.html).not.toContain('href="https://vichisa.com/rsvp"');
      expect(mail.html).toContain(">Confirmar asistencia</a>");
      expect(mail.html).not.toContain("Igrexa de Santa Baia");
      expect(mail.html).not.toContain("¡Los esperamos!");
      expect(mail.text).toContain(`Invitación: ${label}`);
      expect(mail.text).not.toContain("Igrexa de Santa Baia");
      expect(mail.text).toContain("https://vichisa.com/invitacion?token=");
    }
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
    expect(sentEmails[0]?.html).not.toContain("invitacion-2027.jpg");
    expect(sentEmails[0]?.html).not.toContain("invitacion-2027-v2.jpg");
    expect(sentEmails[0]?.html).not.toContain("invitacion-2027-crop.jpg");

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
  async function fetchImageSha(
    path: string,
  ): Promise<{ status: number; type: string | null; sha: string; bytes: number }> {
    const response = await SELF.fetch(`http://localhost${path}`, { redirect: "manual" });
    const buf = await response.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buf);
    const sha = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    return {
      status: response.status,
      type: response.headers.get("Content-Type"),
      sha,
      bytes: buf.byteLength,
    };
  }

  it("serves the lossless-cropped card publicly at its fresh URL", async () => {
    const img = await fetchImageSha("/img/invitacion-2027-crop.jpg");
    expect(img.status).toBe(200);
    expect(img.type).toContain("image/jpeg");
    expect(img.bytes).toBe(166_401);
    // 912x1312 lossless jpegtran crop of the PAZO MIRANDA card.
    expect(img.sha).toBe("74060dd6b99a78ae3e406007e6a168f25fb8212aab3534ac8c2b0c6a7e0cb6d1");
  });

  it("keeps all three previous card URLs unchanged so already-sent emails stay as they were", async () => {
    const oldImg = await fetchImageSha("/img/invitacion.jpg");
    expect(oldImg.status).toBe(200);
    expect(oldImg.type).toContain("image/jpeg");
    expect(oldImg.bytes).toBe(188_835);
    expect(oldImg.sha).toBe("a5544065d84e8e3b39200dffe37bfc7ef9bc218a3b52613c22a62acea9e6ac87");

    const prevImg = await fetchImageSha("/img/invitacion-2027.jpg");
    expect(prevImg.status).toBe(200);
    expect(prevImg.type).toContain("image/jpeg");
    expect(prevImg.bytes).toBe(201_104);
    expect(prevImg.sha).toBe("691976bd93a187fe90a7a1fd3daa8c78341c7b0440046a1419994c022175818f");

    const prev2Img = await fetchImageSha("/img/invitacion-2027-v2.jpg");
    expect(prev2Img.status).toBe(200);
    expect(prev2Img.type).toContain("image/jpeg");
    expect(prev2Img.bytes).toBe(210_828);
    expect(prev2Img.sha).toBe("4773bb8df00ba5c588f5d383e87b3c9abcc1564f2fcb16fc49e0db0edb8582cb");
  });
});

describe("personalized labels", () => {
  it("escapes the label in HTML and keeps it raw in text for both invites and reminders", async () => {
    await seed(1, 'Familia <b>López</b> & "Hijos"', { emails: ["l@example.com"] });

    await sendInvitationMails(env, "invitacion", false, NOW);
    expect(sentEmails[0]?.html).toContain(
      "Invitación: Familia &lt;b&gt;López&lt;/b&gt; &amp; &quot;Hijos&quot;",
    );
    expect(sentEmails[0]?.html).not.toContain("<b>López</b>");
    expect(sentEmails[0]?.text).toContain('Invitación: Familia <b>López</b> & "Hijos"');

    await sendInvitationMails(env, "recordatorio", false, NOW);
    expect(sentEmails[1]?.html).toContain("&lt;b&gt;López&lt;/b&gt;");
    expect(sentEmails[1]?.html).not.toContain("<b>López</b>");
    expect(sentEmails[1]?.text).toContain('Invitación: Familia <b>López</b> & "Hijos"');
  });
});

describe("invitation email layout (PP-63 concise copy, larger image)", () => {
  it("keeps the mockup styling at 600px width with ONLY Vicente's requested body text", () => {
    const mail = invitationEmail("Isabel Pazo", "https://vichisa.com/invitacion?token=abc123");
    expect(mail.subject).toBe("Invitación de boda - Isabel America y Vicente Andrés");

    // Styling + larger image container
    expect(mail.html).toContain("background-color:#1b2b04");
    expect(mail.html).toContain("background-color:#f3f1e5");
    expect(mail.html).toContain('bgcolor="#1b2b03"');
    expect(mail.html).toContain("max-width:600px");
    expect(mail.html).toContain("table-layout:fixed");
    expect(mail.html).not.toContain('width="430"');
    expect(mail.html).toContain('src="https://vichisa.com/img/invitacion-2027-crop.jpg"');
    expect(mail.html).toContain('width="598"');
    expect(mail.html).toContain('alt="Invitación de boda de Isabel América y Vicente Andrés');
    expect(mail.html.match(/<img\b/g)).toHaveLength(1);

    // Exact visible text: only the lines Vicente listed (plus spaces between blocks)
    const body = mail.html.match(/<body[^>]*>([\s\S]*)<\/body>/)?.[1] ?? "";
    const visibleText = body
      .replace(/<img\b[^>]*>/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    expect(visibleText).toBe(
      [
        "¡Nos casamos!",
        "Nos encantaría contar con ustedes en este día tan especial para nosotros.",
        "Invitación: Isabel Pazo",
        "Confirmar asistencia",
        "Confirmen su asistencia antes del 15 de mayo de 2027. Si el enlace no funciona, entren en vichisa.com/login con su correo electrónico.",
        "¿Preguntas? Escríbannos a boda@vichisa.com",
      ].join(" "),
    );

    // Removed copy is gone in both HTML and text
    for (const gone of [
      "ISABEL Y VICENTE</p>",
      "VIERNES 9 DE JULIO",
      "5:00 P. M.",
      "CEREMONIA",
      "Igrexa",
      "RECEPCIÓN",
      "Pazo Los Escudos",
      "Avenida da Atlántida",
      "¡Los esperamos!",
    ]) {
      expect(mail.html, gone).not.toContain(gone);
    }
    expect(mail.text).not.toContain("Igrexa");
    expect(mail.text).not.toContain("¡Los esperamos!");
    expect(mail.text).toContain("Invitación: Isabel Pazo");
    expect(mail.text).toContain("https://vichisa.com/login");

    // PP-62 Gmail dark-mode protections preserved
    expect(mail.html).toContain('<meta name="color-scheme" content="light only">');
    expect(mail.html).toContain('<meta name="supported-color-schemes" content="light only">');
    expect(mail.html).toContain("color-scheme: only light;");
    expect(mail.html).toContain('bgcolor="#1b2b04"');
    expect(mail.html).toContain('bgcolor="#f3f1e5"');
    expect(mail.html).toContain("-webkit-text-size-adjust:100%");
  });

  it("shares the invitation frame with reminders, and only the invitation carries artwork", async () => {
    await seed(1, "Familia Uno", { emails: ["uno@example.com"] });
    await sendInvitationMails(env, "invitacion", false, NOW);
    await sendInvitationMails(env, "recordatorio", false, NOW);

    const [invite, reminder] = sentEmails;
    expect(reminder).toBeDefined();

    for (const mail of [invite, reminder]) {
      expect(mail?.html).toContain('bgcolor="#1b2b04"');
      expect(mail?.html).toContain("background-color:#1b2b04");
      expect(mail?.html).toContain('bgcolor="#f3f1e5"');
      expect(mail?.html).toContain("background-color:#f3f1e5");
      expect(mail?.html).toContain("max-width:600px");
      expect(mail?.html).toContain('bgcolor="#1b2b03"');
      expect(mail?.html).toContain('<meta name="color-scheme" content="light only">');
      expect(mail?.html).toContain('<meta name="supported-color-schemes" content="light only">');
      expect(mail?.html).toContain("color-scheme: only light;");
      expect(mail?.html).toContain("-webkit-text-size-adjust:100%");
      expect(mail?.html).toContain("Georgia, 'Times New Roman', serif");
    }

    expect(invite?.html).toContain('src="https://vichisa.com/img/invitacion-2027-crop.jpg"');
    expect(reminder?.html).not.toContain("<img");
  });

  it("the RSVP route still routes through login back to /rsvp when logged out", async () => {
    await seed(1, "Familia RSVP", { emails: ["rsvp-target@example.com"] });

    const anonymous = await getPage("/rsvp");
    expect(anonymous.status).toBe(303);
    const loginUrl = new URL(anonymous.headers.get("Location") ?? "", "http://localhost");
    expect(loginUrl.pathname).toBe("/login");
    expect(loginUrl.searchParams.get("next")).toBe("/rsvp");

    await seedCode("rsvp-target@example.com");
    const verify = await postForm("/api/auth/verify", {
      email: "rsvp-target@example.com",
      code: CODE,
      next: "/rsvp",
    });
    expect(verify.headers.get("Location")).toBe("/rsvp");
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

describe("resending invitations (PP-59)", () => {
  it("planInvitationMails resend includes already-invited selected groups regardless of RSVP, skipping only no-email/inactive", async () => {
    await seed(1, "A ya invitada", { emails: ["a@example.com"] });
    await seed(2, "B nueva", { emails: ["b@example.com"] });
    await seed(3, "C ya invitada que asiste", { emails: ["c@example.com"], attending: true });
    await seed(4, "D sin correo");
    await seed(5, "E inactiva", { emails: ["e@example.com"], active: 0 });
    await seed(6, "F no seleccionada", { emails: ["f@example.com"] });
    await log(1, "invitacion", "2026-12-01T00:00:00.000Z");
    await log(3, "invitacion", "2026-12-02T00:00:00.000Z");
    await log(5, "invitacion", "2026-12-01T00:00:00.000Z");

    const ids = [1, 2, 3, 4, 5];
    const normal = await planInvitationMails(env.DB, "invitacion", NOW, ids);
    expect(normal.eligible.map((t) => t.id)).toEqual([2]);
    expect(normal.skippedAlready).toBe(2);
    expect(normal.skippedNoEmail).toBe(1);

    const resend = await planInvitationMails(env.DB, "invitacion", NOW, ids, { resend: true });
    expect(resend.eligible.map((t) => t.id)).toEqual([1, 2, 3]);
    expect(resend.eligible.map((t) => t.emails)).toEqual([
      ["a@example.com"],
      ["b@example.com"],
      ["c@example.com"],
    ]);
    expect(resend.skippedAlready).toBe(0);
    expect(resend.skippedNoEmail).toBe(1);
    expect(resend.skippedAnswered).toBe(0);

    // The flag never affects reminders (24h cooldown and answered filter stay on).
    await log(2, "recordatorio", new Date(NOW - 60_000).toISOString());
    const reminders = await planInvitationMails(env.DB, "recordatorio", NOW, [1, 2, 3], {
      resend: true,
    });
    expect(reminders.eligible.map((t) => t.id)).toEqual([1]);
    expect(reminders.skippedAlready).toBe(1);
    expect(reminders.skippedAnswered).toBe(1);
  });

  it("resend sends the invitation template with the new image, logs a new row, and normal send still skips later", async () => {
    await seed(1, "Pareja Resend", { emails: ["r1@example.com", "r2@example.com"] });
    await log(1, "invitacion", "2026-12-01T00:00:00.000Z");

    const resent = await sendInvitationMails(env, "invitacion", false, NOW, [1], { resend: true });
    expect(resent).toMatchObject({
      kind: "invitacion",
      sent: 1,
      failed: 0,
      addresses: 2,
      skippedAlready: 0,
    });
    expect(sentEmails).toHaveLength(1);
    expect(sentEmails[0]?.to).toEqual(["r1@example.com", "r2@example.com"]);
    expect(sentEmails[0]?.subject).toBe("Invitación de boda - Isabel America y Vicente Andrés");
    expect(sentEmails[0]?.html).toContain("https://vichisa.com/img/invitacion-2027-crop.jpg");
    expect(sentEmails[0]?.html).toContain('href="https://vichisa.com/invitacion?token=');
    expect(sentEmails[0]?.text).toContain("Invitación: Pareja Resend");
    expect(sentEmails[0]?.html).toContain("Invitación: Pareja Resend");

    const logs = await env.DB.prepare(
      "SELECT kind, sent_at FROM invitation_mail_log WHERE invitation_id = 1 ORDER BY sent_at",
    )
      .bind()
      .all<{ kind: string; sent_at: string }>();
    expect(logs.results).toEqual([
      { kind: "invitacion", sent_at: "2026-12-01T00:00:00.000Z" },
      { kind: "invitacion", sent_at: new Date(NOW).toISOString() },
    ]);

    // Once-only behavior is untouched for the regular button.
    const normalAgain = await sendInvitationMails(env, "invitacion", false, NOW, [1]);
    expect(normalAgain).toMatchObject({ sent: 0, skippedAlready: 1 });
    expect(sentEmails).toHaveLength(1);
    expect(await mailLogCount()).toBe(2);
  });

  it("a failed resend rolls back only its new log row and keeps the earlier history", async () => {
    await seed(1, "Pareja Fallo", { emails: ["f@example.com"] });
    await log(1, "invitacion", "2026-11-20T10:00:00.000Z");

    const savedFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response("provider down", { status: 500 });
    try {
      const failed = await sendInvitationMails(env, "invitacion", false, NOW, [1], {
        resend: true,
      });
      expect(failed).toMatchObject({ sent: 0, failed: 1 });
    } finally {
      globalThis.fetch = savedFetch;
    }

    expect(await mailLogCount()).toBe(1);
    expect(await env.DB.prepare("SELECT sent_at FROM invitation_mail_log").first()).toEqual({
      sent_at: "2026-11-20T10:00:00.000Z",
    });

    const retry = await sendInvitationMails(env, "invitacion", false, NOW, [1], { resend: true });
    expect(retry).toMatchObject({ sent: 1, failed: 0 });
    expect(await mailLogCount()).toBe(2);
  });

  it("admin panel shows 'Reenviar invitaciones' and runs the two-step resend flow only for the selection", async () => {
    await seed(1, "Uno Ya", { emails: ["u1@example.com"] });
    await seed(2, "Dos Ya Si", { emails: ["d2@example.com"], attending: true });
    await seed(3, "Tres Sin", {});
    await seed(4, "Cuatro Nunca", { emails: ["c4@example.com"] });
    await log(1, "invitacion", "2026-12-01T00:00:00.000Z");
    await log(2, "invitacion", "2026-12-02T00:00:00.000Z");

    const cookie = await loginAs(ADMIN);
    const panelHtml = await (await getPage("/admin", cookie)).text();
    expect(panelHtml).toContain('value="preparar-reenvio-invitaciones"');
    expect(panelHtml).toContain("Reenviar invitaciones");
    expect(panelHtml).toContain('value="preparar-invitaciones"');
    expect(panelHtml).toContain('value="preparar-recordatorios"');

    // Step 1: confirmation includes already-invited selected groups, nothing sent yet.
    const prepare = await postForm(
      "/admin",
      { action: "preparar-reenvio-invitaciones", invitation: ["1", "2"] },
      cookie,
    );
    expect(prepare.status).toBe(200);
    const confirmHtml = await prepare.text();
    expect(confirmHtml).toContain("Reenviar invitaciones");
    expect(confirmHtml).toContain("aunque ya la hayan recibido antes");
    expect(confirmHtml).toContain("Confirmar reenvío");
    expect(confirmHtml).toContain('value="enviar-reenvio-invitaciones"');
    expect(confirmHtml).toMatch(/2<\/strong>\s*invitaciones/);
    expect(confirmHtml).toContain('type="hidden" name="invitation" value="1"');
    expect(confirmHtml).toContain('type="hidden" name="invitation" value="2"');
    expect(confirmHtml).not.toContain('type="hidden" name="invitation" value="4"');
    expect(sentEmails).toHaveLength(0);

    // Step 2: confirmed send emails only the two selected (both already invited).
    const send = await postForm(
      "/admin",
      { action: "enviar-reenvio-invitaciones", invitation: ["1", "2"] },
      cookie,
    );
    expect(send.status).toBe(303);
    const loc = new URL(send.headers.get("Location") ?? "", "http://localhost");
    expect(loc.pathname).toBe("/admin");
    expect(loc.searchParams.get("envio")).toBe("invitacion");
    expect(loc.searchParams.get("reenvio")).toBe("1");
    expect(loc.searchParams.get("enviados")).toBe("2");
    expect(loc.searchParams.get("omitidos")).toBe("0");
    expect(loc.searchParams.get("sincorreo")).toBe("0");
    expect(sentEmails.map((m) => m.to[0]).sort()).toEqual(["d2@example.com", "u1@example.com"]);
    for (const mail of sentEmails) {
      expect(mail.subject).toBe("Invitación de boda - Isabel America y Vicente Andrés");
      expect(mail.html).toContain("https://vichisa.com/img/invitacion-2027-crop.jpg");
    }
    expect(sentEmails.some((m) => m.to.includes("c4@example.com"))).toBe(false);

    const resultPage = await (await getPage(`${loc.pathname}${loc.search}`, cookie)).text();
    expect(resultPage).toContain("Se han reenviado 2 invitaciones.");
    expect(resultPage).not.toContain("ya estaban enviadas");

    // Selecting only no-email invitees explains why nothing goes out.
    const noEmailConfirm = await (
      await postForm("/admin", { action: "preparar-reenvio-invitaciones", invitation: "3" }, cookie)
    ).text();
    expect(noEmailConfirm).toContain("Ninguno de los invitados seleccionados");
    expect(noEmailConfirm).not.toContain("Confirmar reenvío");

    const noEmailSend = await postForm(
      "/admin",
      { action: "enviar-reenvio-invitaciones", invitation: "3" },
      cookie,
    );
    const noEmailLoc = new URL(noEmailSend.headers.get("Location") ?? "", "http://localhost");
    expect(noEmailLoc.searchParams.get("enviados")).toBe("0");
    expect(noEmailLoc.searchParams.get("sincorreo")).toBe("1");
    expect(sentEmails).toHaveLength(2);
  });

  it("refuses resends with empty selection, guests and cross-origin posts without sending mail", async () => {
    await seed(1, "Uno", { emails: ["u1@example.com"] });
    await seedGuest("invitado-resend@example.com", 50);
    const adminCookie = await loginAs(ADMIN);

    for (const action of ["preparar-reenvio-invitaciones", "enviar-reenvio-invitaciones"]) {
      const empty = await postForm("/admin", { action }, adminCookie);
      expect(empty.status).toBe(303);
      expect(
        new URL(empty.headers.get("Location") ?? "", "http://localhost").searchParams.get("error"),
      ).toBe("seleccion");

      const guestCookie = await loginAs("invitado-resend@example.com");
      const guest = await postForm("/admin", { action, invitation: "1" }, guestCookie);
      expect(guest.status).toBe(403);

      const crossOrigin = await SELF.fetch("http://localhost/admin", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Origin: "https://evil.example",
          "Sec-Fetch-Site": "cross-site",
          Cookie: adminCookie,
        },
        body: new URLSearchParams({ action, invitation: "1" }).toString(),
        redirect: "manual",
      });
      expect(crossOrigin.status).toBe(403);
    }
    expect(sentEmails).toHaveLength(0);
  });
});

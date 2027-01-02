import { describe, expect, it } from "vitest";

import {
  invitationEmail,
  loginCodeEmail,
  reminderEmail,
  rsvpCoupleEmail,
  rsvpGuestEmail,
  type EmailContent,
  type RsvpEmailContent,
} from "../src/lib/email/templates";

const ACCESS_URL = "https://vichisa.com/invitacion?token=abc123";

const BASE_RSVP: RsvpEmailContent = {
  label: "Familia <López>",
  kind: "nueva",
  attending: true,
  attendees: ["Ana", "Pedro"],
  dietaryNotes: null,
};

const SAMPLES: { name: string; mail: EmailContent; hasImage: boolean }[] = [
  { name: "loginCodeEmail", mail: loginCodeEmail("123456"), hasImage: false },
  { name: "rsvpGuestEmail (yes)", mail: rsvpGuestEmail(BASE_RSVP), hasImage: false },
  {
    name: "rsvpGuestEmail (no)",
    mail: rsvpGuestEmail({ ...BASE_RSVP, attending: false, attendees: [] }),
    hasImage: false,
  },
  {
    name: "rsvpCoupleEmail",
    mail: rsvpCoupleEmail({ ...BASE_RSVP, dietaryNotes: "Frutos secos\nLactosa" }),
    hasImage: false,
  },
  { name: "invitationEmail", mail: invitationEmail("Familia Pazo", ACCESS_URL), hasImage: true },
  { name: "reminderEmail", mail: reminderEmail("Familia Pazo", ACCESS_URL), hasImage: false },
];

/** Iberian peninsular forms that must not appear in Venezuelan-neutral copy. */
const IBERIAN_FORMS = [
  "Podéis",
  "podéis",
  "Venís",
  "esperabais",
  "escribidnos",
  "escribid",
  "vosotros",
  "Vosotros",
  "vuestra",
  "Vuestra",
];

describe("unified email layout", () => {
  it.each(SAMPLES)("$name uses the invitation frame", ({ mail, hasImage }) => {
    expect(mail.subject.length).toBeGreaterThan(0);
    expect(mail.text.length).toBeGreaterThan(0);

    // Dark olive frame, cream 600px card, light-only dark-mode opt-out (PP-62/PP-63).
    expect(mail.html).toContain('bgcolor="#1b2b04"');
    expect(mail.html).toContain("background-color:#1b2b04");
    expect(mail.html).toContain('bgcolor="#f3f1e5"');
    expect(mail.html).toContain("background-color:#f3f1e5");
    expect(mail.html).toContain("max-width:600px");
    expect(mail.html).toContain("table-layout:fixed");
    expect(mail.html).toContain("border-top:1px solid #d9d7cb");
    expect(mail.html).toContain("Georgia, 'Times New Roman', serif");
    expect(mail.html).toContain('<meta name="color-scheme" content="light only">');
    expect(mail.html).toContain('<meta name="supported-color-schemes" content="light only">');
    expect(mail.html).toContain("color-scheme: only light;");
    expect(mail.html).toContain("-webkit-text-size-adjust:100%");
    // Old white-card shell and green button accent are gone.
    expect(mail.html).not.toContain("background:#f7f6f1");
    expect(mail.html).not.toContain("#6b801c");

    if (hasImage) {
      expect(mail.html).toContain('src="https://vichisa.com/img/invitacion-2027-crop.jpg"');
      expect(mail.html.match(/<img\b/g)).toHaveLength(1);
    } else {
      expect(mail.html).not.toContain("<img");
      expect(mail.html).not.toContain("invitacion-2027-crop.jpg");
    }
  });

  it("escapes every piece of user data in HTML and leaves text raw", () => {
    const hostile: RsvpEmailContent = {
      ...BASE_RSVP,
      label: '<img src=x onerror="alert(1)">',
      attendees: ["<b>Ana</b>"],
      dietaryNotes: "<script>alert('x')</script>",
    };
    for (const mail of [rsvpGuestEmail(hostile), rsvpCoupleEmail(hostile)]) {
      expect(mail.html).not.toContain("<img src=x");
      expect(mail.html).not.toContain("<b>Ana</b>");
      expect(mail.html).not.toContain("<script>");
      expect(mail.html).toContain("&lt;");
    }
    expect(rsvpCoupleEmail(hostile).html).toContain(
      "&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;",
    );
    expect(rsvpCoupleEmail(hostile).text).toContain("<script>alert('x')</script>");
  });

  it("uses Venezuelan-neutral copy (no peninsular vosotros forms)", () => {
    for (const { mail } of SAMPLES) {
      for (const form of IBERIAN_FORMS) {
        expect(mail.html, form).not.toContain(form);
        expect(mail.text, form).not.toContain(form);
        expect(mail.subject, form).not.toContain(form);
      }
    }
  });
});

describe("rsvp emails", () => {
  it("confirms attendance and declining in neutral Latin American Spanish", () => {
    const yes = rsvpGuestEmail(BASE_RSVP);
    expect(yes.subject).toBe("Confirmación guardada · Isabel y Vicente");
    expect(yes.html).toContain("Asistirán: Ana, Pedro.");
    expect(yes.text).toContain("Asistirán: Ana, Pedro.");
    expect(yes.html).toContain('href="https://vichisa.com/rsvp"');
    expect(yes.html).toContain("Cambiar mi respuesta");
    // Dietary notes stay private to the couple.
    expect(rsvpGuestEmail({ ...BASE_RSVP, dietaryNotes: "Frutos secos" }).html).not.toContain(
      "Frutos secos",
    );

    const no = rsvpGuestEmail({ ...BASE_RSVP, attending: false, attendees: [] });
    expect(no.subject).toBe("Respuesta registrada · Isabel y Vicente");
    expect(no.html).toContain("No podrán acompañarnos.");
    expect(no.text).toContain("No podrán acompañarnos.");
  });

  it("labels couple notifications by kind and links to the admin panel", () => {
    for (const [kind, label] of [
      ["nueva", "Nueva respuesta"],
      ["actualizada", "Respuesta actualizada"],
      ["cancelada", "Respuesta cancelada"],
    ] as const) {
      const mail = rsvpCoupleEmail({ ...BASE_RSVP, kind });
      expect(mail.subject).toBe(`${label} · ${BASE_RSVP.label}`);
      expect(mail.html).toContain(label);
      expect(mail.html).toContain('href="https://vichisa.com/admin"');
      expect(mail.html).toContain("Abrir el panel");
    }
  });
});

describe("login and reminder emails", () => {
  it("renders the code and the access link on the cream card", () => {
    const login = loginCodeEmail("482910");
    expect(login.subject).toBe("Tu código de acceso · Isabel y Vicente");
    expect(login.html).toContain("482910");
    expect(login.text).toContain("482910");
    expect(login.html).toContain("10 minutos");

    const reminder = reminderEmail("Familia Pazo", ACCESS_URL);
    expect(reminder.subject).toBe("Recordatorio: confírmennos su asistencia · Isabel y Vicente");
    expect(reminder.html).toContain(`href="${ACCESS_URL}"`);
    expect(reminder.text).toContain(ACCESS_URL);
    expect(reminder.html).toContain("Confirmar asistencia");
  });
});

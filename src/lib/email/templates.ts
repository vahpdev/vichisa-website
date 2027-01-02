export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "system-ui, -apple-system, 'Segoe UI', sans-serif";

const LOGIN_URL = "https://vichisa.com/login";
const RSVP_URL = "https://vichisa.com/rsvp";
const ADMIN_URL = "https://vichisa.com/admin";
const CONTACT_URL = "mailto:boda@vichisa.com";
const RSVP_DEADLINE = "15 de mayo de 2027";
const LINK_STYLE = "color:#56631b;text-decoration:underline;";

const INVITATION_IMAGE = {
  // PP-61/PP-63 · lossless-cropped card (912x1312, jpegtran pure block copy — no
  // re-encoding) on a fresh URL so Gmail never serves older cached artwork and
  // the paper card fills ~89% of image width instead of ~67%. All earlier card
  // URLs stay on the server unchanged for emails already delivered.
  src: "https://vichisa.com/img/invitacion-2027-crop.jpg",
  alt: "Invitación de boda de Isabel América y Vicente Andrés: viernes 9 de julio de 2027, 5:00 p. m.",
};

/** Guest names and invitation labels are user data: never inject them raw. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Hairline divider between sections of the cream card. */
function divider(topSpace: number): string {
  return `<tr>
              <td style="padding:${topSpace}px 36px 0;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="border-top:1px solid #d9d7cb;height:1px;line-height:1px;font-size:0;">&nbsp;</td>
                  </tr>
                </table>
              </td>
            </tr>`;
}

/** Centered serif label row (invitation label, guest count summary). */
function labelRow(html: string, topSpace = 28): string {
  return `<tr>
              <td align="center" style="padding:${topSpace}px 24px 0;">
                <p style="margin:0;font-family:${SERIF};font-size:18px;line-height:26px;
                  color:#2d3320;">${html}</p>
              </td>
            </tr>`;
}

/** Body copy paragraph inside the cream card. */
function paragraphRow(html: string, topSpace = 20): string {
  return `<tr>
              <td align="center" style="padding:${topSpace}px 32px 0;">
                <p style="margin:0;font-family:${SERIF};font-size:15px;line-height:1.75;
                  color:#454a34;">${html}</p>
              </td>
            </tr>`;
}

/** Footer copy block at the bottom of the cream card (HTML lines, already escaped). */
function footerRow(lines: string[]): string {
  const paragraphs = lines
    .map(
      (line, index) =>
        `<p style="margin:0${index < lines.length - 1 ? " 0 20px" : ""};font-family:${SERIF};font-size:15px;line-height:1.75;
                  color:#454a34;">${line}</p>`,
    )
    .join("\n                ");
  return `<tr>
              <td align="center" style="padding:28px 32px 44px;">
                ${paragraphs}
              </td>
            </tr>`;
}

/** Wide dark button row matching the invitation CTA. */
function ctaButton(label: string, href: string): string {
  return `<tr>
              <td align="center" style="padding:24px 16px 0;">
                <div style="max-width:430px;margin:0 auto;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
                    style="width:100%;table-layout:fixed;">
                    <tr>
                      <td align="center" bgcolor="#1b2b03" style="border-radius:2px;">
                        <a href="${href}" target="_blank"
                          style="display:block;padding:17px 18px;font-family:${SANS};font-size:14px;line-height:20px;
                            font-weight:500;letter-spacing:0.18em;text-transform:uppercase;
                            color:#f2f1e9;text-decoration:none;">${escapeHtml(label)}</a>
                      </td>
                    </tr>
                  </table>
                </div>
              </td>
            </tr>`;
}

/** Prominent one-time login code block. */
function codeRow(code: string): string {
  return `<tr>
              <td align="center" style="padding:28px 24px 0;">
                <p style="margin:0;font-family:'Courier New',monospace;font-size:34px;line-height:40px;
                  letter-spacing:10px;font-weight:bold;color:#1b2b03;">${escapeHtml(code)}</p>
              </td>
            </tr>`;
}

interface MailFrameOptions {
  heading: string;
  subtitle?: string;
  image?: { src: string; alt: string };
  rows: string[];
}

/**
 * Shared layout for every email, based on the invitation design (PP-63):
 * dark olive frame (`#1b2b04`), cream card (`#f3f1e5`, 600px), serif typography,
 * hairline dividers and PP-62 Gmail `light only` dark-mode opt-out.
 * Only `invitationEmail` passes `image`.
 */
function mailFrame({ heading, subtitle, image, rows }: MailFrameOptions): string {
  const imageRow = image
    ? `<tr>
              <td style="padding:0;line-height:0;">
                <img src="${image.src}" alt="${escapeHtml(image.alt)}" width="598"
                  style="display:block;width:100%;max-width:100%;height:auto;border:0;
                    border-radius:3px 3px 0 0;" />
              </td>
            </tr>`
    : "";
  const subtitleHtml = subtitle
    ? `<p style="margin:0 auto;max-width:480px;font-family:${SERIF};font-style:italic;
                  font-size:19px;line-height:28px;color:#555843;">${escapeHtml(subtitle)}</p>`
    : "";

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="x-apple-disable-message-reformatting">
    <meta name="color-scheme" content="light only">
    <meta name="supported-color-schemes" content="light only">
    <style>:root { color-scheme: only light; }</style>
  </head>
  <body bgcolor="#1b2b04" style="margin:0;padding:0;background-color:#1b2b04;color:#1b2b03;
    font-family:${SANS};-webkit-text-size-adjust:100%;text-size-adjust:100%;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#1b2b04"
      style="width:100%;table-layout:fixed;background-color:#1b2b04;-webkit-text-size-adjust:100%;text-size-adjust:100%;">
      <tr>
        <td align="center" style="padding:22px 12px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f3f1e5"
            style="width:100%;max-width:600px;table-layout:fixed;background-color:#f3f1e5;border:1px solid #e3e1d3;border-radius:4px;">
            ${imageRow}
            <tr>
              <td align="center" style="padding:40px 32px 0;">
                <p style="margin:0${subtitle ? " 0 16px" : ""};font-family:${SERIF};font-size:34px;line-height:40px;
                  font-weight:normal;color:#1b2b03;">${escapeHtml(heading)}</p>
                ${subtitleHtml}
              </td>
            </tr>
            ${rows.join("\n            ")}
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Spanish (neutral Latin American) only, and readable as plain text on any client. */
export function loginCodeEmail(code: string): EmailContent {
  const subject = "Tu código de acceso · Isabel y Vicente";
  const text = [
    "Hola:",
    "",
    `Tu código para entrar en vichisa.com es ${code}.`,
    "",
    "Caduca en 10 minutos y solo se puede usar una vez.",
    "Si no has solicitado este código, puedes ignorar este correo.",
    "",
    "Isabel y Vicente · 9 de julio de 2027 · Vigo",
    "boda@vichisa.com",
  ].join("\n");

  const html = mailFrame({
    heading: "Tu código de acceso",
    subtitle: "Escribe este código en vichisa.com para ver la invitación y confirmar asistencia.",
    rows: [
      divider(30),
      codeRow(code),
      paragraphRow("Caduca en <strong>10 minutos</strong> y solo se puede usar una vez.", 20),
      paragraphRow("Si no has solicitado este código, puedes ignorar este correo.", 12),
      divider(32),
      footerRow([
        `9 de julio de 2027 · Vigo · <a href="${CONTACT_URL}" style="${LINK_STYLE}">boda@vichisa.com</a>`,
      ]),
    ],
  });

  return { subject, html, text };
}

export interface RsvpEmailContent {
  label: string;
  kind: "nueva" | "actualizada" | "cancelada";
  attending: boolean;
  attendees: string[];
  dietaryNotes: string | null;
}

const KIND_LABEL = {
  nueva: "Nueva respuesta",
  actualizada: "Respuesta actualizada",
  cancelada: "Respuesta cancelada",
} as const;

function answerText(content: RsvpEmailContent): string {
  if (!content.attending) return "No podrán acompañarnos.";
  return `Asistirán: ${content.attendees.join(", ")}.`;
}

/** Guest confirmation; also sent when the couple answers on their behalf. */
export function rsvpGuestEmail(content: RsvpEmailContent): EmailContent {
  const answer = answerText(content);
  const subject = content.attending
    ? "Confirmación guardada · Isabel y Vicente"
    : "Respuesta registrada · Isabel y Vicente";
  const text = [
    "Hola:",
    "",
    `Guardamos su respuesta para «${content.label}».`,
    answer,
    "",
    `Pueden cambiarla hasta el ${RSVP_DEADLINE} en ${RSVP_URL}`,
    "Si no esperaba este correo, escríbanos a boda@vichisa.com.",
    "",
    "Isabel y Vicente · 9 de julio de 2027 · Vigo",
  ].join("\n");

  const html = mailFrame({
    heading: "Respuesta guardada",
    subtitle: "Gracias por responder.",
    rows: [
      divider(30),
      labelRow(`Invitación: ${escapeHtml(content.label)}`),
      paragraphRow(escapeHtml(answer), 16),
      ctaButton("Cambiar mi respuesta", RSVP_URL),
      divider(32),
      footerRow([
        `Pueden cambiar su respuesta hasta el <strong>${RSVP_DEADLINE}</strong> en <a href="${RSVP_URL}" style="${LINK_STYLE}">vichisa.com/rsvp</a>.`,
        `Si no esperaba este correo, escríbanos a <a href="${CONTACT_URL}" style="${LINK_STYLE}">boda@vichisa.com</a>.`,
      ]),
    ],
  });

  return { subject, html, text };
}

/** Couple notification: names plus private dietary details for catering. */
export function rsvpCoupleEmail(content: RsvpEmailContent): EmailContent {
  const answer = answerText(content);
  const subject = `${KIND_LABEL[content.kind]} · ${content.label}`;
  const text = [
    `${KIND_LABEL[content.kind]}: ${content.label}`,
    "",
    answer,
    ...(content.dietaryNotes ? ["", `Alergias e intolerancias: ${content.dietaryNotes}`] : []),
    "",
    `Panel: ${ADMIN_URL}`,
  ].join("\n");

  const rows = [
    divider(30),
    labelRow(`Invitación: ${escapeHtml(content.label)}`),
    paragraphRow(escapeHtml(answer), 16),
  ];
  if (content.dietaryNotes) {
    rows.push(
      paragraphRow(
        `<strong>Alergias e intolerancias:</strong> ${escapeHtml(content.dietaryNotes).replace(/\r?\n/g, "<br>")}`,
        16,
      ),
    );
  }
  rows.push(
    ctaButton("Abrir el panel", ADMIN_URL),
    divider(32),
    footerRow([
      `9 de julio de 2027 · Vigo · <a href="${CONTACT_URL}" style="${LINK_STYLE}">boda@vichisa.com</a>`,
    ]),
  );

  const html = mailFrame({
    heading: KIND_LABEL[content.kind],
    rows,
  });

  return { subject, html, text };
}

/**
 * Invitation email sent from the admin panel (both "Enviar invitaciones" and
 * "Reenviar invitaciones"). PP-63 · keeps the dark olive frame, cream card,
 * serif/italic typography, hairline dividers and wide dark button styling,
 * enlarged to a 600px card so the card image is bigger, with ONLY Vicente's
 * requested body lines. Keeps PP-62 Gmail `light only` dark-mode opt-out.
 *
 * PP-64 · `accessUrl` carries the access link: the guest clicks it and is
 * already inside the site, on their own invitation. The button keeps the
 * "Confirmar asistencia" wording; the login line below becomes the fallback
 * for when the link does not work.
 */
export function invitationEmail(label: string, accessUrl: string): EmailContent {
  const subject = "Invitación de boda - Isabel America y Vicente Andrés";
  const text = [
    "¡Nos casamos!",
    "",
    "Nos encantaría contar con ustedes en este día tan especial para nosotros.",
    "",
    `Invitación: ${label}`,
    "",
    `CONFIRMAR ASISTENCIA: ${accessUrl}`,
    "",
    `Confirmen su asistencia antes del ${RSVP_DEADLINE}. Si el enlace no funciona, entren en ${LOGIN_URL} con su correo electrónico.`,
    "",
    "¿Preguntas? Escríbannos a boda@vichisa.com",
  ].join("\n");

  const html = mailFrame({
    heading: "¡Nos casamos!",
    subtitle: "Nos encantaría contar con ustedes en este día tan especial para nosotros.",
    image: INVITATION_IMAGE,
    rows: [
      divider(30),
      labelRow(`Invitación: ${escapeHtml(label)}`),
      ctaButton("Confirmar asistencia", accessUrl),
      divider(32),
      footerRow([
        `Confirmen su asistencia antes del <strong>${RSVP_DEADLINE}.</strong> Si el enlace no funciona, entren en <a href="${LOGIN_URL}" style="${LINK_STYLE}">vichisa.com/login</a> con su correo electrónico.`,
        `¿Preguntas? Escríbannos a <a href="${CONTACT_URL}" style="${LINK_STYLE}">boda@vichisa.com</a>`,
      ]),
    ],
  });

  return { subject, html, text };
}

/**
 * Reminder for invitations that have not answered yet. PP-64 · carries the
 * same access link as the original invitation, so a reminder is also one
 * click away from the site.
 */
export function reminderEmail(label: string, accessUrl: string): EmailContent {
  const subject = "Recordatorio: confírmennos su asistencia · Isabel y Vicente";
  const text = [
    "Hola:",
    "",
    "Todavía no hemos recibido su confirmación para nuestra boda del viernes 9 de julio de 2027 en Vigo.",
    "",
    `Invitación: ${label}`,
    "",
    `CONFIRMAR ASISTENCIA: ${accessUrl}`,
    "",
    `Si el enlace no funciona, entren en ${LOGIN_URL} con su correo electrónico y dígannos si podrán acompañarnos antes del ${RSVP_DEADLINE}.`,
    "",
    "Si ya nos avisaron por otra vía, ignoren este correo.",
    "",
    "¿Preguntas? Escríbannos a boda@vichisa.com",
    "Isabel y Vicente · 9 de julio de 2027 · Vigo",
  ].join("\n");

  const html = mailFrame({
    heading: "Confirmen su asistencia",
    subtitle:
      "Todavía no hemos recibido su confirmación para nuestra boda del viernes 9 de julio de 2027 en Vigo.",
    rows: [
      divider(30),
      labelRow(`Invitación: ${escapeHtml(label)}`),
      ctaButton("Confirmar asistencia", accessUrl),
      divider(32),
      footerRow([
        `Si el enlace no funciona, entren en <a href="${LOGIN_URL}" style="${LINK_STYLE}">vichisa.com/login</a> con su correo electrónico y dígannos si podrán acompañarnos antes del <strong>${RSVP_DEADLINE}</strong>.`,
        "Si ya nos avisaron por otra vía, ignoren este correo.",
        `¿Preguntas? Escríbannos a <a href="${CONTACT_URL}" style="${LINK_STYLE}">boda@vichisa.com</a>`,
      ]),
    ],
  });

  return { subject, html, text };
}

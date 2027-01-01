export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

/** Spanish only, and readable as plain text on any client. */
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

  const html = `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f7f6f1;color:#1b2b03;
    font-family:system-ui,-apple-system,'Segoe UI',sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
            style="max-width:520px;background:#ffffff;border:1px solid #e2e0d6;border-radius:12px;
              padding:32px;">
            <tr>
              <td>
                <p style="margin:0 0 4px;font-size:12px;letter-spacing:2px;text-transform:uppercase;
                  color:#6b801c;">Isabel y Vicente</p>
                <h1 style="margin:0 0 16px;font-size:22px;font-weight:500;">Tu código de acceso</h1>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;">
                  Escribe este código en vichisa.com para ver la invitación y confirmar asistencia.
                </p>
                <p style="margin:0 0 24px;font-size:34px;letter-spacing:10px;font-weight:600;
                  font-family:'Courier New',monospace;">${code}</p>
                <p style="margin:0 0 8px;font-size:14px;line-height:1.6;">
                  Caduca en <strong>10 minutos</strong> y solo se puede usar una vez.
                </p>
                <p style="margin:0;font-size:13px;line-height:1.6;color:#5c6152;">
                  Si no has solicitado este código, puedes ignorar este correo.
                </p>
                <hr style="border:0;border-top:1px solid #e2e0d6;margin:28px 0 16px;" />
                <p style="margin:0;font-size:12px;color:#5c6152;">
                  9 de julio de 2027 · Vigo · <a href="mailto:boda@vichisa.com"
                    style="color:#6b801c;">boda@vichisa.com</a>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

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

/** Guest names and invitation labels are user data: never inject them raw. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function answerText(content: RsvpEmailContent): string {
  if (!content.attending) return "No podréis venir.";
  return `Venís: ${content.attendees.join(", ")}.`;
}

function shell(title: string, lines: string[], image?: { src: string; alt: string }): string {
  const imageRow = image
    ? `<tr>
                <td style="padding:0;line-height:0;">
                  <img src="${image.src}" alt="${escapeHtml(image.alt)}" width="520"
                    style="display:block;width:100%;max-width:520px;height:auto;border:0;
                      border-radius:11px 11px 0 0;" />
                </td>
              </tr>`
    : "";
  return `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f7f6f1;color:#1b2b03;
    font-family:system-ui,-apple-system,'Segoe UI',sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
            style="max-width:520px;background:#ffffff;border:1px solid #e2e0d6;border-radius:12px;">
            ${imageRow}
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 4px;font-size:12px;letter-spacing:2px;text-transform:uppercase;
                  color:#6b801c;">Isabel y Vicente</p>
                <h1 style="margin:0 0 16px;font-size:22px;font-weight:500;">${escapeHtml(title)}</h1>
                ${lines.join("\n                ")}
                <hr style="border:0;border-top:1px solid #e2e0d6;margin:28px 0 16px;" />
                <p style="margin:0;font-size:12px;color:#5c6152;">
                  9 de julio de 2027 · Vigo · <a href="mailto:boda@vichisa.com"
                    style="color:#6b801c;">boda@vichisa.com</a>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Guest confirmation; also sent when the couple answers on their behalf. */
export function rsvpGuestEmail(content: RsvpEmailContent): EmailContent {
  const answer = answerText(content);
  const subject = content.attending
    ? "Vuestra confirmación está guardada · Isabel y Vicente"
    : "Hemos registrado vuestra respuesta · Isabel y Vicente";
  const text = [
    "Hola:",
    "",
    `Hemos guardado la respuesta de «${content.label}».`,
    answer,
    "",
    "Podéis cambiarla hasta el 15 de mayo de 2027 en https://vichisa.com/rsvp",
    "Si no esperabais este correo, escribidnos a boda@vichisa.com.",
    "",
    "Isabel y Vicente · 9 de julio de 2027 · Vigo",
  ].join("\n");
  const html = shell("Respuesta guardada", [
    `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">Invitación: <strong>${escapeHtml(content.label)}</strong></p>`,
    `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${escapeHtml(answer)}</p>`,
    `<p style="margin:0;font-size:14px;line-height:1.6;">Podéis cambiarla hasta el <strong>15 de mayo de 2027</strong> en <a href="https://vichisa.com/rsvp" style="color:#6b801c;">vichisa.com/rsvp</a>.</p>`,
  ]);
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
    "Panel: https://vichisa.com/admin",
  ].join("\n");
  const dietaryNotesHtml = content.dietaryNotes
    ? `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;"><strong>Alergias e intolerancias:</strong> ${escapeHtml(content.dietaryNotes).replace(/\r?\n/g, "<br>")}</p>`
    : null;
  const html = shell(KIND_LABEL[content.kind], [
    `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;"><strong>${escapeHtml(content.label)}</strong></p>`,
    `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${escapeHtml(answer)}</p>`,
    ...(dietaryNotesHtml ? [dietaryNotesHtml] : []),
    `<p style="margin:0;font-size:14px;line-height:1.6;"><a href="https://vichisa.com/admin" style="color:#6b801c;">Abrir el panel</a></p>`,
  ]);
  return { subject, html, text };
}

const LOGIN_URL = "https://vichisa.com/login";
const RSVP_URL = "https://vichisa.com/rsvp";
const CONTACT_URL = "mailto:boda@vichisa.com";
const INVITATION_IMAGE = {
  // PP-61 · card with corrected family name (PAZO MIRANDA) on a fresh URL so
  // Gmail's image proxy cannot serve older cached artwork. Both previous files
  // stay on the server unchanged for emails already delivered.
  src: "https://vichisa.com/img/invitacion-2027-v2.jpg",
  alt: "Invitación de boda de Isabel América y Vicente Andrés: viernes 9 de julio de 2027, 5:00 p. m.",
};

/** Table-based CTA that renders reliably in email clients. */
function ctaButton(label: string, href: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 24px;">
                  <tr>
                    <td align="center" bgcolor="#6b801c" style="border-radius:8px;">
                      <a href="${href}" target="_blank"
                        style="display:inline-block;padding:14px 30px;font-size:16px;font-weight:600;
                          color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(label)}</a>
                    </td>
                  </tr>
                </table>`;
}

const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "system-ui, -apple-system, 'Segoe UI', sans-serif";

/**
 * Invitation email sent from the admin panel (both "Enviar invitaciones" and
 * "Reenviar invitaciones"). PP-61 · dark olive frame, cream inner card, portrait
 * card image full-bleed on top and the couple's approved layout below it, with
 * the personalized invitation label. Table-based inline CSS only so it renders
 * reliably in Gmail, Outlook and Apple Mail (web-safe serif/sans stacks because
 * Gmail strips @font-face).
 */
export function invitationEmail(label: string): EmailContent {
  const subject = "Invitación de boda - Isabel America y Vicente Andrés";
  const text = [
    "¡Nos casamos!",
    "",
    "Nos encantaría contar con ustedes en este día tan especial para nosotros.",
    "",
    "VIERNES 9 DE JULIO DE 2027 · 5:00 P. M.",
    "",
    "Ceremonia: Igrexa de Santa Baia de Alcabre (Avenida da Atlántida, 112 · Alcabre, Vigo)",
    "Recepción: Pazo Los Escudos (Avenida da Atlántida, 106 · Vigo)",
    "",
    `Invitación: ${label}`,
    "",
    `Confirmen su asistencia antes del 15 de mayo de 2027 en ${LOGIN_URL} con su correo electrónico.`,
    "",
    "¿Preguntas? Escríbannos a boda@vichisa.com.",
    "¡Los esperamos!",
    "",
    "9 de julio de 2027 · Vigo · boda@vichisa.com",
  ].join("\n");

  const divider = (topSpace: number) => `<tr>
                <td style="padding:${topSpace}px 26px 0;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="border-top:1px solid #d9d7cb;height:1px;line-height:1px;font-size:0;">&nbsp;</td>
                    </tr>
                  </table>
                </td>
              </tr>`;

  const html = `<!doctype html>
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
      style="background-color:#1b2b04;-webkit-text-size-adjust:100%;text-size-adjust:100%;">
      <tr>
        <td align="center" style="padding:26px 14px 42px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
            style="max-width:480px;">
            <tr>
              <td align="center" style="padding:0 0 30px;">
                <p style="margin:0;font-family:${SANS};font-size:12px;line-height:17px;letter-spacing:0.28em;
                  color:#bac2a6;">ISABEL Y VICENTE</p>
              </td>
            </tr>
            <tr>
              <td>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f3f1e5"
                  style="background-color:#f3f1e5;border:1px solid #e3e1d3;border-radius:4px;">
                  <tr>
                    <td style="padding:0;line-height:0;">
                      <img src="${INVITATION_IMAGE.src}" alt="${escapeHtml(INVITATION_IMAGE.alt)}" width="480"
                        style="display:block;width:100%;max-width:100%;height:auto;border:0;
                          border-radius:3px 3px 0 0;" />
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding:50px 26px 0;">
                      <p style="margin:0 0 28px;font-family:${SERIF};font-size:32px;line-height:38px;
                        font-weight:normal;color:#1b2b03;">¡Nos casamos!</p>
                      <p style="margin:0 auto;max-width:350px;font-family:${SERIF};font-style:italic;
                        font-size:17px;line-height:32px;color:#555843;">Nos encantaría contar con ustedes en este día tan especial para nosotros.</p>
                    </td>
                  </tr>
                  ${divider(28)}
                  <tr>
                    <td align="center" style="padding:36px 20px 0;">
                      <p style="margin:0;font-family:${SERIF};font-size:13px;line-height:20px;letter-spacing:0.2em;
                        color:#4b4f3b;">VIERNES 9 DE JULIO DE 2027</p>
                      <p style="margin:8px 0 0;font-family:${SERIF};font-size:13px;line-height:20px;letter-spacing:0.2em;
                        color:#666954;">5:00 P. M.</p>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding:28px 20px 0;">
                      <p style="margin:0 0 8px;font-family:${SANS};font-size:11px;line-height:16px;letter-spacing:0.24em;
                        color:#7b7e69;">CEREMONIA</p>
                      <p style="margin:0 0 6px;font-family:${SANS};font-size:17px;line-height:22px;font-weight:500;
                        color:#232a12;">Igrexa de Santa Baia de Alcabre</p>
                      <p style="margin:0;font-family:${SANS};font-size:13px;line-height:20px;
                        color:#6b6e5a;"><a href="https://www.google.com/maps/search/?api=1&amp;query=Igrexa+de+Santa+Baia+de+Alcabre+Vigo" style="color:#6b6e5a;text-decoration:none;">Avenida da Atlántida, 112 · Alcabre, Vigo</a></p>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding:28px 20px 0;">
                      <p style="margin:0 0 8px;font-family:${SANS};font-size:11px;line-height:16px;letter-spacing:0.24em;
                        color:#7b7e69;">RECEPCIÓN</p>
                      <p style="margin:0 0 6px;font-family:${SANS};font-size:17px;line-height:22px;font-weight:500;
                        color:#232a12;">Pazo Los Escudos</p>
                      <p style="margin:0;font-family:${SANS};font-size:13px;line-height:20px;
                        color:#6b6e5a;"><a href="https://www.google.com/maps/search/?api=1&amp;query=Pazo+Los+Escudos+Hotel+Vigo" style="color:#6b6e5a;text-decoration:none;">Avenida da Atlántida, 106 · Vigo</a></p>
                    </td>
                  </tr>
                  ${divider(38)}
                  <tr>
                    <td align="center" style="padding:30px 20px 0;">
                      <p style="margin:0;font-family:${SERIF};font-size:16px;line-height:22px;
                        color:#2d3320;">Invitación: ${escapeHtml(label)}</p>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding:22px 0 0;">
                      <table role="presentation" width="333" cellpadding="0" cellspacing="0" align="center"
                        style="width:333px;max-width:80%;margin:0 auto;">
                        <tr>
                          <td align="center" bgcolor="#1b2b03" style="border-radius:2px;">
                            <a href="${RSVP_URL}" target="_blank"
                              style="display:block;padding:16px 18px;font-family:${SANS};font-size:13px;line-height:20px;
                                font-weight:500;letter-spacing:0.18em;text-transform:uppercase;
                                color:#f2f1e9;text-decoration:none;">Confirmar asistencia</a>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  <tr>
                    <td align="center" style="padding:34px 26px 36px;">
                      <p style="margin:0 0 14px;font-family:${SERIF};font-size:14px;line-height:1.85;
                        color:#454a34;">Confirmen su asistencia antes del <strong>15 de mayo de 2027</strong> en
                        <a href="${LOGIN_URL}?next=/rsvp" style="color:#56631b;text-decoration:underline;">vichisa.com/login</a> con su correo electrónico.</p>
                      <p style="margin:0 0 8px;font-family:${SERIF};font-size:14px;line-height:25px;
                        color:#454a34;">¿Preguntas? Escríbannos a <a href="${CONTACT_URL}" style="color:#56631b;text-decoration:underline;">boda@vichisa.com</a></p>
                      <p style="margin:0;font-family:${SERIF};font-size:14px;line-height:24px;color:#454a34;">¡Los esperamos!</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:24px 8px 4px;">
                <p style="margin:0;font-family:${SANS};font-size:11px;letter-spacing:0.18em;
                  color:#bac2a6;">9 DE JULIO DE 2027 · VIGO · <a href="${CONTACT_URL}" style="color:#bac2a6;text-decoration:none;">boda@vichisa.com</a></p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  return { subject, html, text };
}

/** Reminder for invitations that have not answered yet. */
export function reminderEmail(label: string): EmailContent {
  const subject = "Recordatorio: confírmennos su asistencia · Isabel y Vicente";
  const text = [
    "Hola,",
    "",
    "Todavía no hemos recibido su confirmación para nuestra boda del viernes 9 de julio de 2027 en Vigo.",
    "",
    `Invitación: ${label}`,
    "",
    `Entren a ${LOGIN_URL} con su correo electrónico y déjennos saber si podrán acompañarnos antes del 15 de mayo de 2027.`,
    "",
    "Si ya nos avisaron por otra vía, ignoren este correo.",
    "",
    "¡Los esperamos!",
    "Isabel y Vicente · 9 de julio de 2027 · Vigo",
  ].join("\n");
  const html = shell("Confirmen su asistencia", [
    `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">Todavía no hemos recibido su confirmación para nuestra boda del viernes <strong>9 de julio de 2027</strong> en <strong>Vigo</strong>.</p>`,
    `<p style="margin:0;font-size:14px;line-height:1.6;">Invitación: <strong>${escapeHtml(label)}</strong></p>`,
    ctaButton("Confirmar asistencia", LOGIN_URL),
    `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;">Entren a <a href="${LOGIN_URL}" style="color:#6b801c;">vichisa.com/login</a> con su correo electrónico y déjennos saber si podrán acompañarnos antes del <strong>15 de mayo de 2027</strong>.</p>`,
    `<p style="margin:0;font-size:14px;line-height:1.6;color:#5c6152;">Si ya nos avisaron por otra vía, ignoren este correo.</p>`,
  ]);
  return { subject, html, text };
}

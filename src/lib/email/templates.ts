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
  /** The drinks the guest picked (PP-43). */
  drinks?: string | null;
  /** The song they asked for (PP-43). */
  song?: string | null;
  /** The message they wrote (PP-43). */
  message?: string | null;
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

function shell(title: string, lines: string[]): string {
  return `<!doctype html>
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

/**
 * Couple notification: names plus private dietary details for catering, and
 * the drinks, song and message the guest added (PP-43).
 *
 * This is the email the couple actually reads, so the catering-critical
 * detail comes first and the rest follows.
 */
export function rsvpCoupleEmail(content: RsvpEmailContent): EmailContent {
  const answer = answerText(content);
  const subject = `${KIND_LABEL[content.kind]} · ${content.label}`;

  const extras: string[] = [];
  if (content.drinks) extras.push(`Bebidas: ${content.drinks}`);
  if (content.song) extras.push(`Canción: ${content.song}`);
  if (content.message) extras.push(`Mensaje: ${content.message}`);

  const text = [
    `${KIND_LABEL[content.kind]}: ${content.label}`,
    "",
    answer,
    ...(content.dietaryNotes ? ["", `Alergias e intolerancias: ${content.dietaryNotes}`] : []),
    ...(extras.length > 0 ? ["", ...extras] : []),
    "",
    "Panel: https://vichisa.com/admin",
  ].join("\n");

  const dietaryNotesHtml = content.dietaryNotes
    ? `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;"><strong>Alergias e intolerancias:</strong> ${escapeHtml(content.dietaryNotes).replace(/\r?\n/g, "<br>")}</p>`
    : null;

  const extrasHtml = extras.map((line) => {
    const separator = line.indexOf(":");
    const key = escapeHtml(line.slice(0, separator));
    const value = escapeHtml(line.slice(separator + 1).trim()).replace(/\r?\n/g, "<br>");
    return `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;"><strong>${key}:</strong> ${value}</p>`;
  });

  const html = shell(KIND_LABEL[content.kind], [
    `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;"><strong>${escapeHtml(content.label)}</strong></p>`,
    `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${escapeHtml(answer)}</p>`,
    ...(dietaryNotesHtml ? [dietaryNotesHtml] : []),
    ...extrasHtml,
    `<p style="margin:0;font-size:14px;line-height:1.6;"><a href="https://vichisa.com/admin" style="color:#6b801c;">Abrir el panel</a></p>`,
  ]);
  return { subject, html, text };
}

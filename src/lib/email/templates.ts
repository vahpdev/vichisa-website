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

import { loginCodeEmail } from "./templates";

const RESEND_URL = "https://api.resend.com/emails";
const DEFAULT_FROM = "Isabel y Vicente <boda@vichisa.com>";

/**
 * Resend over HTTPS: no SDK, no extra dependency. Without a key, development
 * prints the code to the local console so the flow stays testable; production
 * throws instead of pretending the email went out.
 */
export async function sendLoginCodeEmail(
  env: Env,
  to: string,
  code: string,
  isDev: boolean,
): Promise<void> {
  if (!env.RESEND_API_KEY) {
    if (isDev) {
      console.log(`[auth] RESEND_API_KEY is not set. Código para ${to}: ${code}`);
      return;
    }
    throw new Error("RESEND_API_KEY is not configured");
  }

  const { subject, html, text } = loginCodeEmail(code);
  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: env.EMAIL_FROM ?? DEFAULT_FROM, to: [to], subject, html, text }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Resend responded ${response.status}: ${detail.slice(0, 200)}`);
  }
}

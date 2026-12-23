import { loginCodeEmail, type EmailContent } from "./templates";

const RESEND_URL = "https://api.resend.com/emails";
const DEFAULT_FROM = "Isabel y Vicente <boda@vichisa.com>";

/**
 * Resend over HTTPS: no SDK, no extra dependency. Without a key, development
 * prints the email to the local console so flows stay testable; production
 * throws instead of pretending the email went out.
 */
export async function sendEmail(
  env: Env,
  to: string[],
  { subject, html, text }: EmailContent,
  isDev: boolean,
): Promise<void> {
  if (to.length === 0) return;
  if (!env.RESEND_API_KEY) {
    if (isDev) {
      console.log(`[email] RESEND_API_KEY is not set. Para ${to.join(", ")}: ${subject}\n${text}`);
      return;
    }
    throw new Error("RESEND_API_KEY is not configured");
  }

  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: env.EMAIL_FROM ?? DEFAULT_FROM, to, subject, html, text }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Resend responded ${response.status}: ${detail.slice(0, 200)}`);
  }
}

export async function sendLoginCodeEmail(
  env: Env,
  to: string,
  code: string,
  isDev: boolean,
): Promise<void> {
  await sendEmail(env, [to], loginCodeEmail(code), isDev);
}

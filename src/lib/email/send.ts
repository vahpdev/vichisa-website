import { loginCodeEmail, type EmailContent } from "./templates";

const RESEND_URL = "https://api.resend.com/emails";
const RESEND_BATCH_LIMIT = 100;
const DEFAULT_FROM = "Isabel y Vicente <boda@vichisa.com>";

export interface OutboundEmail {
  to: string[];
  content: EmailContent;
}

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

/**
 * Sends many emails through Resend's batch endpoint (100 per request), which
 * keeps bulk invitation sends well inside the rate limit. Returns one boolean
 * per input, in order: `true` means Resend accepted that email. A failed batch
 * marks its whole chunk `false` and never throws, so the caller can roll back
 * the corresponding log rows and let the next click retry them.
 */
export async function sendEmailBatch(
  env: Env,
  emails: OutboundEmail[],
  isDev: boolean,
): Promise<boolean[]> {
  const results = new Array<boolean>(emails.length).fill(false);
  const pending: { email: OutboundEmail; index: number }[] = [];
  emails.forEach((email, index) => {
    if (email.to.length === 0) results[index] = true;
    else pending.push({ email, index });
  });
  if (pending.length === 0) return results;

  if (!env.RESEND_API_KEY) {
    if (isDev) {
      for (const { email } of pending) {
        console.log(
          `[email] RESEND_API_KEY is not set. Para ${email.to.join(", ")}: ${email.content.subject}\n${email.content.text}`,
        );
      }
      for (const { index } of pending) results[index] = true;
      return results;
    }
    throw new Error("RESEND_API_KEY is not configured");
  }

  const from = env.EMAIL_FROM ?? DEFAULT_FROM;
  for (let start = 0; start < pending.length; start += RESEND_BATCH_LIMIT) {
    const chunk = pending.slice(start, start + RESEND_BATCH_LIMIT);
    const payload = chunk.map(({ email }) => ({
      from,
      to: email.to,
      subject: email.content.subject,
      html: email.content.html,
      text: email.content.text,
    }));
    try {
      const response = await fetch(`${RESEND_URL}/batch`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const detail = await response.text();
        console.error(`[email] Resend batch responded ${response.status}: ${detail.slice(0, 200)}`);
        continue;
      }
      for (const { index } of chunk) results[index] = true;
    } catch (error) {
      console.error("[email] Resend batch request failed", error);
    }
  }
  return results;
}

export async function sendLoginCodeEmail(
  env: Env,
  to: string,
  code: string,
  isDev: boolean,
): Promise<void> {
  await sendEmail(env, [to], loginCodeEmail(code), isDev);
}

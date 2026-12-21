const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

interface SiteverifyResponse {
  success?: boolean;
}

/**
 * Server-side Turnstile verification, always tied to the client IP when
 * Cloudflare provides one. Without a secret, local development skips the check
 * and production refuses the request: an unconfigured widget must never become
 * an open door.
 */
export async function verifyTurnstile(
  env: Env,
  token: string,
  ip: string | null,
  isDev: boolean,
): Promise<boolean> {
  const secret = env.TURNSTILE_SECRET;
  if (!secret) {
    if (isDev) {
      console.warn("[auth] TURNSTILE_SECRET is not set; skipping verification in development");
      return true;
    }
    console.error("[auth] TURNSTILE_SECRET is not configured");
    return false;
  }
  if (!token) return false;

  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set("remoteip", ip);

  try {
    const response = await fetch(SITEVERIFY_URL, { method: "POST", body });
    if (!response.ok) return false;
    const result = (await response.json()) as SiteverifyResponse;
    return result.success === true;
  } catch (error) {
    console.error("[auth] Turnstile verification failed", error);
    return false;
  }
}

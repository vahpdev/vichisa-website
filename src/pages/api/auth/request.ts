import type { APIRoute } from "astro";

import { isAdminEmail, parseAdminEmails } from "../../../lib/auth/admin";
import { issueCode } from "../../../lib/auth/codes";
import { isValidEmail, normalizeEmail } from "../../../lib/auth/email";
import { findActiveInvitationId } from "../../../lib/auth/invitations";
import { safeNext } from "../../../lib/auth/next";
import {
  EMAIL_LIMIT_PER_HOUR,
  IP_LIMIT_PER_HOUR,
  isThrottled,
  type ThrottleRule,
} from "../../../lib/auth/throttle";
import { sendLoginCodeEmail } from "../../../lib/email/send";
import { getEnv, requireSessionSecret, waitUntil } from "../../../lib/env";
import { clientIp, isSameOriginRequest, loginLocation, redirect } from "../../../lib/http";
import { verifyTurnstile } from "../../../lib/turnstile";

/**
 * Requests a login code. Every outcome redirects to the same "check your inbox"
 * screen — unknown address, throttled, inactive invitation or emailed — so the
 * guest list cannot be probed through this endpoint. The email itself is sent
 * with `waitUntil`, which also keeps the response timing flat.
 */
export const POST: APIRoute = async ({ request, url }) => {
  const env = getEnv();
  const isDev = import.meta.env.DEV;
  const form = await request.formData().catch(() => null);
  const email = normalizeEmail(form?.get("email"));
  const next = safeNext(form?.get("next"));
  const back = (error?: string) =>
    redirect(
      loginLocation(url, {
        error,
        email: email || undefined,
        next: next === "/" ? undefined : next,
      }),
    );
  const sent = redirect(
    loginLocation(url, {
      enviado: "1",
      email: email || undefined,
      next: next === "/" ? undefined : next,
    }),
  );

  if (!isSameOriginRequest(request)) return back("origen");

  const token =
    typeof form?.get("cf-turnstile-response") === "string"
      ? String(form?.get("cf-turnstile-response"))
      : "";
  const ip = clientIp(request);
  if (!(await verifyTurnstile(env, token, ip, isDev))) return back("turnstile");

  if (!isValidEmail(email)) return sent;

  try {
    const secret = requireSessionSecret(env);
    const rules: ThrottleRule[] = [{ key: `email:${email}`, limit: EMAIL_LIMIT_PER_HOUR }];
    if (ip) rules.push({ key: `ip:${ip}`, limit: IP_LIMIT_PER_HOUR });
    if (await isThrottled(env.DB, rules)) return sent;

    // Admins get a code even when they are not on the guest list; everyone
    // else needs an active invitation. The response is identical either way.
    const isAdmin = isAdminEmail(email, parseAdminEmails(env.ADMIN_EMAILS));
    const invitationId = await findActiveInvitationId(env.DB, email);
    if (invitationId === null && !isAdmin) return sent;

    const { code } = await issueCode(env.DB, secret, email);
    waitUntil(
      sendLoginCodeEmail(env, email, code, isDev).catch((error: unknown) => {
        console.error("[auth] login code delivery failed", error);
      }),
    );
    return sent;
  } catch (error) {
    console.error("[auth] code request failed", error);
    return back("origen");
  }
};

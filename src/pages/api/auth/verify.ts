import type { APIRoute } from "astro";

import { isAdminEmail, parseAdminEmails } from "../../../lib/auth/admin";
import { isCodeFormat, verifyCode } from "../../../lib/auth/codes";
import { isValidEmail, normalizeEmail } from "../../../lib/auth/email";
import { findActiveInvitationId } from "../../../lib/auth/invitations";
import { safeNext } from "../../../lib/auth/next";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "../../../lib/auth/session";
import { getEnv, requireSessionSecret } from "../../../lib/env";
import { isSameOriginRequest, loginLocation, redirect } from "../../../lib/http";

/** Exchanges a valid code for a session cookie and redirects to `next`. */
export const POST: APIRoute = async ({ request, url, cookies }) => {
  const env = getEnv();
  const form = await request.formData().catch(() => null);
  const email = normalizeEmail(form?.get("email"));
  const code = typeof form?.get("code") === "string" ? String(form?.get("code")).trim() : "";
  const next = safeNext(form?.get("next"));
  const back = (error: string) =>
    redirect(
      loginLocation(url, {
        enviado: "1",
        error,
        email: email || undefined,
        next: next === "/" ? undefined : next,
      }),
    );

  if (!isSameOriginRequest(request)) return back("origen");
  if (!isValidEmail(email) || !isCodeFormat(code)) return back("codigo");

  try {
    const secret = requireSessionSecret(env);
    const valid = await verifyCode(env.DB, secret, email, code);
    if (!valid) return back("codigo");

    // A consumed code must not resurrect access for a deactivated invitation.
    const isAdmin = isAdminEmail(email, parseAdminEmails(env.ADMIN_EMAILS));
    const invitationId = await findActiveInvitationId(env.DB, email);
    if (!isAdmin && invitationId === null) return back("codigo");

    const { token } = await createSession(env.DB, email);
    cookies.set(SESSION_COOKIE, token, sessionCookieOptions(url));
    return redirect(next);
  } catch (error) {
    console.error("[auth] code verification failed", error);
    return back("codigo");
  }
};

import type { APIRoute } from "astro";

import { resolveInvitationLink } from "../lib/auth/invitation-links";
import { createSession, SESSION_COOKIE, sessionCookieOptions } from "../lib/auth/session";
import { getEnv } from "../lib/env";
import { loginLocation, redirect } from "../lib/http";

/**
 * PP-16 · invitation-link login for guests without email. The link is public
 * (allowlisted in the middleware) but only a valid, unrevoked token on an
 * active invitation exchanges for a session; anything else goes to /login with
 * a generic error and gets no cookie.
 *
 * PP-64 · the guest lands on Inicio (the top of the single page) with their
 * invitation already attached, not scrolled to the RSVP section: the RSVP
 * form is one click away, through the hero button or the menu.
 */
export const GET: APIRoute = async ({ url, cookies }) => {
  const env = getEnv();
  const invitationId = await resolveInvitationLink(env.DB, url.searchParams.get("token") ?? "");
  if (invitationId === null) return redirect(loginLocation(url, { error: "enlace" }));

  const { token } = await createSession(env.DB, null, invitationId);
  cookies.set(SESSION_COOKIE, token, sessionCookieOptions(url));
  return redirect("/");
};

import type { APIRoute } from "astro";

import { revokeSession, SESSION_COOKIE } from "../../../lib/auth/session";
import { getEnv } from "../../../lib/env";
import { isSameOriginRequest, loginLocation, redirect } from "../../../lib/http";

/** Revokes the session row as well as clearing the cookie, so the old token dies. */
export const POST: APIRoute = async ({ request, url, cookies }) => {
  if (!isSameOriginRequest(request)) {
    return redirect(loginLocation(url, { error: "origen" }));
  }

  const token = cookies.get(SESSION_COOKIE)?.value ?? "";
  if (token) {
    try {
      await revokeSession(getEnv().DB, token);
    } catch (error) {
      console.error("[auth] session revocation failed", error);
    }
  }

  cookies.delete(SESSION_COOKIE, { path: "/" });
  return redirect(loginLocation(url, { salida: "1" }));
};

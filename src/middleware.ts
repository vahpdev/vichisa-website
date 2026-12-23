import type { MiddlewareHandler } from "astro";

import { parseAdminEmails } from "./lib/auth/admin";
import { safeNext } from "./lib/auth/next";
import { resolveSession, SESSION_COOKIE } from "./lib/auth/session";
import { getEnv } from "./lib/env";
import {
  forbiddenResponse,
  loginLocation,
  redirect,
  serverErrorResponse,
  unauthorizedResponse,
} from "./lib/http";
import { applySecurityHeaders } from "./lib/security-headers";
import { normalizePath } from "./config";

/**
 * Default-deny session gate. Only the login flow and the public assets are
 * reachable without a session; every other route — including the ones that do
 * not exist yet — requires one. Static assets are normally served by the
 * Cloudflare assets binding before the Worker runs, but they are allowlisted
 * here too so a `run_worker_first` change cannot lock the site.
 *
 * A guest session is only valid while its invitation stays active, and /admin
 * additionally requires an ADMIN_EMAILS address (403 otherwise).
 */
const PUBLIC_PATHS = new Set([
  "/login",
  // PP-16 · invitation-link exchange; the token itself is the credential.
  "/invitacion",
  "/api/auth/request",
  "/api/auth/verify",
  "/api/auth/logout",
]);
const PUBLIC_FILES = new Set([
  "/favicon.ico",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
  "/og.jpg",
  "/site.webmanifest",
  "/robots.txt",
]);
const PUBLIC_PREFIXES = ["/fonts/", "/img/", "/_astro/"];

function isPublic(path: string): boolean {
  return (
    PUBLIC_PATHS.has(path) ||
    PUBLIC_FILES.has(path) ||
    PUBLIC_PREFIXES.some((p) => path.startsWith(p))
  );
}

/** Non-GET traffic and API/fetch callers get 401 instead of a login redirect. */
function wantsJson(request: Request, path: string): boolean {
  if (path.startsWith("/api/")) return true;
  if (!["GET", "HEAD"].includes(request.method)) return true;
  const accept = request.headers.get("Accept") ?? "";
  const requestedWith = request.headers.get("X-Requested-With") ?? "";
  return accept.includes("application/json") || requestedWith === "XMLHttpRequest";
}

export const onRequest: MiddlewareHandler = async (context, next) => {
  const { url, request, locals, cookies } = context;
  const path = normalizePath(url.pathname);
  const respond = (response: Response) =>
    applySecurityHeaders(response, { turnstile: path === "/login" });

  const token = cookies.get(SESSION_COOKIE)?.value ?? "";
  try {
    const env = getEnv();
    locals.session = token
      ? await resolveSession(env.DB, token, parseAdminEmails(env.ADMIN_EMAILS))
      : null;
  } catch (error) {
    // Fail closed: a database error must never turn into anonymous access.
    console.error("[gate] session resolution failed", error);
    return respond(serverErrorResponse());
  }

  const session = locals.session;

  if (isPublic(path)) {
    if (session && path === "/login") {
      return respond(redirect(safeNext(url.searchParams.get("next"))));
    }
    return respond(await next());
  }

  if (!session) {
    if (wantsJson(request, path)) return respond(unauthorizedResponse());
    return respond(
      redirect(
        loginLocation(url, {
          next: path === "/" ? undefined : `${url.pathname}${url.search}`,
          expirada: token ? "1" : undefined,
        }),
      ),
    );
  }

  if (path.startsWith("/admin") && !session.isAdmin) return respond(forbiddenResponse());

  return respond(await next());
};

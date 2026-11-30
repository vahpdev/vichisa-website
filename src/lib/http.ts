/** Small HTTP helpers shared by the auth endpoints and the middleware. */

export function redirect(location: string, status = 303): Response {
  return new Response(null, { status, headers: { Location: location } });
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

/** Cloudflare always sets this header on public traffic; absent in local dev. */
export function clientIp(request: Request): string | null {
  return request.headers.get("CF-Connecting-IP");
}

/**
 * CSRF guard for the cookie-authenticated POSTs. Browsers send `Origin` on every
 * cross-origin POST and `Sec-Fetch-Site` on every navigation, so a missing pair
 * means a non-browser client (curl, tests) rather than an attack.
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (origin) {
    try {
      if (new URL(origin).origin !== new URL(request.url).origin) return false;
    } catch {
      return false;
    }
  }

  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite && !["same-origin", "same-site", "none"].includes(fetchSite)) return false;
  return true;
}

export function loginLocation(url: URL, params: Record<string, string | undefined>): string {
  const target = new URL("/login", url);
  for (const [key, value] of Object.entries(params)) {
    if (value) target.searchParams.set(key, value);
  }
  return `${target.pathname}${target.search}`;
}

function errorPage(title: string, message: string, action: string, href: string): string {
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>${title} · Isabel y Vicente</title>
    <style>
      body{margin:0;background:#1b2b03;color:#f2f1e9;font:300 16px/1.65 system-ui,sans-serif;
        display:grid;place-items:center;min-height:100vh;padding:24px;text-align:center}
      h1{font-weight:400;font-size:2rem;margin:0 0 12px}
      p{color:#bac2a6;margin:0 0 24px;max-width:32rem}
      a{display:inline-block;background:#a8bf4a;color:#13200a;border-radius:999px;
        padding:12px 24px;text-decoration:none;font-weight:600}
    </style>
  </head>
  <body>
    <main>
      <h1>${title}</h1>
      <p>${message}</p>
      <a href="${href}">${action}</a>
    </main>
  </body>
</html>`;
}

export function forbiddenResponse(): Response {
  return new Response(
    errorPage(
      "Acceso restringido",
      "Esta zona es solo para los novios. Si necesitas ayuda con tu invitación, escríbenos.",
      "Volver al inicio",
      "/",
    ),
    { status: 403, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

export function unauthorizedResponse(): Response {
  return json({ error: "unauthorized" }, 401);
}

export function serverErrorResponse(): Response {
  return new Response(
    errorPage(
      "Ha ocurrido un error",
      "No hemos podido completar la solicitud. Inténtalo de nuevo en unos minutos.",
      "Volver al inicio",
      "/",
    ),
    { status: 500, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

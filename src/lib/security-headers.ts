/**
 * Security headers applied to every response the Worker returns.
 *
 * Kept in its own module so middleware, the 404/500 routes and any adapter
 * fallback can share exactly one policy. CSP is intentionally strict: all
 * assets are self-hosted. Turnstile is the only third-party origin and it is
 * added only on /login, the one page that renders the widget.
 */
const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

export const BASE_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy":
    "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
};

export function buildCsp(turnstile = false): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${turnstile ? ` ${TURNSTILE_ORIGIN}` : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${turnstile ? ` ${TURNSTILE_ORIGIN}` : ""}`,
    "media-src 'self'",
    "object-src 'none'",
    ...(turnstile ? [`frame-src ${TURNSTILE_ORIGIN}`] : []),
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}

/** Baseline policy, mirrored in `public/_headers` for static assets. */
export const SECURITY_HEADERS: Record<string, string> = {
  ...BASE_HEADERS,
  "Content-Security-Policy": buildCsp(),
};

export interface SecurityHeaderOptions {
  /** Adds the Turnstile origin to script/connect/frame-src. Only /login needs it. */
  turnstile?: boolean;
}

/**
 * Returns a copy of `response` with the security policy applied. Existing
 * headers are never overwritten, except for HTML/JSON caching: gated content
 * must never be stored by a shared cache or resurrected with the back button.
 */
export function applySecurityHeaders(
  response: Response,
  options: SecurityHeaderOptions = {},
): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(BASE_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  if (!headers.has("Content-Security-Policy")) {
    headers.set("Content-Security-Policy", buildCsp(options.turnstile ?? false));
  }

  const contentType = headers.get("Content-Type") ?? "";
  if (contentType.includes("text/html") || contentType.includes("application/json")) {
    headers.set("Cache-Control", "no-store");
    if (contentType.includes("text/html")) {
      headers.set("X-Robots-Tag", "noindex, nofollow");
    }
  }

  // Null-body statuses (101/103/204/205/304) must not carry a body.
  const nullBodyStatus = [101, 103, 204, 205, 304].includes(response.status);
  const body = nullBodyStatus ? null : response.body;

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

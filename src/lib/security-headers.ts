/**
 * Security headers applied to every response the Worker returns.
 *
 * Kept in its own module so middleware, the 404/500 routes and any adapter
 * fallback can share exactly one policy. CSP is intentionally strict: all
 * assets are self-hosted. Turnstile is the only third-party origin and will be
 * added in M3 (script-src + connect-src).
 */
export const SECURITY_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy":
    "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "media-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; "),
};

/**
 * Returns a copy of `response` with the security headers added. Existing
 * headers are never overwritten (e.g. Cache-Control from the adapter).
 */
export function applySecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(name)) {
      headers.set(name, value);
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

import type { MiddlewareHandler } from "astro";

import { applySecurityHeaders } from "./lib/security-headers";

/**
 * Stamps the security headers on every response.
 *
 * The session gate lands with PP-14 (auth is not implemented yet). Custom
 * 404/500 routes ensure error responses also pass through this middleware.
 */
export const onRequest: MiddlewareHandler = async (_context, next) => {
  const response = await next();
  return applySecurityHeaders(response);
};

import type { APIRoute } from "astro";

import { getEnv } from "../../lib/env";
import { buildRsvpCsv, listRsvpOverview } from "../../lib/panel";

/**
 * Downloads the RSVP overview as CSV (PP-17). Session + admin are enforced by
 * the middleware for every /admin/* route; this is a safe GET, so no CSRF
 * check is needed.
 */
export const GET: APIRoute = async () => {
  const overview = await listRsvpOverview(getEnv().DB);
  const csv = buildRsvpCsv(overview);
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="confirmaciones-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
};

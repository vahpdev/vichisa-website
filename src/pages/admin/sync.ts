import type { APIRoute } from "astro";

import { getEnv } from "../../lib/env";
import { isSameOriginRequest, redirect } from "../../lib/http";
import { runCsvImport } from "../../lib/sync/import";

/**
 * "Sync now" button (PP-12). The middleware already restricts every /admin/*
 * route to ADMIN_EMAILS, so this only adds the CSRF origin check and runs the
 * import, then bounces back to /admin with the outcome for the page to show.
 */
export const POST: APIRoute = async ({ request, url, locals }) => {
  const back = (sync: string) => {
    const target = new URL("/admin", url);
    target.searchParams.set("sync", sync);
    return redirect(`${target.pathname}${target.search}`);
  };

  if (!isSameOriginRequest(request)) return back("error");

  try {
    const actor = locals.session?.email ?? "admin";
    const summary = await runCsvImport(getEnv(), actor);
    return back(summary.status);
  } catch (error) {
    console.error("[sync] manual import failed", error);
    return back("error");
  }
};

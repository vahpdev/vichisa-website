import { handle } from "@astrojs/cloudflare/handler";

import { runCsvImport } from "./lib/sync/import";

/**
 * Custom Worker entry. The adapter's default entry only exports `fetch`, which
 * cannot answer Cloudflare Cron Triggers — those invoke the `scheduled`
 * handler. This entry wraps the Astro `handle` for HTTP and adds `scheduled`
 * for the PP-12 import cron. It is wired as `main` in `wrangler.jsonc`.
 *
 * The import runs in `waitUntil` so the trigger returns immediately; a failure
 * is logged, not thrown, so one bad run does not retry-loop the trigger.
 */
export default {
  async fetch(request, env, ctx) {
    return handle(request, env, ctx);
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      runCsvImport(env, "cron").catch((error: unknown) => {
        console.error("[sync] scheduled import failed", error);
      }),
    );
  },
} satisfies ExportedHandler<Env>;

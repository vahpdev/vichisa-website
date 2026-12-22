import { handle } from "@astrojs/cloudflare/handler";

import { cleanupExpired } from "./lib/retention";
import { runCsvImport } from "./lib/sync/import";

/**
 * Custom Worker entry. The adapter's default entry only exports `fetch`, which
 * cannot answer Cloudflare Cron Triggers — those invoke the `scheduled`
 * handler. This entry wraps the Astro `handle` for HTTP and adds `scheduled`
 * for the recurring maintenance: the PP-12 import and the PP-19 retention
 * cleanup. It is wired as `main` in `wrangler.jsonc`.
 *
 * Both run in `waitUntil` so the trigger returns immediately; each failure is
 * logged, not thrown, so one bad run does not retry-loop the trigger.
 */
export default {
  async fetch(request, env, ctx) {
    return handle(request, env, ctx);
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      (async () => {
        try {
          await runCsvImport(env, "cron");
        } catch (error) {
          console.error("[sync] scheduled import failed", error);
        }
        try {
          const counts = await cleanupExpired(env.DB);
          console.log("[retention] cleanup", counts);
        } catch (error) {
          console.error("[retention] cleanup failed", error);
        }
      })(),
    );
  },
} satisfies ExportedHandler<Env>;

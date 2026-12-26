import cloudflare from "@astrojs/cloudflare";
import { defineConfig } from "astro/config";

import { ibanGuard } from "./src/integrations/iban-guard.ts";

export default defineConfig({
  site: "https://vichisa.com",
  output: "server",
  // No Astro sessions: authentication uses our own signed cookie (PP-13/PP-14).
  // This also stops the adapter from auto-injecting a SESSION KV binding without
  // a namespace id, which `wrangler deploy` rejects (error 10021).
  session: false,
  adapter: cloudflare({
    platformProxy: { enabled: true },
    // No astro:assets usage: serve images unchanged. Avoids the /_image
    // transformation endpoint (unbounded params, Cloudflare Images cost/quota)
    // and the injected IMAGES binding.
    imageService: "passthrough",
  }),
  // PP-48 · fails the build if the gift account number is malformed.
  integrations: [ibanGuard()],
});

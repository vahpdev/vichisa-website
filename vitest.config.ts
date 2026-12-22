import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

/**
 * Integration tests run inside workerd against the **built** Worker, so the
 * middleware, the Astro routes and the real D1 schema are all exercised. The
 * adapter writes `dist/server/wrangler.json` on every build (bindings + assets),
 * which is why `npm test` builds first.
 *
 * Secrets are test-only values injected through Miniflare bindings; outbound
 * HTTP (Turnstile, Resend) is intercepted with `fetchMock` from cloudflare:test.
 */
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./dist/server/wrangler.json" },
      miniflare: {
        bindings: {
          SESSION_SECRET: "test-secret-0123456789abcdef0123456789abcdef",
          ADMIN_EMAILS: "admin1@example.com,admin2@example.com",
          TURNSTILE_SECRET: "test-turnstile-secret",
          TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
          RESEND_API_KEY: "test-resend-key",
          SHEET_CSV_URL: "https://sheet.example.com/invites.csv",
        },
      },
    }),
  ],
  test: {
    include: ["tests/**/*.test.ts"],
    setupFiles: ["./tests/setup.ts"],
    globalSetup: ["./tests/global-setup.ts"],
  },
});

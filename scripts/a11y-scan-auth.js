import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/**
 * PP-42 · accessibility scan of the pages that need a session.
 *
 * `scripts/a11y-scan.js` covers the public routes, but every guest page
 * redirects to /login, so the RSVP form — where the new pill groups live —
 * was never actually audited. This script logs in and scans the pages that
 * only an invited guest or an admin can see.
 *
 * It seeds a known login code in the local D1 (never the remote one) and
 * logs in through the real flow, so nothing is mocked.
 *
 * Needs a running server (`npm run preview` or `wrangler dev`) and a local
 * D1 with the fixtures loaded (`npm run db:reset:local`).
 */

const BASE = process.env.BASE_URL || "http://127.0.0.1:8787";
const ADMIN = "admin1@example.com";

const PATHS = [
  "/",
  "/rsvp",
  "/boda",
  "/viaje",
  "/vigo",
  "/regalo",
  "/faq",
  "/admin",
  "/admin/rsvp",
];

/** The dev secrets, to sign a login code the app will accept. */
function sessionSecret() {
  const vars = readFileSync(".dev.vars", "utf8");
  const match = /SESSION_SECRET\s*=\s*"([^"]+)"/.exec(vars);
  if (!match) throw new Error("SESSION_SECRET not found in .dev.vars");
  return match[1];
}

/** Writes a known code into the local D1, exactly as issueCode would. */
function seedCode(email, code) {
  const row = JSON.parse(
    execFileSync("node", ["scripts/make-auth-code.mjs", email, code], {
      env: { ...process.env, SESSION_SECRET: sessionSecret() },
      encoding: "utf8",
    }),
  );
  execFileSync(
    "npx",
    [
      "wrangler",
      "d1",
      "execute",
      "vichisa-db",
      "--local",
      "--command",
      `INSERT INTO auth_codes (email, code_hmac, expires_at, attempts, consumed_at)
       VALUES ('${email}', '${row.code_hmac}', '${row.expires_at}', 0, NULL)
       ON CONFLICT(email) DO UPDATE SET
         code_hmac = excluded.code_hmac, expires_at = excluded.expires_at,
         attempts = 0, consumed_at = NULL`,
    ],
    { stdio: "pipe" },
  );
}

const CODE = "123456";
seedCode(ADMIN, CODE);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
let failed = false;

/**
 * Logs in through the real verify endpoint and returns the session cookie.
 *
 * The code is seeded straight into D1, so the "request a code" step is not
 * needed (and Turnstile would reject it outside a browser widget anyway).
 */
async function login(email, code) {
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });

  // The login form has two steps: ask for a code, then type it. Go straight
  // to the second one by posting to the verify endpoint with the known code.
  await page.evaluate(
    ([mail, digits]) => {
      const form = document.createElement("form");
      form.method = "post";
      form.action = "/api/auth/verify";
      for (const [name, value] of [
        ["email", mail],
        ["code", digits],
        ["next", "/"],
      ]) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.append(input);
      }
      document.body.append(form);
      form.submit();
    },
    [email, code],
  );

  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 15000 });
  const cookies = await context.cookies();
  await page.close();
  return cookies;
}

const session = await login(ADMIN, CODE);

for (const path of PATHS) {
  const page = await context.newPage();
  await context.addCookies(session);
  await page.goto(`${BASE}${path}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(400);

  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();

  const serious = results.violations.filter((v) => v.impact === "serious");
  const critical = results.violations.filter((v) => v.impact === "critical");

  console.log(`\n${path}`);
  console.log(
    `  violations: ${results.violations.length} (${critical.length} critical, ${serious.length} serious)`,
  );

  for (const v of [...critical, ...serious]) {
    console.log(`  ❌ ${v.impact}: ${v.help} (${v.id})`);
    for (const node of v.nodes.slice(0, 3)) {
      console.log(`     ${node.html.replace(/\s+/g, " ").slice(0, 140)}`);
    }
  }

  if (critical.length || serious.length) failed = true;
  await page.close();
}

await browser.close();

if (failed) {
  console.log("\nA11y scan failed: critical or serious issues found.");
  process.exit(1);
} else {
  console.log("\nA11y scan passed: no critical or serious issues.");
}

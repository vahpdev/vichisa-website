/**
 * Writes a known login code into the local D1 so the a11y scan can log in.
 *
 * The code is stored hashed (HMAC), exactly as `issueCode` does it, so this
 * goes through the same path the app uses. Local database only — never point
 * this at production.
 */
import { createHmac } from "node:crypto";

const email = process.argv[2] ?? "admin1@example.com";
const code = process.argv[3] ?? "123456";
const secret = process.env.SESSION_SECRET ?? "";

if (!secret) {
  console.error("SESSION_SECRET is required (it is in .dev.vars).");
  process.exit(1);
}

const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
// The same message `hmacCode` signs: vichisa:login:<email>:<expiresAt>:<code>
const hmac = createHmac("sha256", secret)
  .update(`vichisa:login:${email}:${expiresAt}:${code}`)
  .digest("hex");

console.log(
  JSON.stringify({
    email,
    code,
    expires_at: expiresAt,
    code_hmac: hmac,
  }),
);

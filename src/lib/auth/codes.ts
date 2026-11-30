import { MINUTE_MS, nowIso, toIso } from "../time";

export const CODE_TTL_MS = 10 * MINUTE_MS;
/** After this many wrong submissions the code is dead and a new one is required. */
export const CODE_MAX_ATTEMPTS = 5;

const encoder = new TextEncoder();

/** Six digits from a CSPRNG, with rejection sampling to avoid modulo bias. */
export function generateCode(): string {
  const limit = 256 - (256 % 10);
  const bytes = new Uint8Array(6);
  for (let i = 0; i < bytes.length; i++) {
    let value = 255;
    while (value >= limit) {
      crypto.getRandomValues(bytes.subarray(i, i + 1));
      value = bytes[i];
    }
    bytes[i] = value % 10;
  }
  return Array.from(bytes, (byte) => String(byte)).join("");
}

export function isCodeFormat(value: string): boolean {
  return /^\d{6}$/.test(value);
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/**
 * The stored digest binds the code to the address and to its own expiry, so a
 * code re-issued for the same email cannot be replayed against a newer row.
 */
export function hmacCode(
  secret: string,
  email: string,
  code: string,
  expiresAt: string,
): Promise<string> {
  return hmac(secret, `vichisa:login:${email}:${expiresAt}:${code}`);
}

/** Length-independent XOR comparison; both operands are hex digests. */
export function constantTimeEqual(a: string, b: string): boolean {
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  const length = Math.max(left.length, right.length);
  let diff = left.length === right.length ? 0 : 1;
  for (let i = 0; i < length; i++) {
    diff |= (left[i % left.length] ?? 0) ^ (right[i % right.length] ?? 0);
  }
  return diff === 0;
}

interface AuthCodeRow {
  code_hmac: string;
  expires_at: string;
  consumed_at: string | null;
}

/** Issues a fresh code, replacing any previous one for the same address. */
export async function issueCode(
  db: D1Database,
  secret: string,
  email: string,
): Promise<{ code: string; expiresAt: string }> {
  const code = generateCode();
  const expiresAt = toIso(Date.now() + CODE_TTL_MS);
  const digest = await hmacCode(secret, email, code, expiresAt);
  await db
    .prepare(
      `INSERT INTO auth_codes (email, code_hmac, expires_at, attempts, consumed_at)
       VALUES (?1, ?2, ?3, 0, NULL)
       ON CONFLICT(email) DO UPDATE SET
         code_hmac = excluded.code_hmac,
         expires_at = excluded.expires_at,
         attempts = 0,
         consumed_at = NULL`,
    )
    .bind(email, digest, expiresAt)
    .run();
  return { code, expiresAt };
}

/**
 * Verifies and consumes a code. Consumption is a single atomic UPDATE: a replay
 * or a lost race changes 0 rows and is reported as a failure. Wrong codes burn
 * one of the allowed attempts instead of revealing which part was wrong.
 */
export async function verifyCode(
  db: D1Database,
  secret: string,
  email: string,
  code: string,
): Promise<boolean> {
  const row = await db
    .prepare("SELECT code_hmac, expires_at, consumed_at FROM auth_codes WHERE email = ?1")
    .bind(email)
    .first<AuthCodeRow>();

  const expiresAt = row?.expires_at ?? toIso(0);
  const digest = await hmacCode(secret, email, code, expiresAt);
  const matches = constantTimeEqual(digest, row?.code_hmac ?? digest.replace(/./g, "0"));
  const usable = row !== null && row.consumed_at === null && row.expires_at > nowIso();

  if (!row || !matches || !usable) {
    if (row) await registerFailedAttempt(db, email);
    return false;
  }

  const consumed = await db
    .prepare(
      `UPDATE auth_codes
          SET consumed_at = ?2, attempts = attempts + 1
        WHERE email = ?1 AND code_hmac = ?3
          AND consumed_at IS NULL AND expires_at > ?2`,
    )
    .bind(email, nowIso(), digest)
    .run();
  return consumed.meta.changes === 1;
}

async function registerFailedAttempt(db: D1Database, email: string): Promise<void> {
  await db
    .prepare(
      `UPDATE auth_codes
          SET attempts = attempts + 1,
              consumed_at = CASE WHEN attempts + 1 >= ?2 THEN ?3 ELSE consumed_at END
        WHERE email = ?1`,
    )
    .bind(email, CODE_MAX_ATTEMPTS, nowIso())
    .run();
}

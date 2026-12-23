import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { cleanupExpired } from "../src/lib/retention";

const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

async function count(table: string, where = ""): Promise<number> {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} ${where}`)
    .bind()
    .first<{ n: number }>();
  return row?.n ?? 0;
}

describe("cleanupExpired", () => {
  it("deletes expired sessions and codes but keeps live ones", async () => {
    await env.DB.prepare(
      "INSERT INTO sessions (token_hash, email, expires_at) VALUES ('h-old','a@x.com',?1),('h-live','b@x.com',?2)",
    )
      .bind(iso(NOW - 1000), iso(NOW + 30 * DAY))
      .run();
    await env.DB.prepare(
      "INSERT INTO auth_codes (email, code_hmac, expires_at, attempts) VALUES ('a@x.com','h1',?1,0),('b@x.com','h2',?2,0)",
    )
      .bind(iso(NOW - 1000), iso(NOW + 10 * 60 * 1000))
      .run();

    const result = await cleanupExpired(env.DB, NOW);
    expect(result.sessions).toBe(1);
    expect(result.authCodes).toBe(1);

    expect(await count("sessions", "WHERE token_hash='h-live'")).toBe(1);
    expect(await count("sessions", "WHERE token_hash='h-old'")).toBe(0);
    expect(await count("auth_codes", "WHERE email='b@x.com'")).toBe(1);
    expect(await count("auth_codes", "WHERE email='a@x.com'")).toBe(0);
  });

  it("deletes throttle windows older than two hours, keeps current ones", async () => {
    await env.DB.prepare(
      "INSERT INTO login_throttle (key, window_start, count) VALUES ('old',?1,5),('new',?2,1)",
    )
      .bind(iso(NOW - 3 * HOUR), iso(NOW))
      .run();

    const result = await cleanupExpired(env.DB, NOW);
    expect(result.throttle).toBe(1);
    expect(await count("login_throttle", "WHERE key='new'")).toBe(1);
    expect(await count("login_throttle", "WHERE key='old'")).toBe(0);
  });

  it("caps sync_log to the most recent 200 rows", async () => {
    const statements = Array.from({ length: 250 }, () =>
      env.DB.prepare("INSERT INTO sync_log (run_at, rows, invitations) VALUES (?1, 1, 1)").bind(
        iso(NOW),
      ),
    );
    await env.DB.batch(statements);
    expect(await count("sync_log")).toBe(250);

    const result = await cleanupExpired(env.DB, NOW);
    expect(result.syncLog).toBe(50);
    expect(await count("sync_log")).toBe(200);
    // The survivors are the most recent rows.
    expect(
      (await env.DB.prepare("SELECT MIN(id) AS minId FROM sync_log").first<{ minId: number }>())
        ?.minId,
    ).toBe(51);
  });

  it("is a no-op on an empty database", async () => {
    const result = await cleanupExpired(env.DB, NOW);
    expect(result).toEqual({ sessions: 0, authCodes: 0, throttle: 0, syncLog: 0 });
  });
});

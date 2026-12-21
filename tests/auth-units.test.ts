import { describe, expect, it } from "vitest";
import { env } from "cloudflare:test";

import { isAdminEmail, parseAdminEmails } from "../src/lib/auth/admin";
import {
  CODE_MAX_ATTEMPTS,
  constantTimeEqual,
  generateCode,
  isCodeFormat,
  issueCode,
  verifyCode,
} from "../src/lib/auth/codes";
import { isValidEmail, normalizeEmail } from "../src/lib/auth/email";
import { safeNext } from "../src/lib/auth/next";
import { generateSessionToken, sha256Hex } from "../src/lib/auth/session";
import { isThrottled } from "../src/lib/auth/throttle";

describe("safeNext", () => {
  it("accepts same-site paths and keeps query and hash", () => {
    expect(safeNext("/boda")).toBe("/boda");
    expect(safeNext("/admin/import?paso=2#vista")).toBe("/admin/import?paso=2#vista");
    expect(safeNext(null)).toBe("/");
    expect(safeNext(undefined, "/rsvp")).toBe("/rsvp");
  });

  it("rejects external, protocol-relative and backslash targets", () => {
    for (const value of [
      "https://evil.com",
      "https://vichisa.com@evil.com",
      "//evil.com",
      "/\\evil.com",
      "\\\\evil.com",
      "javascript:alert(1)",
      "boda",
      "/login",
      "/boda\nSet-Cookie: x=1",
      "https://evil.com/boda",
      `/${"a".repeat(3000)}`,
    ]) {
      expect(safeNext(value), value).toBe("/");
    }
  });
});

describe("email normalization", () => {
  it("trims, lowercases and validates", () => {
    expect(normalizeEmail("  ANA@Example.COM ")).toBe("ana@example.com");
    expect(normalizeEmail(undefined)).toBe("");
    expect(isValidEmail("ana@example.com")).toBe(true);
    expect(isValidEmail("ana@localhost")).toBe(false);
    expect(isValidEmail("ana example.com")).toBe(false);
    expect(isValidEmail("")).toBe(false);
  });
});

describe("admin allowlist", () => {
  it("parses the comma-separated list and compares case-insensitively", () => {
    const admins = parseAdminEmails(" Admin1@Example.com ,,admin2@example.com,admin1@example.com");
    expect(admins).toEqual(["admin1@example.com", "admin2@example.com"]);
    expect(isAdminEmail("ADMIN1@example.com", admins)).toBe(true);
    expect(isAdminEmail("ana@example.com", admins)).toBe(false);
    expect(parseAdminEmails(undefined)).toEqual([]);
    expect(isAdminEmail("", admins)).toBe(false);
  });
});

describe("login codes", () => {
  it("generates six-digit codes", () => {
    for (let i = 0; i < 200; i++) {
      expect(isCodeFormat(generateCode())).toBe(true);
    }
    expect(isCodeFormat("12345")).toBe(false);
    expect(isCodeFormat("12345a")).toBe(false);
  });

  it("compares digests in constant time", () => {
    expect(constantTimeEqual("abcd", "abcd")).toBe(true);
    expect(constantTimeEqual("abcd", "abce")).toBe(false);
    expect(constantTimeEqual("abcd", "abcde")).toBe(false);
    expect(constantTimeEqual("", "")).toBe(true);
  });

  it("issues, consumes and refuses a replay", async () => {
    const { code } = await issueCode(env.DB, env.SESSION_SECRET, "ana@example.com");
    expect(await verifyCode(env.DB, env.SESSION_SECRET, "ana@example.com", code)).toBe(true);
    expect(await verifyCode(env.DB, env.SESSION_SECRET, "ana@example.com", code)).toBe(false);
  });

  it("rejects wrong codes and burns attempts until the code dies", async () => {
    const { code } = await issueCode(env.DB, env.SESSION_SECRET, "ana@example.com");
    const wrong = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < CODE_MAX_ATTEMPTS; i++) {
      expect(await verifyCode(env.DB, env.SESSION_SECRET, "ana@example.com", wrong)).toBe(false);
    }
    expect(await verifyCode(env.DB, env.SESSION_SECRET, "ana@example.com", code)).toBe(false);
  });

  it("rejects expired codes", async () => {
    const { code } = await issueCode(env.DB, env.SESSION_SECRET, "ana@example.com");
    await env.DB.prepare("UPDATE auth_codes SET expires_at = ?1 WHERE email = ?2")
      .bind(new Date(Date.now() - 1000).toISOString(), "ana@example.com")
      .run();
    expect(await verifyCode(env.DB, env.SESSION_SECRET, "ana@example.com", code)).toBe(false);
  });
});

describe("sessions", () => {
  it("stores only the token hash", async () => {
    const token = generateSessionToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await sha256Hex(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(generateSessionToken()).not.toBe(token);
  });
});

describe("throttling", () => {
  it("allows requests up to the limit and then blocks", async () => {
    const rule = { key: "email:ana@example.com", limit: 3 };
    expect(await isThrottled(env.DB, [rule])).toBe(false);
    expect(await isThrottled(env.DB, [rule])).toBe(false);
    expect(await isThrottled(env.DB, [rule])).toBe(false);
    expect(await isThrottled(env.DB, [rule])).toBe(true);
  });

  it("starts a fresh window after an hour", async () => {
    await env.DB.prepare(
      "INSERT INTO login_throttle (key, window_start, count) VALUES (?1, ?2, 50)",
    )
      .bind("ip:203.0.113.7", new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString())
      .run();
    expect(await isThrottled(env.DB, [{ key: "ip:203.0.113.7", limit: 20 }])).toBe(false);
  });

  it("blocks when any rule is over its limit", async () => {
    const rules = [
      { key: "email:otra@example.com", limit: 5 },
      { key: "ip:203.0.113.9", limit: 1 },
    ];
    expect(await isThrottled(env.DB, rules)).toBe(false);
    expect(await isThrottled(env.DB, rules)).toBe(true);
  });
});

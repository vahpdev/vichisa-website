import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env, SELF } from "cloudflare:test";

import {
  CODE,
  GUEST,
  getPage,
  loginAs,
  mockOutbound,
  postForm,
  requestCode,
  restoreFetch,
  seedCode,
  seedGuest,
  sessionCookie,
  type SentEmail,
} from "./helpers";

const sentEmails: SentEmail[] = [];

beforeEach(() => {
  sentEmails.length = 0;
  mockOutbound(sentEmails);
});

afterEach(() => restoreFetch());

describe("session gate", () => {
  it("redirects anonymous visitors to /login without leaking page content", async () => {
    for (const path of ["/", "/boda", "/rsvp", "/viaje", "/belleza", "/vigo", "/regalo", "/faq"]) {
      const response = await getPage(path);
      expect(response.status, path).toBe(303);
      expect(response.headers.get("Location"), path).toBe(
        path === "/" ? "/login" : `/login?next=${encodeURIComponent(path)}`,
      );
      expect(await response.text(), path).toBe("");
    }
  });

  it("serves /login publicly with Turnstile CSP and no-store", async () => {
    const response = await getPage("/login");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Security-Policy")).toContain(
      "https://challenges.cloudflare.com",
    );
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(await response.text()).toContain("Esta web es privada");
  });

  it("returns 401 JSON for API and non-GET requests without a session", async () => {
    const api = await postForm("/api/rsvp", {});
    expect(api.status).toBe(401);
    expect(await api.json()).toEqual({ error: "unauthorized" });

    const fetchRequest = await SELF.fetch("http://localhost/rsvp", {
      headers: { Accept: "application/json" },
      redirect: "manual",
    });
    expect(fetchRequest.status).toBe(401);
  });

  it("keeps the six security headers on a 404 behind the gate", async () => {
    await seedGuest();
    const guestCookie = await loginAs(GUEST);
    const response = await getPage("/no-existe", guestCookie);
    expect(response.status).toBe(404);
    for (const header of [
      "Strict-Transport-Security",
      "X-Content-Type-Options",
      "X-Frame-Options",
      "Referrer-Policy",
      "Permissions-Policy",
      "Content-Security-Policy",
    ]) {
      expect(response.headers.get(header), header).toBeTruthy();
    }
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("code request", () => {
  it("answers identically before and after the address joins the guest list", async () => {
    const email = "nuevo@example.com";
    const anonymous = await requestCode(email);
    const anonymousBody = await anonymous.text();

    await seedGuest(email);
    const known = await requestCode(email);
    const knownBody = await known.text();

    expect(known.status).toBe(anonymous.status);
    expect(known.headers.get("Location")).toBe(anonymous.headers.get("Location"));
    expect(knownBody).toBe(anonymousBody);
    expect(known.status).toBe(303);
    expect(known.headers.get("Location")).toBe("/login?enviado=1&email=nuevo%40example.com");

    await vi.waitFor(() => expect(sentEmails).toHaveLength(1));
    expect(sentEmails[0]?.to).toEqual([email]);
  });

  it("emails a six-digit code that logs the guest in", async () => {
    await seedGuest();
    await requestCode(GUEST);
    await vi.waitFor(() => expect(sentEmails).toHaveLength(1));

    const code = /\b(\d{6})\b/.exec(sentEmails[0]?.text ?? "")?.[1];
    expect(code).toBeTruthy();
    expect(sentEmails[0]?.html).toContain(code);

    const verify = await postForm("/api/auth/verify", {
      email: GUEST,
      code: code ?? "",
      next: "/",
    });
    expect(verify.status).toBe(303);
    expect(verify.headers.get("Location")).toBe("/");
    const setCookie = verify.headers.get("Set-Cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain("Max-Age=2592000");
    expect(setCookie).not.toContain("Secure");

    const cookie = sessionCookie(verify);
    const home = await getPage("/", cookie);
    expect(home.status).toBe(200);
    expect(await home.text()).toContain("Isabel");
  });

  it("throttles repeated requests without changing the response", async () => {
    await seedGuest();
    for (let i = 0; i < 6; i++) {
      const response = await requestCode(GUEST);
      expect(response.status).toBe(303);
      expect(response.headers.get("Location")).toContain("enviado=1");
    }
    await vi.waitFor(() => expect(sentEmails).toHaveLength(5));
  });

  it("does not email guests whose invitation is deactivated", async () => {
    await seedGuest(GUEST, 1, 0);
    const response = await requestCode(GUEST);
    expect(response.status).toBe(303);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sentEmails).toHaveLength(0);
  });

  it("rejects cross-origin posts", async () => {
    await seedGuest();
    const response = await SELF.fetch("http://localhost/api/auth/request", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://evil.com",
        "Sec-Fetch-Site": "cross-site",
      },
      body: new URLSearchParams({ email: GUEST, "cf-turnstile-response": "test-token" }).toString(),
      redirect: "manual",
    });
    // Astro's own checkOrigin rejects the form POST before our handler runs;
    // the endpoint's Sec-Fetch-Site/Origin guard is the second layer.
    expect(response.status).toBe(403);
    expect(sentEmails).toHaveLength(0);
  });
});

describe("code verification", () => {
  it("rejects a wrong code and sets no cookie", async () => {
    await seedGuest();
    await seedCode(GUEST, "654321");
    const response = await postForm("/api/auth/verify", { email: GUEST, code: CODE, next: "/" });
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toContain("error=codigo");
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });

  it("rejects expired, consumed and tampered codes", async () => {
    await seedGuest();

    await seedCode(GUEST, CODE, { expired: true });
    expect(
      (await postForm("/api/auth/verify", { email: GUEST, code: CODE })).headers.get("Location"),
    ).toContain("error=codigo");

    await seedCode(GUEST, CODE, { consumed: true });
    expect(
      (await postForm("/api/auth/verify", { email: GUEST, code: CODE })).headers.get("Location"),
    ).toContain("error=codigo");

    await seedCode(GUEST);
    await env.DB.prepare("UPDATE auth_codes SET code_hmac = ?1 WHERE email = ?2")
      .bind("0".repeat(64), GUEST)
      .run();
    expect(
      (await postForm("/api/auth/verify", { email: GUEST, code: CODE })).headers.get("Location"),
    ).toContain("error=codigo");
  });

  it("rejects a replayed code", async () => {
    await seedGuest();
    const cookie = await loginAs(GUEST);
    expect(cookie).toContain("vichisa_session=");
    const replay = await postForm("/api/auth/verify", { email: GUEST, code: CODE });
    expect(replay.headers.get("Location")).toContain("error=codigo");
    expect(replay.headers.get("Set-Cookie")).toBeNull();
  });

  it("refuses an external next target after a successful login", async () => {
    await seedGuest();
    await seedCode(GUEST);
    const response = await postForm("/api/auth/verify", {
      email: GUEST,
      code: CODE,
      next: "https://evil.com",
    });
    expect(response.headers.get("Location")).toBe("/");

    await seedCode(GUEST);
    const protocolRelative = await postForm("/api/auth/verify", {
      email: GUEST,
      code: CODE,
      next: "//evil.com",
    });
    expect(protocolRelative.headers.get("Location")).toBe("/");
  });

  it("redirects to a safe next target", async () => {
    await seedGuest();
    const cookie = await loginAs(GUEST, "/rsvp?editar=1");
    expect(cookie).toBeTruthy();
    await seedCode(GUEST);
    const response = await postForm("/api/auth/verify", {
      email: GUEST,
      code: CODE,
      next: "/rsvp?editar=1",
    });
    expect(response.headers.get("Location")).toBe("/rsvp?editar=1");
  });

  it("rejects malformed input without touching the database", async () => {
    const response = await postForm("/api/auth/verify", { email: "no-es-email", code: "12" });
    expect(response.headers.get("Location")).toContain("error=codigo");
    expect(response.headers.get("Set-Cookie")).toBeNull();
  });
});

describe("session lifecycle", () => {
  it("logs out and revokes the old cookie", async () => {
    await seedGuest();
    const cookie = await loginAs(GUEST);
    expect((await getPage("/", cookie)).status).toBe(200);

    const logout = await postForm("/api/auth/logout", {}, cookie);
    expect(logout.status).toBe(303);
    expect(logout.headers.get("Location")).toBe("/login?salida=1");
    expect(logout.headers.get("Set-Cookie")).toContain("Expires=Thu, 01 Jan 1970");

    const after = await getPage("/", cookie);
    expect(after.status).toBe(303);
    expect(after.headers.get("Location")).toBe("/login?expirada=1");
  });

  it("cuts access when the invitation is deactivated", async () => {
    await seedGuest();
    const cookie = await loginAs(GUEST);
    expect((await getPage("/boda", cookie)).status).toBe(200);

    await env.DB.prepare("UPDATE invitations SET active = 0 WHERE id = 1").run();
    const response = await getPage("/boda", cookie);
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toContain("/login");
  });

  it("sends a logged-in visitor away from /login", async () => {
    await seedGuest();
    const cookie = await loginAs(GUEST);
    const response = await getPage("/login?next=%2Fboda", cookie);
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/boda");
  });
});

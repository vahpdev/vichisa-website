import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ADMIN,
  GUEST,
  getPage,
  loginAs,
  mockOutbound,
  postForm,
  requestCode,
  restoreFetch,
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

describe("/admin gate", () => {
  it("redirects anonymous visitors to /login", async () => {
    const response = await getPage("/admin");
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toBe("/login?next=%2Fadmin");
  });

  it("returns 403 for a guest session, without admin content", async () => {
    await seedGuest();
    const cookie = await loginAs(GUEST);
    for (const path of ["/admin", "/admin/import"]) {
      const response = await getPage(path, cookie);
      expect(response.status, path).toBe(403);
      expect(await response.text(), path).toContain("Acceso restringido");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
    }
  });

  it("lets an admin in even without an invitation", async () => {
    const cookie = await loginAs(ADMIN);
    const response = await getPage("/admin", cookie);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain(ADMIN);
  });

  it("emails a code to an admin who is not a guest, end to end", async () => {
    const request = await requestCode(ADMIN, "/admin");
    expect(request.status).toBe(303);
    await vi.waitFor(() => expect(sentEmails).toHaveLength(1));
    expect(sentEmails[0]?.to).toEqual([ADMIN]);

    const code = /\b(\d{6})\b/.exec(sentEmails[0]?.text ?? "")?.[1] ?? "";
    const verify = await postForm("/api/auth/verify", { email: ADMIN, code, next: "/admin" });
    expect(verify.headers.get("Location")).toBe("/admin");
    expect((await getPage("/admin", sessionCookie(verify))).status).toBe(200);
  });

  it("lets an admin browse the guest pages too", async () => {
    const cookie = await loginAs(ADMIN);
    expect((await getPage("/", cookie)).status).toBe(200);
    expect((await getPage("/rsvp", cookie)).status).toBe(200);
  });
});

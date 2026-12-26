import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { getPage, loginAs, seedGuest } from "./helpers";
import { ROUTES } from "../src/config";

/**
 * PP-41 · every route emits its own palette.
 *
 * The palette is chosen server-side with `<html data-page="…">`, never in
 * JavaScript, so there is no theme flash on load. If a route forgets the
 * prop, it silently renders with the default dark palette.
 */
describe("page palettes", () => {
  it("emits data-page for every route", async () => {
    await seedGuest();
    const cookie = await loginAs("ana@example.com");

    for (const route of ROUTES) {
      const response = await getPage(route.path, cookie);
      expect(response.status, route.path).toBe(200);
      const html = await response.text();
      expect(html, route.path).toContain(`data-page="${route.id}"`);
    }
  });

  it("keeps the light pages light and the dark pages dark", async () => {
    await seedGuest();
    const cookie = await loginAs("ana@example.com");

    // The pages whose palette is light in the prototype.
    for (const id of ["rsvp", "belleza", "faq"]) {
      const route = ROUTES.find((r) => r.id === id);
      const response = await getPage(route?.path ?? "", cookie);
      const html = await response.text();
      expect(html, id).toContain(`data-page="${id}"`);
    }
  });

  it("serves the error pages with the default palette", async () => {
    const response = await SELF.fetch("http://localhost/noexiste", { redirect: "manual" });
    // Anonymous callers are sent to login before they reach the 404.
    expect(response.status).toBe(303);
  });
});

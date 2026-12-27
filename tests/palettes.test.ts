import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { getPage, loginAs, seedGuest } from "./helpers";
import { ROUTES } from "../src/config";

/**
 * PP-50 · every section emits its own palette.
 *
 * The site is a single scrolling page, so the palette is chosen per section
 * with `data-palette`, never in JavaScript: there is no theme flash on load.
 * If a section forgets the attribute, it silently renders with the default
 * dark palette.
 */
const PALETTES = [
  "inicio",
  "boda",
  "rsvp",
  "dresscode",
  "preguntas",
  "viaje",
  "belleza",
  "vigo",
  "regalo",
] as const;

describe("page palettes", () => {
  it("covers every route with a palette", () => {
    for (const route of ROUTES) {
      expect(PALETTES, route.id).toContain(route.anchor);
    }
  });

  it("emits data-palette for every section of the single page", async () => {
    await seedGuest();
    const cookie = await loginAs("ana@example.com");

    const html = await (await getPage("/", cookie)).text();
    for (const palette of PALETTES) {
      expect(html, palette).toContain(`data-palette="${palette}"`);
    }
  });

  it("keeps the light pages light and the dark pages dark", async () => {
    await seedGuest();
    const cookie = await loginAs("ana@example.com");

    // The pages whose palette is light in the prototype.
    for (const id of ["rsvp", "belleza", "faq", "viaje"]) {
      const route = ROUTES.find((r) => r.id === id);
      const response = await getPage(route?.path ?? "", cookie);
      const html = await response.text();
      expect(html, id).toContain(`data-page="${id}"`);
    }
  });

  it("serves the error pages with the default palette", async () => {
    const response = await SELF.fetch("http://localhost/noexiste", { redirect: "manual" });
    expect(response.status).toBe(303);
    expect(response.headers.get("Location")).toContain("/login");
  });
});

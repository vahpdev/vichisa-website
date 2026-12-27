import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { ADMIN, getPage, loginAs } from "./helpers";

/**
 * PP-37 · the gift page and the new dress-code block. The couple's approved
 * wording is locked here, and the account number is still pending, so the
 * placeholder must never be presented as a real IBAN.
 */
describe("GET /regalo", () => {
  it("states that their presence is what matters and marks the account as pending", async () => {
    await env.DB.prepare(
      "INSERT INTO invitations (id, label, max_seats, active) VALUES (1, 'Familia Prueba', 2, 1)",
    ).run();
    await env.DB.prepare(
      "INSERT INTO invitation_emails (email, invitation_id) VALUES ('ana@example.com', 1)",
    ).run();

    const cookie = await loginAs("ana@example.com");
    const response = await getPage("/regalo", cookie);
    expect(response.status).toBe(200);
    const html = await response.text();

    expect(html).toContain("Su presencia es lo más importante");
    expect(html).toContain("número de cuenta BBVA");
    // The placeholder must be explained, not shown as a usable account.
    expect(html).toContain("El número de cuenta está pendiente");
    expect(html).toContain("mailto:boda@vichisa.com");
    expect(html).not.toContain("ES00 0000 0000 0000 0000 0000");
    expect(html).not.toContain("Copiar número de cuenta");
    expect(html).not.toContain("Titulares: Isabel y Vicente");
  });

  it("publishes the Formal dress code with both inspiration links", async () => {
    await env.DB.prepare(
      "INSERT INTO invitations (id, label, max_seats, active) VALUES (1, 'Familia Prueba', 2, 1)",
    ).run();
    await env.DB.prepare(
      "INSERT INTO invitation_emails (email, invitation_id) VALUES ('ana@example.com', 1)",
    ).run();

    const cookie = await loginAs("ana@example.com");
    // The dress code moved to its own page (PP-53); /regalo only links to it.
    const gift = await (await getPage("/regalo", cookie)).text();
    expect(gift).toContain("Dress code");
    expect(gift).toContain("Formal");
    expect(gift).toContain('href="/dresscode"');
    expect(gift).not.toContain("Vestido largo");

    const html = await (await getPage("/dresscode", cookie)).text();

    expect(html).toContain("Dress code");
    expect(html).toContain("Formal");
    expect(html).toContain("Mujeres");
    expect(html).toContain("Vestido largo");
    expect(html).toContain("Hombres");
    expect(html).toContain("Traje");
    // The prototype's wording, adopted on 2026-12-26 (PP-53): it is clearer
    // for the guest than the old "Paleta de colores reservada".
    expect(html).toContain("Colores a evitar");
    expect(html).toContain(
      "Por favor, evita el blanco y los tonos parecidos (marfil, crudo, beige claro, champán): esos colores están reservados para la novia.",
    );
    expect(html).toContain("tacón corrido o plataformas");
    expect(html).toContain("nada de tacón de aguja");
    expect(html).toContain("Zapatos de cambio bienvenidos");
    expect(html).toContain("https://pin.it/6YKAJVSTz");
    expect(html).toContain("Ideas para ellas");
    expect(html).toContain("https://pin.it/uVmzZlOc7");
    expect(html).toContain("Ideas para ellos");
  });

  it("keeps the dress code page behind the session gate", async () => {
    const anonymous = await SELF.fetch("http://localhost/dresscode", { redirect: "manual" });
    expect(anonymous.status).toBe(303);
    expect(anonymous.headers.get("Location")).toBe("/login?next=%2Fdresscode");
  });

  it("is reachable by an admin without an invitation", async () => {
    const cookie = await loginAs(ADMIN);
    expect((await getPage("/dresscode", cookie)).status).toBe(200);
  });

  it("keeps the page behind the session gate", async () => {
    const anonymous = await SELF.fetch("http://localhost/regalo", { redirect: "manual" });
    expect(anonymous.status).toBe(303);
    expect(anonymous.headers.get("Location")).toBe("/login?next=%2Fregalo");
  });

  it("is reachable by an admin without an invitation", async () => {
    const cookie = await loginAs(ADMIN);
    expect((await getPage("/regalo", cookie)).status).toBe(200);
  });
});

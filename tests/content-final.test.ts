import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { ADMIN, getPage, loginAs } from "./helpers";

/**
 * PP-35, PP-32, PP-33, PP-34 and PP-36 · the final content batch. The couple's
 * approved wording is locked here so it cannot drift on the next edit.
 */
async function seedGuest(): Promise<string> {
  await env.DB.prepare(
    "INSERT INTO invitations (id, label, max_seats, active) VALUES (1, 'Familia Prueba', 2, 1)",
  ).run();
  await env.DB.prepare(
    "INSERT INTO invitation_emails (email, invitation_id) VALUES ('ana@example.com', 1)",
  ).run();
  return loginAs("ana@example.com");
}

describe("final content batch", () => {
  it("PP-35 · the home page drops the slogan and the hashtag and calls the RSVP", async () => {
    const cookie = await seedGuest();
    const html = await (await getPage("/", cookie)).text();

    expect(html).not.toContain("Del Caribe al Atlántico");
    expect(html).not.toContain("Compartir fotos");
    expect(html).not.toContain("Compartir sus fotos");
    expect(html).not.toContain("Confirmar asistencia");
    expect(html).toContain("RSVP");
    expect(html).toContain("Isabel");
    expect(html).toContain("Vicente");
    // The prototype's date line: "Viernes, 9 de julio de 2027 · Vigo".
    expect(html).toContain("Viernes, 9 de julio de 2027");
    expect(html).toContain("Vigo");
  });

  it("PP-35 · the countdown is the four-box clock of the prototype", async () => {
    const cookie = await seedGuest();
    const html = await (await getPage("/", cookie)).text();

    // Four boxes: days, hours, minutes and seconds.
    expect(html).toMatch(/<b data-d>\d+<\/b>/);
    expect(html).toMatch(/<b data-h>\d{2}<\/b>/);
    expect(html).toMatch(/<b data-m>\d{2}<\/b>/);
    expect(html).toMatch(/<b data-s>\d{2}<\/b>/);
    // Each box carries its own label.
    expect(html).toContain("<small>días</small>");
    expect(html).toContain("<small>horas</small>");
    expect(html).toContain("<small>min</small>");
    expect(html).toContain("<small>seg</small>");
    // And the clock is described for anyone who cannot see it.
    expect(html).toContain('aria-label="Cuenta atrás');
  });

  it("PP-32 · the hotel discounts are published with their codes and contacts", async () => {
    const cookie = await seedGuest();
    const html = await (await getPage("/viaje", cookie)).text();

    expect(html).toContain("Conseguimos descuentos en dos hoteles cerca de la boda");
    expect(html).toContain("Attica21 Vigo");
    expect(html).toContain("info.vigo@attica21hotels.com");
    expect(html).toContain("986 46 21 21");
    expect(html).toContain("BODA ISABEL Y VICENTE nº 7547");
    expect(html).toContain("Eurostars Mar de Vigo");
    expect(html).toContain("15 % de descuento");
    expect(html).toContain("ISAYVICE");
    expect(html).toContain("08/06/2027");
  });

  it("PP-33 · the beauty contacts are published with working links", async () => {
    const cookie = await seedGuest();
    const html = await (await getPage("/belleza", cookie)).text();

    expect(html).toContain("Salón Yoy");
    expect(html).toContain("+34 986 09 16 42");
    expect(html).toContain("+34 674 88 65 84");
    expect(html).toContain("mailto:progreso@salonyoy.com");
    expect(html).toContain("Señorita B");
    expect(html).toContain("+34 886 092 782");
    expect(html).toContain("mailto:info@senoritab.com");
    expect(html).toContain("https://instagram.com/srta.b_hairsalon");
    expect(html).toContain("Sabela San Martín");
    expect(html).toContain("mailto:maquillajesabela@hotmail.com");
    expect(html).toContain("https://instagram.com/sabelamakeup");
  });

  it("PP-34 · Descubre Vigo keeps both map links", async () => {
    const cookie = await seedGuest();
    const html = await (await getPage("/vigo", cookie)).text();

    expect(html).toContain("Nuestros sitios favoritos para comer");
    expect(html).toContain("https://maps.app.goo.gl/6LoyccdAz6gKxemV9");
    expect(html).toContain("Lista de Vigo");
    expect(html).toContain("https://maps.app.goo.gl/DUF6adhokv2p71MUA");
    expect(html).toContain("Si quieren recorrer Galicia");
  });

  it("PP-36 · La boda states the walk, the end time and the parking guidance", async () => {
    const cookie = await seedGuest();
    const html = await (await getPage("/boda", cookie)).text();

    expect(html).toContain("va andando en 3 minutos");
    expect(html).toContain("3:30");
    expect(html).toContain("La fiesta termina a las 3:30 am");
    expect(html).toContain("¿Vienes en carro?");
    expect(html).toContain("Puedes estacionar en el Pazo e ir caminando a la iglesia");
    expect(html).toContain("parking que está justo frente a la iglesia");
    expect(html).toContain("si te pasas, no manejes");
    expect(html).toContain("en recepción te ayudan a pedir un taxi");
    expect(html).not.toContain("¿Vienes en coche?");
  });

  it("PP-36 · Viaje says 'en carro'", async () => {
    const cookie = await seedGuest();
    const html = await (await getPage("/viaje", cookie)).text();

    expect(html).toContain("En carro");
    expect(html).toContain("dejar el carro en el propio pazo");
    expect(html).not.toContain("<h3>En coche</h3>");
  });

  it("keeps every guest page behind the session gate", async () => {
    for (const path of ["/", "/boda", "/viaje", "/belleza", "/vigo"]) {
      const response = await SELF.fetch(`http://localhost${path}`, { redirect: "manual" });
      expect(response.status, path).toBe(303);
    }
  });

  it("lets an admin browse the changed pages", async () => {
    const cookie = await loginAs(ADMIN);
    for (const path of ["/", "/boda", "/viaje", "/belleza", "/vigo"]) {
      expect((await getPage(path, cookie)).status, path).toBe(200);
    }
  });
});

import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import { ADMIN, getPage, loginAs } from "./helpers";

/**
 * PP-39 · the FAQ page. The content is the couple's approved copy, so the
 * test locks the questions and answers that must reach the guests verbatim.
 */
const QUESTIONS: [string, string][] = [
  ["¿Cómo confirmo mi asistencia?", "En la sección RSVP de esta web."],
  [
    "¿Dónde nos recomiendan hospedarnos?",
    "En la sección Dónde quedarse tienes los hoteles con descuento para nuestros invitados.",
  ],
  [
    "¿Cuál es el aeropuerto recomendado?",
    "El de Vigo es el más cercano. También están los de Santiago de Compostela (a 1 hora y media) y Oporto (a 1 hora y media o 2 horas), que suelen tener más vuelos.",
  ],
  [
    "¿Qué clima podemos esperar?",
    "Julio en Vigo suele ser agradable, aunque a veces puede hacer un poco de calor. Más cerca de la fecha les contamos. En la noche suele refrescar, así que una chaqueta ligera o un chal nunca sobran.",
  ],
  [
    "¿Qué tipo de zapatos recomiendan?",
    "Parte de la celebración es en grama y hay una pequeña caminata, así que mejor tacón corrido o plataformas, nada de tacón de aguja. ¡Zapatos de cambio bienvenidos!",
  ],
  [
    "¿Cómo informo alergias o restricciones alimentarias?",
    "En el formulario RSVP hay un espacio para eso.",
  ],
  [
    "¿Puedo llevar a un acompañante?",
    "A menos que tu invitación indique que tienes un +1, contamos solo contigo para esta ocasión tan especial.",
  ],
  ["¿Cómo vamos de la iglesia a la celebración?", "Caminando, está a 3 minutos."],
  [
    "¿Vienes en carro?",
    "Puedes estacionar en el Pazo e ir caminando a la iglesia, a unos 3 minutos, o en el parking justo frente a la iglesia. Si te pasas, no manejes: en recepción te ayudan a pedir un taxi.",
  ],
  ["¿Hasta qué hora es la fiesta?", "Hasta las 3:30 am."],
  ["¿Habrá preboda o postboda?", "La estamos preparando. Pronto les contamos."],
];

describe("GET /faq", () => {
  it("renders every question with its approved answer", async () => {
    await env.DB.prepare(
      "INSERT INTO invitations (id, label, max_seats, active) VALUES (1, 'Familia Prueba', 2, 1)",
    ).run();
    await env.DB.prepare(
      "INSERT INTO invitation_emails (email, invitation_id) VALUES ('ana@example.com', 1)",
    ).run();

    const cookie = await loginAs("ana@example.com");
    const response = await getPage("/faq", cookie);
    expect(response.status).toBe(200);
    const html = await response.text();

    expect(html).toContain("Preguntas");
    expect(html).toContain("frecuentes");
    expect(html).toMatch(
      /Aquí resolvemos las dudas que más nos han hecho\.\s+Si la tuya no está aquí,\s+escríbenos y te ayudamos\./,
    );
    expect(html).not.toContain("habéis");
    expect(html).not.toContain("vuestra");
    expect(html).not.toContain("escribidnos");
    for (const [question, answer] of QUESTIONS) {
      expect(html, question).toContain(question);
      expect(html, question).toContain(answer);
    }
    // The closing question and the contact route to the couple.
    expect(html).toContain("¿Otra duda?");
    expect(html).toContain("Escríbenos, con gusto te ayudamos.");
    expect(html).toContain("mailto:boda@vichisa.com");
  });

  it("answers the allergy question with the RSVP form field", async () => {
    await env.DB.prepare(
      "INSERT INTO invitations (id, label, max_seats, active) VALUES (1, 'Familia Prueba', 2, 1)",
    ).run();
    await env.DB.prepare(
      "INSERT INTO invitation_emails (email, invitation_id) VALUES ('ana@example.com', 1)",
    ).run();

    const cookie = await loginAs("ana@example.com");
    const html = await (await getPage("/faq", cookie)).text();

    expect(html).toContain("¿Cómo informo alergias o restricciones alimentarias?");
    expect(html).toContain("En el formulario RSVP hay un espacio para eso.");
    // The field the answer points at must exist on the RSVP form (PP-38).
    const rsvp = await (await getPage("/rsvp", cookie)).text();
    expect(rsvp).toContain("¿Tienes alguna alergia o intolerancia?");
  });

  it("is behind the session gate", async () => {
    const anonymous = await SELF.fetch("http://localhost/faq", { redirect: "manual" });
    expect(anonymous.status).toBe(303);
    expect(anonymous.headers.get("Location")).toBe("/login?next=%2Ffaq");
  });

  it("is reachable by an admin without an invitation", async () => {
    const cookie = await loginAs(ADMIN);
    expect((await getPage("/faq", cookie)).status).toBe(200);
  });
});

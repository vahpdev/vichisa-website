import { describe, expect, it } from "vitest";

import { mapsUrl } from "../src/config";
import { getPage, GUEST, loginAs, seedGuest } from "./helpers";

/**
 * PP-65 · clickable URLs on the guest recommendation listings (airports,
 * transport, hotels, beauty professionals, plans and restaurants).
 *
 * Official websites are verified addresses; places without a stable website
 * link to a Google Maps search. Approved contact links (Instagram, email,
 * Airbnb, Xunta permit) must keep working alongside the new URLs.
 */

/** Extracts all balanced <div class="item">…</div> blocks in a page. */
function allItems(html: string): string[] {
  const items: string[] = [];
  const marker = '<div class="item">';
  const tagRe = /<\/?div\b[^>]*>/g;
  let from = 0;
  let start = html.indexOf(marker, from);
  while (start !== -1) {
    tagRe.lastIndex = start;
    let depth = 0;
    let match: RegExpExecArray | null;
    while ((match = tagRe.exec(html)) !== null) {
      depth += match[0].startsWith("</") ? -1 : 1;
      if (depth === 0) {
        items.push(html.slice(start, tagRe.lastIndex));
        break;
      }
    }
    from = tagRe.lastIndex;
    start = html.indexOf(marker, from);
  }
  return items;
}

/** Returns the item block holding the given <h3> title. */
function itemHtml(html: string, title: string): string {
  const heading = `<h3>${title}</h3>`;
  const item = allItems(html).find((block) => block.includes(heading));
  expect(item, `item for ${title}`).toBeDefined();
  return item!;
}

/** Returns every <a …> tag inside a fragment, with entities decoded. */
function anchorTags(fragment: string): string[] {
  return (fragment.match(/<a\b[^>]*>/g) ?? []).map((tag) => tag.replaceAll("&amp;", "&"));
}

function expectExternalLink(item: string, href: string): void {
  const tag = anchorTags(item).find((candidate) => candidate.includes(`href="${href}"`));
  expect(tag, `anchor for ${href}`).toBeDefined();
  expect(tag).toContain('target="_blank"');
  expect(tag).toContain('rel="noopener"');
  expect(tag).toContain('aria-label="');
}

function expectMapsLink(item: string, query: string): void {
  expectExternalLink(item, mapsUrl(query));
}

async function renderPage(path = "/viaje"): Promise<string> {
  await seedGuest();
  const cookie = await loginAs(GUEST);
  const response = await getPage(path, cookie);
  expect(response.status).toBe(200);
  return response.text();
}

describe("PP-65 · mapsUrl helper", () => {
  it("builds Google Maps search URLs with encoded queries", () => {
    expect(mapsUrl("Pazo Los Escudos Vigo")).toBe(
      "https://www.google.com/maps/search/?api=1&query=Pazo+Los+Escudos+Vigo",
    );
    const url = new URL(mapsUrl("Rúa do Príncipe, 44 · Vigo"));
    expect(url.origin).toBe("https://www.google.com");
    expect(url.pathname).toBe("/maps/search/");
    expect(url.searchParams.get("query")).toBe("Rúa do Príncipe, 44 · Vigo");
  });
});

describe("PP-65 · URLs on the recommendation listings", () => {
  it("links all four airports, Renfe and the station and parking maps in Viaje", async () => {
    const html = await renderPage("/viaje");

    const airports: Array<[string, string, string]> = [
      ["Aeropuerto de Vigo (VGO)", "https://www.aena.es/es/vigo.html", "Aeropuerto de Vigo"],
      [
        "Aeropuerto de Santiago (SCQ)",
        "https://www.aena.es/es/santiago-rosalia-de-castro.html",
        "Aeropuerto de Santiago de Compostela",
      ],
      [
        "Aeropuerto de A Coruña (LCG)",
        "https://www.aena.es/es/a-coruna.html",
        "Aeropuerto de A Coruña",
      ],
      [
        "Aeropuerto de Oporto (OPO)",
        "https://www.portoairport.pt/es/opo/home",
        "Aeropuerto de Oporto",
      ],
    ];
    for (const [title, site, query] of airports) {
      const item = itemHtml(html, title);
      expectExternalLink(item, site);
      expectMapsLink(item, query);
      expect(item).toContain("Web del aeropuerto");
    }

    const train = itemHtml(html, "En tren");
    expectExternalLink(train, "https://www.renfe.com/es/es");
    expectMapsLink(train, "Estación de Vigo-Urzáiz");

    const car = itemHtml(html, "En carro");
    expectMapsLink(car, "Pazo Los Escudos, Avenida da Atlántida 106, Vigo");
  });

  it("links every hotel to its official website and Google Maps, keeping Airbnb and discounts", async () => {
    const html = await renderPage("/viaje");

    const hotels: Array<[string, string, string]> = [
      [
        "Pazo Los Escudos",
        "https://www.pazolosescudos.com/",
        "Pazo Los Escudos, Avenida da Atlántida 106, Vigo",
      ],
      [
        "Gran Hotel Nagari",
        "https://granhotelnagari.com/",
        "Gran Hotel Nagari, Praza de Compostela 21, Vigo",
      ],
      [
        "Attica21 Vigo",
        "https://www.attica21hotels.com/hotel-attica21-vigo-4s",
        "Attica21 Vigo, Avenida de Samil 15, Vigo",
      ],
      [
        "Eurostars Mar de Vigo",
        "https://www.eurostarshotels.com/eurostars-mar-de-vigo.html",
        "Eurostars Mar de Vigo, Avenida de Beiramar 57, Vigo",
      ],
      [
        "AC Hotel Vigo",
        "https://www.marriott.com/es/hotels/vgopa-ac-hotel-palacio-universal/overview/",
        "AC Hotel Palacio Universal, Cánovas del Castillo 28, Vigo",
      ],
      ["Maroa", "https://maroahotel.com/", "Hotel Maroa, Rúa Pablo Morillo 6, Vigo"],
      [
        "NH Collection Vigo",
        "https://www.nh-collection.com/es/hotel/nh-collection-vigo",
        "NH Collection Vigo, Avenida de García Barbón 17, Vigo",
      ],
    ];

    for (const [title, site, query] of hotels) {
      const item = itemHtml(html, title);
      expectExternalLink(item, site);
      expectMapsLink(item, query);
      expect(item).toContain("Web oficial");
      expect(item).toContain("Ver en el mapa");
    }

    // Approved discount details and contacts stay in the text, with clickable phones.
    const attica = itemHtml(html, "Attica21 Vigo");
    expect(attica).toContain('href="tel:34986462121"');
    expect(attica).toContain("BODA ISABEL Y VICENTE nº 7547");
    expect(attica).toContain("mailto:info.vigo@attica21hotels.com");

    const eurostars = itemHtml(html, "Eurostars Mar de Vigo");
    expect(eurostars).toContain("ISAYVICE");
    expect(eurostars).toContain("08/06/2027");

    const airbnb = itemHtml(html, "Airbnb");
    expectExternalLink(airbnb, "https://www.airbnb.com/l/LZewcKRu");
    expect(airbnb).toContain("Ver la lista");
  });

  it("gives every beauty listing with missing URLs a website or profile link and keeps contacts", async () => {
    const html = await renderPage("/belleza");

    const yoy = itemHtml(html, "Salón Yoy");
    expectExternalLink(yoy, "https://www.yoypeluqueria.com/salon-de-belleza-en-los-escudos-vigo/");
    expectExternalLink(yoy, "https://www.instagram.com/salonyoy/");
    expect(yoy).toContain("mailto:progreso@salonyoy.com");
    expect(yoy).toContain('href="tel:34986091642"');

    const senorita = itemHtml(html, "Señorita B");
    expectExternalLink(senorita, "https://www.senoritab.com/");
    expect(senorita).toContain("https://instagram.com/srta.b_hairsalon");
    expect(senorita).toContain("mailto:info@senoritab.com");

    const ariadna = itemHtml(html, "Ariadna Pazos");
    expectExternalLink(ariadna, "https://ariadnapazos.com/");
    expectExternalLink(ariadna, "https://www.instagram.com/ariadna.pazos/");

    // Professionals that already had an Instagram URL keep it.
    for (const [title, profile] of [
      ["Sabela San Martín", "https://instagram.com/sabelamakeup"],
      ["Sabela Fernández", "https://www.instagram.com/sabela_moreda/"],
      ["Moisés Freire", "https://www.instagram.com/moi_freire_/"],
      ["Noüs Head Spa", "https://www.instagram.com/nousheadspa/"],
    ] as const) {
      expect(itemHtml(html, title)).toContain(`href="${profile}"`);
    }
  });

  it("links every 'Qué hacer en Vigo' listing without losing the Xunta permit link", async () => {
    const html = await renderPage("/vigo");

    const cies = itemHtml(html, "Islas Cíes");
    expect(cies).toContain("https://autorizacionillasatlanticas.xunta.gal");
    expectMapsLink(cies, "Islas Cíes, Vigo");

    const museum = itemHtml(html, "Museo do Mar y playas de Alcabre");
    expectExternalLink(museum, "https://museodomar.xunta.gal/es");
    expectMapsLink(museum, "Museo do Mar de Galicia, Avenida da Atlántida 160, Vigo");

    const casco = itemHtml(html, "Casco Vello y O Castro");
    expectMapsLink(casco, "Casco Vello, Vigo");
    expectMapsLink(casco, "Monte de O Castro, Vigo");

    expectMapsLink(itemHtml(html, "Baiona"), "Baiona, Pontevedra");

    const rias = itemHtml(html, "Rías Baixas y albariño");
    expectExternalLink(rias, "https://www.rutadelvinoriasbaixas.com/");
    expectMapsLink(rias, "Cambados, Pontevedra");

    expectMapsLink(itemHtml(html, "A Coruña"), "A Coruña");

    const oporto = itemHtml(html, "Oporto");
    expectExternalLink(oporto, "https://www.visitporto.travel/");
    expectMapsLink(oporto, "Oporto, Portugal");
  });

  it("links every restaurant listing with its website, maps and clickable phone", async () => {
    const html = await renderPage("/vigo");

    const patacas = itemHtml(html, "Bar Patacas");
    expectMapsLink(patacas, "Bar Patacas, Rúa do Xuncal 19, Vigo");
    expectExternalLink(patacas, "https://www.instagram.com/bar.patacas/");

    const castro = itemHtml(html, "Bar El Castro");
    expectMapsLink(castro, "Bar El Castro, Paseo de Alfonso XII 2, Vigo");
    expectExternalLink(castro, "https://www.instagram.com/elcastrobar/");

    const oliva = itemHtml(html, "Palacio de la Oliva");
    expectExternalLink(oliva, "https://www.palaciodelaoliva.com/restaurante-el-olivo");
    expectMapsLink(oliva, "Palacio de la Oliva, Rúa Oliva 2, Vigo");
    expect(oliva).toContain('href="tel:34886251085"');

    expectMapsLink(
      itemHtml(html, "Ostras de A Pedra"),
      "Ostras de A Pedra, Rúa da Pescadería, Vigo",
    );

    const maruja = itemHtml(html, "Maruja Limón");
    expectExternalLink(maruja, "https://www.marujalimon.es/");
    expectMapsLink(maruja, "Maruja Limón, Rúa Montero Ríos 4, Vigo");

    const silabario = itemHtml(html, "Silabario");
    expectExternalLink(silabario, "https://silabario.gal/es");
    expectMapsLink(silabario, "Silabario, Rúa do Príncipe 44, Vigo");

    // The shared item names two different restaurants: each gets its own site.
    const duo = itemHtml(html, "Morrofino · Casa Marco");
    expectExternalLink(duo, "https://www.mfgastronomia.es/morrofino");
    expectExternalLink(duo, "https://www.restaurantecasamarco.es/");

    // Both restaurants also remain reachable from the couple's map lists.
    expect(html).toContain("https://maps.app.goo.gl/6LoyccdAz6gKxemV9");
    expect(html).toContain("https://maps.app.goo.gl/DUF6adhokv2p71MUA");
  });

  it("gives every .item-links link a safe new-tab target and an accessible label", async () => {
    const html = await renderPage("/");
    const rows = html.match(/<div class="item-links">[\s\S]*?<\/div>/g) ?? [];

    // 6 transport + 8 hotels (incl. Airbnb) + 3 beauty + 7 plans + 7 restaurants.
    expect(rows).toHaveLength(31);

    for (const row of rows) {
      const anchors = row.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? [];
      expect(anchors.length).toBeGreaterThanOrEqual(1);
      for (const anchor of anchors) {
        const tag = anchor.match(/^<a\b[^>]*>/)?.[0] ?? "";
        const text = anchor
          .replace(/^<a\b[^>]*>/, "")
          .replace(/<\/a>$/, "")
          .replace(/<[^>]+>/g, "")
          .replace(/\s+/g, " ")
          .trim();
        const ariaLabel = /aria-label="([^"]+)"/.exec(tag)?.[1] ?? "";

        expect(tag).toContain('class="cta ghost"');
        expect(tag).toContain('target="_blank"');
        expect(tag).toContain('rel="noopener"');
        expect(ariaLabel).toContain("(se abre en una pestaña nueva)");
        expect(tag).toContain('href="https://');
        // WCAG 2.5.3 (Label in Name): voice-control users activate links by
        // their visible text, so the accessible name starts with it.
        expect(ariaLabel.toLowerCase().startsWith(text.toLowerCase())).toBe(true);
      }
    }
  });
});

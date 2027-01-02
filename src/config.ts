/**
 * Single source of truth for wedding constants and the route map.
 * The couple's payment data lives here too, so the gift section has one
 * place to edit.
 */

/** Wedding date/time, Europe/Madrid. Ceremony starts at 17:00. */
export const WEDDING = "2027-07-09T17:00:00+02:00";

/** RSVPs close at the end of this day, Europe/Madrid. */
export const RSVP_DEADLINE = "2027-05-15T23:59:59+02:00";

/** Couple WhatsApp, country code, no "+" (used for wa.me links). */
export const WHATSAPP = "34654961767";

export const CONTACT_EMAIL = "boda@vichisa.com";
export const PHONE_ISABEL = "+34 654 96 17 67";
export const PHONE_VICENTE = "+34 654 20 41 80";
export const HASHTAG = "#LaVichisa";

/**
 * The couple's Zelle email (PP-48). Guests send the gift to this address;
 * Zelle shows the enrolled account holder on the transfer.
 */
export const ZELLE = "vhoyospoyato@gmail.com";

/** Returns a `tel:` URI for a phone number, stripping spaces and non-digits. */
export function telUri(phone: string): string {
  return `tel:${phone.replace(/\D/g, "")}`;
}

/** Returns a Google Maps search URL for a place name or street address. */
export function mapsUrl(query: string): string {
  const encoded = encodeURIComponent(query).replace(/%20/g, "+");
  return `https://www.google.com/maps/search/?api=1&query=${encoded}`;
}

/**
 * Palette keys; each maps to a `:root[data-page="…"]` block in tokens.css.
 *
 * The site is becoming a single scrolling page, where the palette belongs to
 * the *section* (`data-palette`). The two ids that exist only as sections
 * yet — `dresscode` and `preguntas` — are already part of this union so the
 * palette tokens and the route table can be built from one list.
 */
export type PageId =
  "inicio" | "boda" | "rsvp" | "dresscode" | "faq" | "viaje" | "belleza" | "vigo" | "regalo";

export interface RouteInfo {
  id: PageId;
  path: string;
  /** Short label used in the menu. */
  label: string;
  /** Full title used in the headings and the section titles. */
  title: string;
  /**
   * The id of the section in the single-page layout. It is also the hash the
   * menu links to, and the key of the palette.
   */
  anchor: string;
}

export const ROUTES: readonly RouteInfo[] = [
  { id: "inicio", path: "/", label: "Inicio", title: "Inicio", anchor: "inicio" },
  { id: "boda", path: "/boda", label: "La boda", title: "La boda", anchor: "boda" },
  { id: "rsvp", path: "/rsvp", label: "RSVP", title: "RSVP", anchor: "rsvp" },
  {
    id: "dresscode",
    path: "/dresscode",
    label: "Dress code",
    title: "Dress code",
    anchor: "dresscode",
  },
  {
    id: "viaje",
    path: "/viaje",
    label: "Viaje y alojamiento",
    title: "Viaje y alojamiento",
    anchor: "viaje",
  },
  {
    id: "belleza",
    path: "/belleza",
    label: "Peluquería y maquillaje",
    title: "Peluquería y maquillaje",
    anchor: "belleza",
  },
  {
    id: "vigo",
    path: "/vigo",
    label: "Descubre Vigo",
    title: "Descubre Vigo",
    anchor: "vigo",
  },
  { id: "regalo", path: "/regalo", label: "Regalo", title: "Regalo", anchor: "regalo" },
  {
    id: "faq",
    path: "/faq",
    label: "Q&A",
    title: "Preguntas frecuentes",
    anchor: "preguntas",
  },
];

/** Normalizes a URL path so "/" and "/boda/" compare equal to their route. */
export function normalizePath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1);
  return pathname;
}

export function routeForPath(pathname: string): RouteInfo | undefined {
  const clean = normalizePath(pathname);
  return ROUTES.find((r) => r.path === clean);
}

/**
 * Search and filter rules for the invitee list in the admin panel.
 *
 * Kept free of DOM and D1 so the same function powers the client-side filter
 * and the unit tests. Accents are stripped, so "nunez" finds "Núñez".
 */
export interface InviteeFilters {
  search: string;
  status: "todos" | "si" | "no" | "pendiente";
  seats: "todas" | "1" | "2" | "3" | "4+";
  confirmed: "cualquiera" | "0" | "1" | "2" | "3+";
  dietary: "todas" | "con" | "sin";
}

export interface InviteeForFilter {
  /** Everything searchable: invitation label, guest names, attendees, notes. */
  search: string;
  status: "si" | "no" | "pendiente";
  seats: number;
  /** Number of confirmed attendees. */
  confirmed: number;
  /** Whether the invitation has allergy/intolerance notes. */
  dietary: boolean;
}

export const DEFAULT_INVITEE_FILTERS: InviteeFilters = {
  search: "",
  status: "todos",
  seats: "todas",
  confirmed: "cualquiera",
  dietary: "todas",
};

/** Lowercase, accent-free, single-spaced text for forgiving searches. */
export function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

export function matchesInviteeFilters(card: InviteeForFilter, filters: InviteeFilters): boolean {
  if (filters.status !== "todos" && card.status !== filters.status) return false;

  if (filters.seats === "4+") {
    if (card.seats < 4) return false;
  } else if (filters.seats !== "todas" && card.seats !== Number(filters.seats)) {
    return false;
  }

  if (filters.confirmed === "3+") {
    if (card.confirmed < 3) return false;
  } else if (filters.confirmed !== "cualquiera" && card.confirmed !== Number(filters.confirmed)) {
    return false;
  }

  if (filters.dietary === "con" && !card.dietary) return false;
  if (filters.dietary === "sin" && card.dietary) return false;

  const query = normalizeSearch(filters.search);
  if (query !== "" && !normalizeSearch(card.search).includes(query)) return false;

  return true;
}

/**
 * PP-17 · read-only RSVP overview for the admin panel, plus the CSV export.
 * Only active invitations are listed (deactivated ones keep their RSVP but can
 * no longer attend). The panel changes nothing — responses move only through
 * the guest form (PP-15) or the sheet import (PP-12).
 */

export interface RsvpOverviewRow {
  id: number;
  label: string;
  maxSeats: number;
  /** true = sí · false = no · null = pendiente. */
  attending: boolean | null;
  attendees: string[];
  dietaryNotes: string | null;
  /** The drinks the guest picked (PP-43). */
  drinks: string | null;
  /** The song they asked for (PP-43). */
  song: string | null;
  /** The message they wrote (PP-43). */
  message: string | null;
}

export interface RsvpOverview {
  rows: RsvpOverviewRow[];
  totalInvitations: number;
  responded: number;
  attending: number;
  declined: number;
  pending: number;
  /** Total confirmed people across all "sí" invitations. */
  headcount: number;
}

export async function listRsvpOverview(db: D1Database): Promise<RsvpOverview> {
  const { results: invitations } = await db
    .prepare(
      `SELECT i.id AS id, i.label AS label, i.max_seats AS maxSeats,
              r.attending AS attending, r.dietary_notes AS dietaryNotes,
              r.drinks AS drinks, r.song AS song, r.message AS message
         FROM invitations i
         LEFT JOIN rsvps r ON r.invitation_id = i.id
        WHERE i.active = 1`,
    )
    .bind()
    .all<{
      id: number;
      label: string;
      maxSeats: number;
      attending: number | null;
      dietaryNotes: string | null;
      drinks: string | null;
      song: string | null;
      message: string | null;
    }>();

  const { results: attendeeRows } = await db
    .prepare("SELECT invitation_id, name FROM attendees ORDER BY id")
    .bind()
    .all<{ invitation_id: number; name: string }>();

  const attendeesByInvitation = new Map<number, string[]>();
  for (const row of attendeeRows ?? []) {
    const list = attendeesByInvitation.get(row.invitation_id) ?? [];
    list.push(row.name);
    attendeesByInvitation.set(row.invitation_id, list);
  }

  const rows: RsvpOverviewRow[] = (invitations ?? []).map((inv) => ({
    id: inv.id,
    label: inv.label,
    maxSeats: inv.maxSeats,
    attending: inv.attending === null ? null : inv.attending === 1,
    attendees: attendeesByInvitation.get(inv.id) ?? [],
    dietaryNotes: inv.dietaryNotes,
    drinks: inv.drinks,
    song: inv.song,
    message: inv.message,
  }));

  // Pending first (they need a nudge), then sí, then no; alphabetical in each.
  const statusOrder = (row: RsvpOverviewRow) =>
    row.attending === null ? 0 : row.attending ? 1 : 2;
  rows.sort((a, b) => statusOrder(a) - statusOrder(b) || a.label.localeCompare(b.label, "es"));

  const attending = rows.filter((r) => r.attending === true).length;
  const declined = rows.filter((r) => r.attending === false).length;

  return {
    rows,
    totalInvitations: rows.length,
    responded: attending + declined,
    attending,
    declined,
    pending: rows.length - attending - declined,
    headcount: rows.reduce((sum, r) => sum + r.attendees.length, 0),
  };
}

export function statusLabel(attending: boolean | null): string {
  return attending === null ? "Pendiente" : attending ? "Sí" : "No";
}

/** RFC-4180 escaping: quote a field that contains a comma, quote or newline. */
function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** One row per invitation; names joined with "; " so commas in names are safe. */
export function buildRsvpCsv(overview: RsvpOverview): string {
  const header = [
    "Invitación",
    "Estado",
    "Plazas",
    "Confirmados",
    "Nombres",
    "Alergias e intolerancias",
    "Bebidas",
    "Canción",
    "Mensaje",
  ].join(",");
  const lines = overview.rows.map((row) =>
    [
      csvField(row.label),
      statusLabel(row.attending),
      String(row.maxSeats),
      String(row.attendees.length),
      csvField(row.attendees.join("; ")),
      csvField(row.dietaryNotes ?? ""),
      csvField(row.drinks ?? ""),
      csvField(row.song ?? ""),
      csvField(row.message ?? ""),
    ].join(","),
  );
  // CRLF + trailing newline, matching what spreadsheets expect.
  return [header, ...lines].join("\r\n") + "\r\n";
}

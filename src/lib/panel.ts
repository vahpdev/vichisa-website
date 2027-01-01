/**
 * PP-17 · RSVP overview for the admin panel, plus the CSV export.
 * Only active invitations are listed (deactivated ones keep their RSVP but can
 * no longer attend). RSVP answers move only through the guest form (PP-15),
 * the admin answer-on-behalf path (PP-16) or the sheet import (PP-12); guest
 * metadata edits from the panel (PP-58) live in `src/lib/admin-invitees.ts`.
 */

export interface RsvpOverviewRow {
  id: number;
  label: string;
  maxSeats: number;
  /** true = sí · false = no · null = pendiente. */
  attending: boolean | null;
  attendees: string[];
  dietaryNotes: string | null;
  /** Names imported from the guest sheet (for search, not shown as confirmed). */
  guests: string[];
  /** true = edited by hand in /admin; the sheet sync no longer touches it. */
  manualOverride: boolean;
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
              i.manual_override AS manualOverride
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
      manualOverride: number;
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

  const { results: guestRows } = await db
    .prepare("SELECT invitation_id, name FROM guests ORDER BY is_primary DESC, id")
    .bind()
    .all<{ invitation_id: number; name: string }>();
  const guestsByInvitation = new Map<number, string[]>();
  for (const row of guestRows ?? []) {
    const list = guestsByInvitation.get(row.invitation_id) ?? [];
    list.push(row.name);
    guestsByInvitation.set(row.invitation_id, list);
  }

  const rows: RsvpOverviewRow[] = (invitations ?? []).map((inv) => ({
    id: inv.id,
    label: inv.label,
    maxSeats: inv.maxSeats,
    attending: inv.attending === null ? null : inv.attending === 1,
    attendees: attendeesByInvitation.get(inv.id) ?? [],
    dietaryNotes: inv.dietaryNotes,
    guests: guestsByInvitation.get(inv.id) ?? [],
    manualOverride: inv.manualOverride === 1,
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
  const header = "Invitación,Estado,Plazas,Confirmados,Nombres,Alergias e intolerancias";
  const lines = overview.rows.map((row) =>
    [
      csvField(row.label),
      statusLabel(row.attending),
      String(row.maxSeats),
      String(row.attendees.length),
      csvField(row.attendees.join("; ")),
      csvField(row.dietaryNotes ?? ""),
    ].join(","),
  );
  // CRLF + trailing newline, matching what spreadsheets expect.
  return [header, ...lines].join("\r\n") + "\r\n";
}

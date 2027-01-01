import { isValidEmail, normalizeEmail } from "../auth/email";
import { nowIso } from "../time";
import { columnIndex, parseCsvRows } from "./csv";

/**
 * PP-12 · CSV import. Pulls the published Google Sheet and reconciles
 * invitations/guests/emails with it, idempotently.
 *
 * Sheet shape (one row per guest; rows sharing an `ID` are one group, first
 * row is the primary guest):
 *
 *   ID,Invitado,Correo,Plazas
 *   3,María Núñez,mar@example.com,4
 *   3,Pedro Núñez,,4
 *
 * Guarantees:
 * - Re-running on an unchanged sheet is a no-op (content hash) and writes no
 *   sync_log row.
 * - Invitations are matched by `source_key` (= the sheet `ID`) and upserted;
 *   guests and emails are replaced to mirror the sheet.
 * - A group that disappears from the sheet is deactivated (`active = 0`),
 *   never deleted — its RSVPs survive (children are ON DELETE RESTRICT).
 * - Manual invitations (NULL source_key) are never touched.
 * - Groups edited or removed from /admin (`manual_override = 1` or
 *   `admin_removed = 1`, PP-58) are never touched either: panel edits win over
 *   the sheet, a removed group is never reactivated, and `deactivateMissing`
 *   leaves `manual_override` groups under panel control.
 * - Row problems (missing ID/name, bad email, mismatched Plazas) are collected
 *   into `errors` and stored on the sync_log row; they never abort the run.
 */

export interface SyncSummary {
  status: "imported" | "skipped";
  contentHash: string;
  /** Data rows parsed (header excluded). */
  rows: number;
  /** Groups (invitations) upserted (excludes groups skipped for manual override). */
  invitations: number;
  /** Invitations deactivated because they vanished from the sheet. */
  deactivated: number;
  /** Human-readable, per-row problems. */
  errors: string[];
}

const SOURCE = "sheet";

interface Member {
  name: string;
  email: string;
  seats: number | null;
}

interface ParsedGroup {
  sourceKey: string;
  label: string;
  maxSeats: number;
  guests: { name: string; isPrimary: boolean }[];
  emails: string[];
}

export async function runCsvImport(env: Env, actor: string): Promise<SyncSummary> {
  const url = env.SHEET_CSV_URL;
  if (!url) throw new Error("SHEET_CSV_URL is not configured");

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`La hoja de invitados respondió ${response.status}`);
  }
  const text = await response.text();
  const contentHash = await sha256Hex(text);

  // Skip when the sheet has not changed since the last successful import.
  const last = await env.DB.prepare("SELECT content_hash FROM sync_log ORDER BY id DESC LIMIT 1")
    .bind()
    .first<{ content_hash: string | null }>();
  if (last?.content_hash === contentHash) {
    return { status: "skipped", contentHash, rows: 0, invitations: 0, deactivated: 0, errors: [] };
  }

  const { groups, errors, rowCount } = buildGroups(text);

  const seenKeys = new Set<string>();
  let upserted = 0;
  for (const group of groups) {
    if (await upsertGroup(env.DB, group)) upserted++;
    seenKeys.add(group.sourceKey);
  }
  const deactivated = await deactivateMissing(env.DB, seenKeys);

  await env.DB.prepare(
    `INSERT INTO sync_log (run_at, rows, invitations, errors, source, filename, content_hash, deactivated, actor)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
  )
    .bind(
      nowIso(),
      rowCount,
      upserted,
      errors.length > 0 ? JSON.stringify(errors) : null,
      SOURCE,
      filenameFromUrl(url),
      contentHash,
      deactivated,
      actor,
    )
    .run();

  return {
    status: "imported",
    contentHash,
    rows: rowCount,
    invitations: upserted,
    deactivated,
    errors,
  };
}

/** Parses + validates the sheet into groups, collecting non-fatal row errors. */
function buildGroups(text: string): { groups: ParsedGroup[]; errors: string[]; rowCount: number } {
  const errors: string[] = [];
  const rows = parseCsvRows(text);
  if (rows.length === 0) throw new Error("El CSV está vacío");

  const header = rows[0];
  const idCol = columnIndex(header, "ID");
  const nameCol = columnIndex(header, "Invitado");
  const emailCol = columnIndex(header, "Correo");
  const seatsCol = columnIndex(header, "Plazas");
  if (idCol < 0 || nameCol < 0 || emailCol < 0 || seatsCol < 0) {
    throw new Error("El CSV no tiene las columnas esperadas (ID, Invitado, Correo, Plazas)");
  }

  // Bucket members by ID, preserving first-appearance order.
  const byId = new Map<string, Member[]>();
  let rowCount = 0;
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r];
    const line = r + 1; // 1-based; the header is line 1
    rowCount++;

    const id = (cells[idCol] ?? "").trim();
    const name = (cells[nameCol] ?? "").trim();
    if (!id) {
      errors.push(`Fila ${line}: falta el ID, se omite`);
      continue;
    }
    if (!name) {
      errors.push(`Fila ${line} (ID ${id}): falta el nombre, se omite`);
      continue;
    }

    const seatsRaw = (cells[seatsCol] ?? "").trim();
    let seats: number | null = null;
    if (seatsRaw !== "") {
      const parsed = Number.parseInt(seatsRaw, 10);
      if (Number.isInteger(parsed) && parsed >= 1) seats = parsed;
      else errors.push(`Fila ${line} (ID ${id}): plazas «${seatsRaw}» no válidas, se ignoran`);
    }

    const email = normalizeEmail(cells[emailCol]);
    let validEmail = "";
    if (email !== "") {
      if (isValidEmail(email)) validEmail = email;
      else errors.push(`Fila ${line} (ID ${id}): correo «${email}» no válido, se ignora`);
    }

    const bucket = byId.get(id) ?? [];
    bucket.push({ name, email: validEmail, seats });
    byId.set(id, bucket);
  }

  const groups: ParsedGroup[] = [];
  const claimedEmails = new Set<string>();
  for (const [id, members] of byId) {
    // max_seats: the first valid Plazas value, else the member count. A
    // disagreement inside the group is flagged but does not stop the import.
    const seatsValues = members.map((m) => m.seats).filter((s): s is number => s !== null);
    const distinctSeats = [...new Set(seatsValues)];
    const maxSeats = Math.max(1, seatsValues[0] ?? members.length);
    if (distinctSeats.length > 1) {
      errors.push(
        `ID ${id}: las plazas no coinciden (${distinctSeats.join(", ")}), se usan ${maxSeats}`,
      );
    }

    const guests = members.map((m, index) => ({ name: m.name, isPrimary: index === 0 }));

    const emails: string[] = [];
    for (const member of members) {
      if (!member.email) continue;
      if (claimedEmails.has(member.email)) {
        errors.push(`ID ${id}: el correo «${member.email}» ya pertenece a otro grupo, se ignora`);
        continue;
      }
      claimedEmails.add(member.email);
      if (!emails.includes(member.email)) emails.push(member.email);
    }
    if (emails.length === 0) {
      errors.push(`ID ${id}: sin correo válido; el grupo no podrá iniciar sesión`);
    }

    groups.push({ sourceKey: id, label: members[0].name, maxSeats, guests, emails });
  }

  return { groups, errors, rowCount };
}

/**
 * Upserts one group and mirrors its guests and emails.
 * Returns false without writing anything when the group has been edited or
 * removed from /admin (`manual_override` or `admin_removed`).
 */
async function upsertGroup(db: D1Database, group: ParsedGroup): Promise<boolean> {
  const existing = await db
    .prepare(
      `SELECT id, manual_override AS manualOverride, admin_removed AS adminRemoved
         FROM invitations WHERE source_key = ?1`,
    )
    .bind(group.sourceKey)
    .first<{ id: number; manualOverride: number; adminRemoved: number }>();

  if (existing && (existing.manualOverride === 1 || existing.adminRemoved === 1)) {
    return false;
  }

  let invitationId: number;
  if (existing) {
    invitationId = existing.id;
    await db
      .prepare("UPDATE invitations SET label = ?2, max_seats = ?3, active = 1 WHERE id = ?1")
      .bind(invitationId, group.label, group.maxSeats)
      .run();
  } else {
    const inserted = await db
      .prepare(
        "INSERT INTO invitations (label, max_seats, active, source_key) VALUES (?1, ?2, 1, ?3) RETURNING id",
      )
      .bind(group.label, group.maxSeats, group.sourceKey)
      .first<{ id: number }>();
    if (!inserted) throw new Error(`No se pudo crear la invitación ${group.sourceKey}`);
    invitationId = inserted.id;
  }

  // Guests have no children, so delete + re-insert mirrors the sheet exactly.
  await db.prepare("DELETE FROM guests WHERE invitation_id = ?1").bind(invitationId).run();
  for (const guest of group.guests) {
    await db
      .prepare("INSERT INTO guests (invitation_id, name, is_primary) VALUES (?1, ?2, ?3)")
      .bind(invitationId, guest.name, guest.isPrimary ? 1 : 0)
      .run();
  }

  // Emails: drop the ones no longer listed, then upsert the rest. The
  // ON CONFLICT reassigns an address that moved from another group.
  await db
    .prepare("DELETE FROM invitation_emails WHERE invitation_id = ?1")
    .bind(invitationId)
    .run();
  for (const email of group.emails) {
    await db
      .prepare(
        `INSERT INTO invitation_emails (email, invitation_id) VALUES (?1, ?2)
         ON CONFLICT(email) DO UPDATE SET invitation_id = excluded.invitation_id`,
      )
      .bind(email, invitationId)
      .run();
  }

  return true;
}

/** Sets active = 0 on sheet-managed invitations that are gone from the sheet. */
async function deactivateMissing(db: D1Database, seenKeys: Set<string>): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT id, source_key FROM invitations
        WHERE source_key IS NOT NULL AND active = 1 AND manual_override = 0`,
    )
    .bind()
    .all<{ id: number; source_key: string }>();

  let count = 0;
  for (const row of results ?? []) {
    if (!seenKeys.has(row.source_key)) {
      await db.prepare("UPDATE invitations SET active = 0 WHERE id = ?1").bind(row.id).run();
      count++;
    }
  }
  return count;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function filenameFromUrl(url: string): string | null {
  try {
    const base = new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";
    return base || null;
  } catch {
    return null;
  }
}

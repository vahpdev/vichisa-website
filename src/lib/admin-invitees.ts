import { isValidEmail, normalizeEmail } from "./auth/email";
import { ATTENDEE_NAME_MAX, readRsvp } from "./rsvp";
import { nowIso } from "./time";

/**
 * PP-58 · Editing and deactivating invitees from /admin.
 *
 * One row in the panel is an *invitation* (a group): it has a label, max_seats,
 * guest names (`guests`, used for the RSVP checklist), login emails
 * (`invitation_emails`) and at most one RSVP (`rsvps` + `attendees`).
 *
 * Deleting from the panel means deactivating (`active = 0`), never a physical
 * DELETE (children are ON DELETE RESTRICT and RSVPs must survive). Any admin
 * edit or removal sets `manual_override = 1` so the Google Sheet sync leaves
 * that group alone from then on (see `src/lib/sync/import.ts`).
 */

export const INVITATION_LABEL_MAX = 160;
export const NEW_MEMBER_ROWS = 3;
export const NEW_EMAIL_ROWS = 2;

export type AdminInviteeError =
  | "invitacion"
  | "label"
  | "plazas"
  | "miembros"
  | "miembro-vacio"
  | "nombre"
  | "miembro-duplicado"
  | "nadie"
  | "correo"
  | "correo-duplicado";

export interface InvitationDetail {
  id: number;
  label: string;
  maxSeats: number;
  active: boolean;
  sourceKey: string | null;
  manualOverride: boolean;
  members: { id: number; name: string; isPrimary: boolean }[];
  emails: string[];
  attending: boolean | null;
  attendees: string[];
}

export type PlannedMember =
  | { kind: "existing"; key: string; id: number; oldName: string; name: string; isPrimary: boolean }
  | { kind: "new"; key: string; name: string; isPrimary: boolean };

export interface InviteeEditPlan {
  invitationId: number;
  label: string;
  maxSeats: number;
  members: PlannedMember[];
  removedMemberIds: number[];
  nextAttendees: string[];
  nextEmails: string[];
  removedEmails: string[];
}

export type ParseInviteeEditResult =
  { ok: true; plan: InviteeEditPlan } | { ok: false; error: AdminInviteeError };

function cleanName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

export async function readInvitationDetail(
  db: D1Database,
  id: number,
): Promise<InvitationDetail | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const row = await db
    .prepare(
      `SELECT id, label, max_seats AS maxSeats, active,
              source_key AS sourceKey, manual_override AS manualOverride
         FROM invitations WHERE id = ?1`,
    )
    .bind(id)
    .first<{
      id: number;
      label: string;
      maxSeats: number;
      active: number;
      sourceKey: string | null;
      manualOverride: number;
    }>();
  if (!row) return null;

  const { results: guestRows } = await db
    .prepare(
      "SELECT id, name, is_primary AS isPrimary FROM guests WHERE invitation_id = ?1 ORDER BY is_primary DESC, id",
    )
    .bind(id)
    .all<{ id: number; name: string; isPrimary: number }>();

  const { results: emailRows } = await db
    .prepare("SELECT email FROM invitation_emails WHERE invitation_id = ?1 ORDER BY email")
    .bind(id)
    .all<{ email: string }>();

  const rsvp = await readRsvp(db, id);

  return {
    id: row.id,
    label: row.label,
    maxSeats: row.maxSeats,
    active: row.active === 1,
    sourceKey: row.sourceKey,
    manualOverride: row.manualOverride === 1,
    members: (guestRows ?? []).map((g) => ({
      id: g.id,
      name: g.name,
      isPrimary: g.isPrimary === 1,
    })),
    emails: (emailRows ?? []).map((e) => e.email),
    attending: rsvp.attending,
    attendees: rsvp.attendees,
  };
}

/** Parses and validates the edit form against the current database state. */
export async function parseInviteeEditForm(
  db: D1Database,
  form: FormData,
): Promise<ParseInviteeEditResult> {
  const fail = (error: AdminInviteeError): ParseInviteeEditResult => ({ ok: false, error });

  const idRaw = String(form.get("invitation") ?? "").trim();
  if (!/^\d+$/.test(idRaw)) return fail("invitacion");
  const invitationId = Number.parseInt(idRaw, 10);
  const detail = await readInvitationDetail(db, invitationId);
  if (!detail) return fail("invitacion");

  const rawLabel = cleanName(String(form.get("label") ?? ""));
  if (rawLabel.length === 0 || rawLabel.length > INVITATION_LABEL_MAX) return fail("label");

  const seatsRaw = String(form.get("maxSeats") ?? "").trim();
  if (!/^\d+$/.test(seatsRaw)) return fail("plazas");
  const maxSeats = Number.parseInt(seatsRaw, 10);
  if (!Number.isInteger(maxSeats) || maxSeats < 1 || maxSeats > 999) return fail("plazas");

  // ---- Members (guests) ----
  const keys = form.getAll("memberKey").map(String);
  const names = form.getAll("memberName").map(String);
  const removeKeys = new Set(form.getAll("memberRemove").map(String));
  const primaryKey = String(form.get("primaryKey") ?? "");

  const dbMembersById = new Map(detail.members.map((m) => [m.id, m]));
  const seenKeys = new Set<string>();
  const survivors: PlannedMember[] = [];
  const removedMembers: { id: number; oldName: string }[] = [];
  const removedIds = new Set<number>();

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i] ?? "";
    const rawName = names[i] ?? "";
    if (seenKeys.has(key)) continue;

    if (/^id:\d+$/.test(key)) {
      const memberId = Number.parseInt(key.slice(3), 10);
      const dbMember = dbMembersById.get(memberId);
      // Keys for other groups (or already deleted rows) are ignored safely.
      if (!dbMember) continue;
      seenKeys.add(key);

      if (removeKeys.has(key)) {
        if (!removedIds.has(memberId)) {
          removedIds.add(memberId);
          removedMembers.push({ id: memberId, oldName: dbMember.name });
        }
        continue;
      }

      const name = cleanName(rawName);
      if (name.length === 0) return fail("miembro-vacio");
      if (name.length > ATTENDEE_NAME_MAX) return fail("nombre");
      survivors.push({
        kind: "existing",
        key,
        id: memberId,
        oldName: dbMember.name,
        name,
        isPrimary: false,
      });
    } else if (/^new:\d+$/.test(key)) {
      seenKeys.add(key);
      const name = cleanName(rawName);
      if (name.length === 0) continue; // unused blank row
      if (name.length > ATTENDEE_NAME_MAX) return fail("nombre");
      survivors.push({ kind: "new", key, name, isPrimary: false });
    }
  }

  if (survivors.length === 0) return fail("miembros");

  const memberNamesSeen = new Set<string>();
  for (const member of survivors) {
    if (memberNamesSeen.has(member.name)) return fail("miembro-duplicado");
    memberNamesSeen.add(member.name);
  }

  const primary = survivors.find((m) => m.key === primaryKey) ?? survivors[0]!;
  primary.isPrimary = true;

  // Label follows the primary guest when it was just mirroring the old primary
  // name and the admin did not type a custom label in this form.
  const dbPrimary = detail.members.find((m) => m.isPrimary) ?? detail.members[0];
  const label =
    rawLabel === detail.label && dbPrimary && detail.label === dbPrimary.name
      ? primary.name
      : rawLabel;

  // ---- Keep confirmed attendees consistent with member edits ----
  const removedNames = new Set(removedMembers.map((m) => m.oldName));
  const renameMap = new Map<string, string>();
  for (const member of survivors) {
    if (member.kind === "existing" && member.name !== member.oldName) {
      renameMap.set(member.oldName, member.name);
    }
  }

  const nextAttendees: string[] = [];
  for (const name of detail.attendees) {
    if (removedNames.has(name)) continue;
    const mapped = renameMap.get(name) ?? name;
    if (!nextAttendees.includes(mapped)) nextAttendees.push(mapped);
  }

  if (detail.attending === true && nextAttendees.length === 0) return fail("nadie");
  if (maxSeats < nextAttendees.length) return fail("plazas");

  // ---- Emails ----
  const emailKeys = form.getAll("emailKey").map(String);
  const emailValues = form.getAll("emailValue").map(String);
  const emailRemove = new Set(form.getAll("emailRemove").map(String));
  const dbEmailSet = new Set(detail.emails.map(normalizeEmail));
  const seenEmailKeys = new Set<string>();
  const nextEmails: string[] = [];

  for (let i = 0; i < emailKeys.length; i++) {
    const key = emailKeys[i] ?? "";
    const rawValue = emailValues[i] ?? "";
    if (key !== "") {
      const normKey = normalizeEmail(key);
      if (!dbEmailSet.has(normKey) || seenEmailKeys.has(normKey)) continue;
      seenEmailKeys.add(normKey);
      if (emailRemove.has(key)) continue;
      const email = normalizeEmail(rawValue);
      if (!isValidEmail(email)) return fail("correo");
      if (nextEmails.includes(email)) return fail("correo-duplicado");
      nextEmails.push(email);
    } else {
      const email = normalizeEmail(rawValue);
      if (email === "") continue;
      if (!isValidEmail(email)) return fail("correo");
      if (nextEmails.includes(email)) return fail("correo-duplicado");
      nextEmails.push(email);
    }
  }

  // An address may belong to at most one invitation (globally PK + NOCASE).
  const { results: allEmailRows } = await db
    .prepare("SELECT email, invitation_id FROM invitation_emails")
    .bind()
    .all<{ email: string; invitation_id: number }>();
  const ownerByEmail = new Map<string, number>();
  for (const row of allEmailRows ?? []) {
    ownerByEmail.set(normalizeEmail(row.email), row.invitation_id);
  }
  for (const email of nextEmails) {
    const owner = ownerByEmail.get(email);
    if (owner !== undefined && owner !== invitationId) return fail("correo-duplicado");
  }

  const removedEmails = detail.emails
    .map(normalizeEmail)
    .filter((email) => !nextEmails.includes(email));

  return {
    ok: true,
    plan: {
      invitationId,
      label,
      maxSeats,
      members: survivors,
      removedMemberIds: [...removedIds],
      nextAttendees,
      nextEmails,
      removedEmails,
    },
  };
}

/**
 * Applies a validated plan in a single atomic D1 batch. `rsvps` itself is never
 * touched (metadata edits do not change anyone's answer or send RSVP emails);
 * only `attendees` names are mirrored so confirmed names track renames/removals.
 */
export async function applyInviteeEditPlan(db: D1Database, plan: InviteeEditPlan): Promise<void> {
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        "UPDATE invitations SET label = ?1, max_seats = ?2, manual_override = 1 WHERE id = ?3",
      )
      .bind(plan.label, plan.maxSeats, plan.invitationId),
    // Clear primaries first so the partial unique index never sees two primaries
    // while the batch runs its statements sequentially.
    db.prepare("UPDATE guests SET is_primary = 0 WHERE invitation_id = ?1").bind(plan.invitationId),
  ];

  for (const member of plan.members) {
    const isPrimary = member.isPrimary ? 1 : 0;
    if (member.kind === "existing") {
      statements.push(
        db
          .prepare(
            "UPDATE guests SET name = ?2, is_primary = ?3 WHERE id = ?1 AND invitation_id = ?4",
          )
          .bind(member.id, member.name, isPrimary, plan.invitationId),
      );
    } else {
      statements.push(
        db
          .prepare("INSERT INTO guests (invitation_id, name, is_primary) VALUES (?1, ?2, ?3)")
          .bind(plan.invitationId, member.name, isPrimary),
      );
    }
  }

  for (const memberId of plan.removedMemberIds) {
    statements.push(
      db
        .prepare("DELETE FROM guests WHERE id = ?1 AND invitation_id = ?2")
        .bind(memberId, plan.invitationId),
    );
  }

  // Same replace-the-list pattern as saveRsvp (src/lib/rsvp.ts).
  statements.push(
    db.prepare("DELETE FROM attendees WHERE invitation_id = ?1").bind(plan.invitationId),
  );
  for (const name of plan.nextAttendees) {
    statements.push(
      db
        .prepare("INSERT INTO attendees (invitation_id, name) VALUES (?1, ?2)")
        .bind(plan.invitationId, name),
    );
  }

  // Same replace-per-group pattern as the CSV upsert, after pre-checking that
  // no address belongs to another invitation. The PK still guards races.
  statements.push(
    db.prepare("DELETE FROM invitation_emails WHERE invitation_id = ?1").bind(plan.invitationId),
  );
  for (const email of plan.nextEmails) {
    statements.push(
      db
        .prepare("INSERT INTO invitation_emails (email, invitation_id) VALUES (?1, ?2)")
        .bind(email, plan.invitationId),
    );
  }

  const now = nowIso();
  for (const email of plan.removedEmails) {
    statements.push(
      db
        .prepare("UPDATE sessions SET revoked_at = ?2 WHERE email = ?1 AND revoked_at IS NULL")
        .bind(email, now),
      db.prepare("DELETE FROM auth_codes WHERE email = ?1").bind(email),
    );
  }

  await db.batch(statements);
}

/** Soft-delete from /admin: active = 0, access cut immediately, sync never revives it. */
export async function deactivateInvitation(db: D1Database, id: number): Promise<void> {
  await db
    .prepare(
      "UPDATE invitations SET active = 0, admin_removed = 1, manual_override = 1 WHERE id = ?1",
    )
    .bind(id)
    .run();
}

/** Undo a panel removal (and keep sync from touching the reactivated group). */
export async function reactivateInvitation(db: D1Database, id: number): Promise<void> {
  await db
    .prepare(
      "UPDATE invitations SET active = 1, admin_removed = 0, manual_override = 1 WHERE id = ?1",
    )
    .bind(id)
    .run();
}

export interface DeactivatedInviteeRow {
  id: number;
  label: string;
  maxSeats: number;
  manualOverride: boolean;
  sourceKey: string | null;
}

/** Groups with active = 0, for the optional "Ver eliminados" list (never in CSV/stats). */
export async function listDeactivatedInvitees(db: D1Database): Promise<DeactivatedInviteeRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, label, max_seats AS maxSeats, manual_override AS manualOverride,
              source_key AS sourceKey
         FROM invitations WHERE active = 0 ORDER BY label COLLATE NOCASE`,
    )
    .bind()
    .all<{
      id: number;
      label: string;
      maxSeats: number;
      manualOverride: number;
      sourceKey: string | null;
    }>();

  return (results ?? []).map((row) => ({
    id: row.id,
    label: row.label,
    maxSeats: row.maxSeats,
    manualOverride: row.manualOverride === 1,
    sourceKey: row.sourceKey,
  }));
}

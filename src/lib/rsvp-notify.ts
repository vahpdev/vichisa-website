import { parseAdminEmails } from "./auth/admin";
import { sendEmail } from "./email/send";
import { rsvpCoupleEmail, rsvpGuestEmail } from "./email/templates";
import { nowIso } from "./time";
import type { RsvpState } from "./rsvp";

/**
 * PP-16 · RSVP notifications. One row per invitation in rsvp_notifications
 * remembers the last answer that was emailed. Re-saving the same answer is a
 * no-op; a real change is claimed with one conditional upsert before anything
 * is sent, so a repeated submission cannot duplicate the emails.
 *
 * Delivery is best-effort and never blocks the RSVP: a Resend failure is
 * logged, not thrown, and the saved answer stays saved.
 */
export type RsvpChangeKind = "nueva" | "actualizada" | "cancelada";

/**
 * The answer itself, canonicalized: checklist order is irrelevant and dietary
 * edits count as real changes. The no-notes shape stays compatible with PP-16,
 * so deploying this does not re-notify existing unchanged answers.
 */
export function rsvpFingerprint(state: RsvpState): string {
  if (state.attending === null) return "pendiente";
  if (state.attending === false) return "no";
  const attendees = [...state.attendees].sort((a, b) => a.localeCompare(b, "es")).join("|");
  const dietaryNotes =
    state.dietaryNotes === null ? "" : `|dieta:${JSON.stringify(state.dietaryNotes)}`;
  return `si:${attendees}${dietaryNotes}`;
}

export function rsvpChangeKind(previous: RsvpState, next: RsvpState): RsvpChangeKind | null {
  if (rsvpFingerprint(previous) === rsvpFingerprint(next)) return null;
  if (previous.attending === null) return "nueva";
  if (previous.attending === true && next.attending === false) return "cancelada";
  return "actualizada";
}

/**
 * Claims the right to notify this answer. The conditional DO UPDATE changes 0
 * rows when the fingerprint is already the notified one, which also covers two
 * concurrent submissions of the same answer.
 */
async function claimNotification(
  db: D1Database,
  invitationId: number,
  fingerprint: string,
  kind: RsvpChangeKind,
): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO rsvp_notifications (invitation_id, fingerprint, kind, sent_at)
       VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(invitation_id) DO UPDATE SET
         fingerprint = excluded.fingerprint,
         kind = excluded.kind,
         sent_at = excluded.sent_at
       WHERE rsvp_notifications.fingerprint <> excluded.fingerprint`,
    )
    .bind(invitationId, fingerprint, kind, nowIso())
    .run();
  return result.meta.changes === 1;
}

export async function notifyRsvpChange(
  env: Env,
  invitationId: number,
  previous: RsvpState,
  next: RsvpState,
  isDev: boolean,
): Promise<void> {
  const kind = rsvpChangeKind(previous, next);
  if (!kind) return;
  if (!(await claimNotification(env.DB, invitationId, rsvpFingerprint(next), kind))) return;

  const invitation = await env.DB.prepare("SELECT label FROM invitations WHERE id = ?1")
    .bind(invitationId)
    .first<{ label: string }>();
  const label = invitation?.label ?? "Invitación";
  const content = {
    label,
    kind,
    attending: next.attending === true,
    attendees: next.attendees,
    dietaryNotes: next.dietaryNotes,
  };

  const { results } = await env.DB.prepare(
    "SELECT email FROM invitation_emails WHERE invitation_id = ?1 ORDER BY email",
  )
    .bind(invitationId)
    .all<{ email: string }>();
  const guestRecipients = (results ?? []).map((row) => row.email);
  const coupleRecipients = parseAdminEmails(env.ADMIN_EMAILS);

  const jobs: Promise<void>[] = [];
  if (guestRecipients.length > 0) {
    jobs.push(sendEmail(env, guestRecipients, rsvpGuestEmail(content), isDev));
  }
  if (coupleRecipients.length > 0) {
    jobs.push(sendEmail(env, coupleRecipients, rsvpCoupleEmail(content), isDev));
  }
  const settled = await Promise.allSettled(jobs);
  for (const result of settled) {
    if (result.status === "rejected") {
      console.error(
        `[rsvp] ${kind} notification failed for invitation ${invitationId}`,
        result.reason,
      );
    }
  }
}

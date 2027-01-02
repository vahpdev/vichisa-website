import { createInvitationLink, invitationLinkUrl } from "./auth/invitation-links";
import { sendEmailBatch, type OutboundEmail } from "./email/send";
import { invitationEmail, reminderEmail } from "./email/templates";

/**
 * Admin bulk emails: the first invitation and the reminders for guests who
 * have not answered yet.
 *
 * `invitation_mail_log` records every send. The regular "Enviar invitaciones"
 * button is still once-only (`resend` unset/false): a new guest appears later,
 * or a failed send is retried. Explicit bulk resends pass `{ resend: true }`
 * (PP-59) and skip the already-sent filter for selected active invitations
 * with an email — every resend still appends a `kind = 'invitacion'` log row, so
 * once-only tracking and `MAX(sent_at)` stay intact. A failed email deletes only
 * its own newly claimed log row by id, never earlier history.
 */
export type InvitationMailKind = "invitacion" | "recordatorio";

/** The public site the access links point at. */
const SITE_URL = "https://vichisa.com";

export interface InvitationMailOptions {
  /** Only used with kind = "invitacion": include already-invited groups (PP-59). */
  resend?: boolean;
}

export const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export interface InvitationMailTarget {
  id: number;
  label: string;
  emails: string[];
}

export interface InvitationMailPlan {
  kind: InvitationMailKind;
  eligible: InvitationMailTarget[];
  /** Already invited (invitación) or reminded within the cooldown (recordatorio). */
  skippedAlready: number;
  /** Candidate invitations that have no email address (they need a link). */
  skippedNoEmail: number;
  /** Answered invitations, not candidates for a reminder. */
  skippedAnswered: number;
}

export async function planInvitationMails(
  db: D1Database,
  kind: InvitationMailKind,
  now = Date.now(),
  onlyIds?: readonly number[],
  options: InvitationMailOptions = {},
): Promise<InvitationMailPlan> {
  const { results: invitations } = await db
    .prepare(
      `SELECT i.id AS id, i.label AS label, r.attending AS attending
         FROM invitations i
         LEFT JOIN rsvps r ON r.invitation_id = i.id
        WHERE i.active = 1
        ORDER BY i.label COLLATE NOCASE`,
    )
    .bind()
    .all<{ id: number; label: string; attending: number | null }>();

  const { results: emailRows } = await db
    .prepare("SELECT invitation_id, email FROM invitation_emails ORDER BY email")
    .bind()
    .all<{ invitation_id: number; email: string }>();
  const emailsByInvitation = new Map<number, string[]>();
  for (const row of emailRows ?? []) {
    const list = emailsByInvitation.get(row.invitation_id) ?? [];
    list.push(row.email);
    emailsByInvitation.set(row.invitation_id, list);
  }

  const { results: logRows } = await db
    .prepare(
      `SELECT invitation_id, MAX(sent_at) AS lastSent
         FROM invitation_mail_log
        WHERE kind = ?1
        GROUP BY invitation_id`,
    )
    .bind(kind)
    .all<{ invitation_id: number; lastSent: string }>();
  const lastSentByInvitation = new Map<number, string>();
  for (const row of logRows ?? []) lastSentByInvitation.set(row.invitation_id, row.lastSent);

  const plan: InvitationMailPlan = {
    kind,
    eligible: [],
    skippedAlready: 0,
    skippedNoEmail: 0,
    skippedAnswered: 0,
  };
  const cooldownCutoff = now - REMINDER_COOLDOWN_MS;
  const selected = onlyIds ? new Set(onlyIds) : null;
  const isResend = options.resend === true && kind === "invitacion";

  for (const invitation of invitations ?? []) {
    if (selected && !selected.has(invitation.id)) continue;
    const attending = invitation.attending === null ? null : invitation.attending === 1;
    if (kind === "recordatorio" && attending !== null) {
      plan.skippedAnswered += 1;
      continue;
    }

    const emails = emailsByInvitation.get(invitation.id) ?? [];
    if (emails.length === 0) {
      plan.skippedNoEmail += 1;
      continue;
    }

    const lastSent = lastSentByInvitation.get(invitation.id);
    if (kind === "invitacion") {
      if (lastSent && !isResend) {
        plan.skippedAlready += 1;
        continue;
      }
    } else if (lastSent && new Date(lastSent).getTime() > cooldownCutoff) {
      plan.skippedAlready += 1;
      continue;
    }

    plan.eligible.push({ id: invitation.id, label: invitation.label, emails });
  }

  return plan;
}

export interface InvitationMailResult {
  kind: InvitationMailKind;
  /** Invitations whose email Resend accepted. */
  sent: number;
  /** Invitations whose email failed (their log row was removed for retry). */
  failed: number;
  /** Total addresses reached by the sent invitations. */
  addresses: number;
  skippedAlready: number;
  skippedNoEmail: number;
  skippedAnswered: number;
}

export async function sendInvitationMails(
  env: Env,
  kind: InvitationMailKind,
  isDev: boolean,
  now = Date.now(),
  onlyIds?: readonly number[],
  options: InvitationMailOptions = {},
): Promise<InvitationMailResult> {
  const plan = await planInvitationMails(env.DB, kind, now, onlyIds, options);
  const result: InvitationMailResult = {
    kind,
    sent: 0,
    failed: 0,
    addresses: 0,
    skippedAlready: plan.skippedAlready,
    skippedNoEmail: plan.skippedNoEmail,
    skippedAnswered: plan.skippedAnswered,
  };
  if (plan.eligible.length === 0) return result;

  const sentAt = new Date(now).toISOString();
  const claimed: { logId: number; message: OutboundEmail }[] = [];

  // Claim before sending: a second click while this one runs sees the log row
  // and skips the invitation instead of emailing it twice.
  for (const target of plan.eligible) {
    const insert = await env.DB.prepare(
      "INSERT INTO invitation_mail_log (invitation_id, kind, sent_at) VALUES (?1, ?2, ?3)",
    )
      .bind(target.id, kind, sentAt)
      .run();
    // PP-64 · every email carries its own access link, so the guest is one
    // click from the site. The token is fresh per send: only its hash is
    // stored, so an older email keeps working and each link can be revoked
    // on its own from /admin/enlaces.
    const token = await createInvitationLink(env.DB, target.id, "email");
    const accessUrl = invitationLinkUrl(SITE_URL, token);
    const content =
      kind === "invitacion"
        ? invitationEmail(target.label, accessUrl)
        : reminderEmail(target.label, accessUrl);
    claimed.push({
      logId: Number(insert.meta.last_row_id),
      message: { to: target.emails, content },
    });
  }

  let outcomes: boolean[];
  try {
    outcomes = await sendEmailBatch(
      env,
      claimed.map((entry) => entry.message),
      isDev,
    );
  } catch (error) {
    console.error(`[mail] ${kind} batch failed`, error);
    outcomes = claimed.map(() => false);
  }

  for (let index = 0; index < claimed.length; index += 1) {
    const entry = claimed[index];
    if (!entry) continue;
    if (outcomes[index]) {
      result.sent += 1;
      result.addresses += entry.message.to.length;
    } else {
      result.failed += 1;
      // Roll the claim back so pressing the button again retries this one.
      await env.DB.prepare("DELETE FROM invitation_mail_log WHERE id = ?1").bind(entry.logId).run();
    }
  }

  return result;
}

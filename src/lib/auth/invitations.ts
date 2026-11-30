/** Guest lookup shared by the login endpoints: only active groups may log in. */
export async function findActiveInvitationId(
  db: D1Database,
  email: string,
): Promise<number | null> {
  const row = await db
    .prepare(
      `SELECT i.id AS id
         FROM invitation_emails ie
         JOIN invitations i ON i.id = ie.invitation_id
        WHERE ie.email = ?1 AND i.active = 1
        LIMIT 1`,
    )
    .bind(email)
    .first<{ id: number }>();
  return row?.id ?? null;
}

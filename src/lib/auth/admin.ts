import { normalizeEmail } from "./email";

/** `ADMIN_EMAILS` is a comma-separated list; blanks and duplicates are dropped. */
export function parseAdminEmails(value: string | undefined | null): string[] {
  if (!value) return [];
  const emails = value
    .split(",")
    .map((entry) => normalizeEmail(entry))
    .filter((entry) => entry.length > 0);
  return [...new Set(emails)];
}

export function isAdminEmail(email: string, admins: readonly string[]): boolean {
  const normalized = normalizeEmail(email);
  return normalized.length > 0 && admins.includes(normalized);
}

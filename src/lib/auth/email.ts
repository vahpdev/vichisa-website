/**
 * Email normalization shared by login, sessions and (later) the CSV import.
 * Addresses are always stored trimmed and lowercase; the columns also carry
 * `COLLATE NOCASE`, so lookups stay consistent even if a writer forgets.
 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isValidEmail(email: string): boolean {
  return email.length > 3 && email.length <= 254 && EMAIL_PATTERN.test(email);
}

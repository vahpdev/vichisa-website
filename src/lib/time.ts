/**
 * All timestamps are ISO-8601 UTC strings with milliseconds, the same shape the
 * schema defaults produce (`2027-02-01T10:00:00.000Z`). They compare correctly
 * as strings, so the SQL filters can stay lexicographic.
 */
export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export function toIso(timestamp: number): string {
  return new Date(timestamp).toISOString();
}

export function nowIso(): string {
  return toIso(Date.now());
}

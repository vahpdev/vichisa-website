import { HOUR_MS, toIso } from "./time";

/** Keep only this many of the most recent sync_log rows (the import audit trail). */
const SYNC_LOG_KEEP = 200;
/** Throttle windows older than this are dead — the throttle window is one hour. */
const THROTTLE_WINDOW_MAX_AGE_MS = 2 * HOUR_MS;

export interface CleanupCounts {
  sessions: number;
  authCodes: number;
  throttle: number;
  syncLog: number;
}

/**
 * PP-19 · data retention, run on the cron. Deletes only expired/dead rows:
 * - `sessions` past their 30-day expiry (revoked ones included).
 * - `auth_codes` past their 10-minute expiry (single-use regardless).
 * - `login_throttle` windows older than two hours (the window is one hour).
 * - `sync_log` rows beyond the most recent `SYNC_LOG_KEEP`.
 *
 * Live sessions, still-usable codes and current throttle windows are never
 * touched, so this is safe to run on every tick.
 */
export async function cleanupExpired(db: D1Database, now = Date.now()): Promise<CleanupCounts> {
  const nowIso = toIso(now);
  const throttleCutoff = toIso(now - THROTTLE_WINDOW_MAX_AGE_MS);

  const sessions = await db
    .prepare("DELETE FROM sessions WHERE expires_at < ?1")
    .bind(nowIso)
    .run();
  const authCodes = await db
    .prepare("DELETE FROM auth_codes WHERE expires_at < ?1")
    .bind(nowIso)
    .run();
  const throttle = await db
    .prepare("DELETE FROM login_throttle WHERE window_start < ?1")
    .bind(throttleCutoff)
    .run();
  const syncLog = await db
    .prepare("DELETE FROM sync_log WHERE id <= (SELECT COALESCE(MAX(id), 0) - ?1 FROM sync_log)")
    .bind(SYNC_LOG_KEEP)
    .run();

  return {
    sessions: sessions.meta.changes,
    authCodes: authCodes.meta.changes,
    throttle: throttle.meta.changes,
    syncLog: syncLog.meta.changes,
  };
}

import { HOUR_MS, nowIso, toIso } from "../time";

export const EMAIL_LIMIT_PER_HOUR = 5;
export const IP_LIMIT_PER_HOUR = 20;

export interface ThrottleRule {
  key: string;
  limit: number;
}

interface CountRow {
  count: number;
}

/**
 * Fixed one-hour windows in `login_throttle`. Every request is counted — even
 * for unknown addresses — so the response never hints at whether an email
 * exists. Returns true when at least one rule is over its limit.
 */
export async function isThrottled(
  db: D1Database,
  rules: readonly ThrottleRule[],
): Promise<boolean> {
  if (rules.length === 0) return false;
  const now = nowIso();
  const windowCutoff = toIso(Date.now() - HOUR_MS);

  await db.batch(
    rules.map((rule) =>
      db
        .prepare(
          `INSERT INTO login_throttle (key, window_start, count) VALUES (?1, ?2, 1)
           ON CONFLICT(key) DO UPDATE SET
             count = CASE WHEN login_throttle.window_start <= ?3
                          THEN 1 ELSE login_throttle.count + 1 END,
             window_start = CASE WHEN login_throttle.window_start <= ?3
                                 THEN ?2 ELSE login_throttle.window_start END`,
        )
        .bind(rule.key, now, windowCutoff),
    ),
  );

  const rows = await db.batch(
    rules.map((rule) =>
      db.prepare("SELECT count FROM login_throttle WHERE key = ?1").bind(rule.key),
    ),
  );

  return rows.some((result, index) => {
    const row = result.results[0] as CountRow | undefined;
    return (row?.count ?? 0) > (rules[index]?.limit ?? 0);
  });
}

/**
 * Daily results (migration 0002): tiers and points per user per day, never answers.
 * Only verified rows count anywhere public. Imported device history is stored with
 * verified = false and stays personal.
 */

import { type DailyResult, DailyResultSchema } from "@hebbel/contracts";

export type RecordResultOutcome =
  /** A new row, or an unverified row upgraded to verified. */
  | { status: "recorded" }
  /** A row for that day exists and was left alone. A verified row never changes. */
  | { status: "unchanged" }
  | { status: "invalid" };

/**
 * Idempotent per (day, user). The first write wins, with one exception: a verified write may
 * replace an unverified row, so a server-recorded result beats an imported one. A second write
 * never changes a verified row.
 */
export async function recordResult(
  db: D1Database,
  userId: string,
  result: DailyResult,
  at: string,
): Promise<RecordResultOutcome> {
  const parsed = DailyResultSchema.safeParse(result);
  if (!parsed.success || !Number.isInteger(parsed.data.points)) {
    return { status: "invalid" };
  }
  const r = parsed.data;
  const row = await db
    .prepare(
      `INSERT INTO daily_results (day_id, user_id, tiers, points, verified, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (day_id, user_id) DO UPDATE
         SET tiers = excluded.tiers, points = excluded.points,
             verified = excluded.verified, created_at = excluded.created_at
         WHERE daily_results.verified = 0 AND excluded.verified = 1
       RETURNING 1 AS written`,
    )
    .bind(r.dayId, userId, r.tiers.join(","), r.points, r.verified ? 1 : 0, at)
    .first<{ written: number }>();
  return { status: row ? "recorded" : "unchanged" };
}

interface ResultRow {
  day_id: string;
  tiers: string;
  points: number;
  verified: number;
}

export function rowToResult(row: ResultRow): DailyResult | null {
  const parsed = DailyResultSchema.safeParse({
    dayId: row.day_id,
    tiers: row.tiers.split(","),
    points: row.points,
    verified: row.verified === 1,
  });
  return parsed.success ? parsed.data : null;
}

/** A user's own results, newest day first. A row that no longer parses is skipped. */
export async function listResults(
  db: D1Database,
  userId: string,
  limit = 365,
): Promise<DailyResult[]> {
  const res = await db
    .prepare(
      `SELECT day_id, tiers, points, verified FROM daily_results
       WHERE user_id = ? ORDER BY day_id DESC LIMIT ?`,
    )
    .bind(userId, limit)
    .all<ResultRow>();
  const out: DailyResult[] = [];
  for (const row of res.results ?? []) {
    const r = rowToResult(row);
    if (r) out.push(r);
  }
  return out;
}

/** Verified players for a day. */
export async function countPlayers(
  db: D1Database,
  dayId: string,
): Promise<number> {
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM daily_results WHERE day_id = ? AND verified = 1",
    )
    .bind(dayId)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

export interface PointsCount {
  points: number;
  count: number;
}

/** Verified results for a day as (points, count), lowest points first. The caller buckets it. */
export async function pointsDistribution(
  db: D1Database,
  dayId: string,
): Promise<PointsCount[]> {
  const res = await db
    .prepare(
      `SELECT points, COUNT(*) AS n FROM daily_results
       WHERE day_id = ? AND verified = 1 GROUP BY points ORDER BY points`,
    )
    .bind(dayId)
    .all<{ points: number; n: number }>();
  return (res.results ?? []).map((r) => ({
    points: Number(r.points),
    count: Number(r.n),
  }));
}

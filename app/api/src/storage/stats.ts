import { TIERS, type TierId } from "@hebbel/contracts";

/** Width of a distribution bucket, in points. A day tops out at 7 x 100, so at most 8 buckets. */
export const BUCKET_POINTS = 100;

const MAX_TIER_POINTS = Math.max(...Object.values(TIERS).map((t) => t.points));

export interface DistributionBucket {
  minPoints: number;
  maxPoints: number;
  count: number;
}

export interface CallerRow {
  /** Points over the caller's counted prompts. */
  total: number;
  /** How many prompts the caller has a counted result for. */
  prompts: number;
  /** Players whose total is at or below the caller's, the caller included. */
  atOrBelow: number;
}

export interface DayStats {
  /** Distinct sessions with at least one counted result. */
  players: number;
  distribution: DistributionBucket[];
  caller: CallerRow | null;
}

/**
 * One row per session: the sum of points over that session's counted locks for these prompts.
 * A lock counts when it is a timeout (0 points) or a scored result whose stored JSON is valid,
 * is not flagged dev-stub and names a known tier. Anything else (open locks, corrupt JSON, an
 * unknown tier, a scored lock with no result) is skipped, never an error: json_valid guards
 * json_extract inside one CASE, so a malformed row cannot fail the query. Points come from the
 * contract tiers, bound as parameters (cast to integer: the driver binds numbers as reals, and
 * a real total would make the bucket division fractional), so the table is not copied here.
 */
function perSession(promptIds: readonly string[]): {
  sql: string;
  binds: (string | number)[];
} {
  const tiers = Object.entries(TIERS) as [TierId, (typeof TIERS)[TierId]][];
  const marks = promptIds.map(() => "?").join(", ");
  const whens = tiers.map(() => "WHEN ? THEN CAST(? AS INTEGER)").join(" ");
  return {
    sql: `SELECT session_hash, SUM(pts) AS total, COUNT(*) AS prompts FROM (
            SELECT session_hash,
              CASE
                WHEN status = 'timeout' THEN 0
                WHEN status = 'scored' AND result_json IS NOT NULL AND json_valid(result_json) THEN
                  CASE
                    WHEN COALESCE(json_extract(result_json, '$.devStub'), 0) = 1 THEN NULL
                    ELSE CASE json_extract(result_json, '$.tier') ${whens} ELSE NULL END
                  END
              END AS pts
            FROM locks
            WHERE prompt_id IN (${marks}) AND status IN ('scored', 'timeout')
          ) WHERE pts IS NOT NULL GROUP BY session_hash`,
    binds: [...tiers.flatMap(([id, t]) => [id, t.points]), ...promptIds],
  };
}

/**
 * Community numbers for one day, from `locks` only. The distribution is a SQL GROUP BY over the
 * per-session totals, so the Worker never loads session rows. Pass `sessionHash` to also get
 * the caller's own total and rank; it is only ever a bound parameter.
 */
export async function getDayStats(
  db: D1Database,
  promptIds: readonly string[],
  sessionHash: string | null,
): Promise<DayStats> {
  const per = perSession(promptIds);
  const statements = [
    db
      .prepare(
        `WITH per AS (${per.sql})
         SELECT total / ${BUCKET_POINTS} AS bucket, COUNT(*) AS n FROM per
         GROUP BY bucket ORDER BY bucket`,
      )
      .bind(...per.binds),
  ];
  if (sessionHash !== null) {
    statements.push(
      db
        .prepare(
          `WITH per AS (${per.sql})
           SELECT total, prompts,
             (SELECT COUNT(*) FROM per other WHERE other.total <= per.total) AS at_or_below
           FROM per WHERE session_hash = ?`,
        )
        .bind(...per.binds, sessionHash),
    );
  }
  const [dist, own] = await db.batch<Record<string, number>>(statements);
  const maxTotal = promptIds.length * MAX_TIER_POINTS;
  const distribution = (dist?.results ?? []).map((r) => {
    const minPoints = Number(r.bucket) * BUCKET_POINTS;
    return {
      minPoints,
      maxPoints: Math.max(
        minPoints,
        Math.min(minPoints + BUCKET_POINTS - 1, maxTotal),
      ),
      count: Number(r.n),
    };
  });
  const row = own?.results[0];
  return {
    players: distribution.reduce((sum, b) => sum + b.count, 0),
    distribution,
    caller: row
      ? {
          total: Number(row.total),
          prompts: Number(row.prompts),
          atOrBelow: Number(row.at_or_below),
        }
      : null,
  };
}

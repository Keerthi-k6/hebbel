/**
 * P2-08: the scheduled retention job (D-029, go-live step 12). One batch deletes rows older
 * than the retention window from submissions, locks and reports; answer_counts, score_cache,
 * bank and judge_budget are never touched (ADR-005, ADR-012 Q9). Dates are compared as ISO
 * strings in the format the code writes (Date.toISOString), so a plain `<` on the text is the
 * window. The job logs counts only: no ids, no answers, no session hashes (ADR-012).
 */

import { type ApiEnv, readConfig } from "./env";
import { productionConfigProblems } from "./prodguard";

export interface RetentionCounts {
  submissions: number;
  locks: number;
  reports: number;
}

const DAY_MS = 86_400_000;

/**
 * Deletes rows with created_at older than `retentionDays` before `now` from the three tables
 * in one batch and returns how many rows each statement deleted.
 */
export async function runRetention(
  db: D1Database,
  now: Date,
  retentionDays: number,
): Promise<RetentionCounts> {
  const cutoff = new Date(now.getTime() - retentionDays * DAY_MS).toISOString();
  const results = await db.batch([
    db.prepare("DELETE FROM submissions WHERE created_at < ?").bind(cutoff),
    db.prepare("DELETE FROM locks WHERE created_at < ?").bind(cutoff),
    db.prepare("DELETE FROM reports WHERE created_at < ?").bind(cutoff),
  ]);
  return {
    submissions: results[0]?.meta.changes ?? 0,
    locks: results[1]?.meta.changes ?? 0,
    reports: results[2]?.meta.changes ?? 0,
  };
}

/**
 * The body of the `scheduled` handler. Skips when the production guard reports problems,
 * logs one JSON line with the three deleted counts on success, and logs a database error by
 * class name only without throwing out of the handler.
 */
export async function scheduledRetention(
  env: ApiEnv,
  now: Date,
): Promise<void> {
  if (productionConfigProblems(env).length > 0) {
    console.log(JSON.stringify({ event: "retention_skipped" }));
    return;
  }
  try {
    const {
      config: { SUBMISSION_RETENTION_DAYS },
    } = readConfig(env);
    const counts = await runRetention(env.DB, now, SUBMISSION_RETENTION_DAYS);
    console.log(JSON.stringify(counts));
  } catch (error) {
    const reason = error instanceof Error ? error.name : "Unknown";
    console.log(JSON.stringify({ event: "retention_error", reason }));
  }
}

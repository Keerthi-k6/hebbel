export type LockStatus = "open" | "scored" | "timeout";

export interface LockRow {
  status: LockStatus;
  noSignalCount: number;
  lastReason: string | null;
  result: unknown;
}

export async function getLock(
  db: D1Database,
  promptId: string,
  sessionHash: string,
): Promise<LockRow | null> {
  const row = await db
    .prepare(
      "SELECT status, no_signal_count, last_reason, result_json FROM locks WHERE prompt_id = ? AND session_hash = ?",
    )
    .bind(promptId, sessionHash)
    .first<{
      status: LockStatus;
      no_signal_count: number;
      last_reason: string | null;
      result_json: string | null;
    }>();
  if (!row) return null;
  let result: unknown = null;
  try {
    result = row.result_json ? JSON.parse(row.result_json) : null;
  } catch {
    result = null;
  }
  return {
    status: row.status,
    noSignalCount: row.no_signal_count,
    lastReason: row.last_reason,
    result,
  };
}

/** Counts a no_signal. Returns the new count, or null when the prompt is no longer open. */
export async function recordNoSignal(
  db: D1Database,
  promptId: string,
  sessionHash: string,
  reason: string,
  at: string,
): Promise<number | null> {
  const row = await db
    .prepare(
      `INSERT INTO locks (prompt_id, session_hash, status, no_signal_count, last_reason, created_at)
       VALUES (?, ?, 'open', 1, ?, ?)
       ON CONFLICT (prompt_id, session_hash)
       DO UPDATE SET no_signal_count = no_signal_count + 1, last_reason = excluded.last_reason
       WHERE locks.status = 'open'
       RETURNING no_signal_count`,
    )
    .bind(promptId, sessionHash, reason, at)
    .first<{ no_signal_count: number }>();
  return row ? row.no_signal_count : null;
}

/** Closes the prompt for this session. True only for the request that won the lock. */
export async function closeLock(
  db: D1Database,
  promptId: string,
  sessionHash: string,
  status: "scored" | "timeout",
  resultJson: string | null,
  at: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `INSERT INTO locks (prompt_id, session_hash, status, no_signal_count, result_json, created_at)
       VALUES (?, ?, ?, 0, ?, ?)
       ON CONFLICT (prompt_id, session_hash)
       DO UPDATE SET status = excluded.status, result_json = excluded.result_json
       WHERE locks.status = 'open'
       RETURNING 1 AS won`,
    )
    .bind(promptId, sessionHash, status, resultJson, at)
    .first<{ won: number }>();
  return row !== null;
}

export async function recordScored(
  db: D1Database,
  args: {
    promptId: string;
    countKey: string;
    shown: boolean;
    norm: string;
    result: string;
    sessionHash: string;
    at: string;
  },
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO answer_counts (prompt_id, norm, sessions, shown) VALUES (?, ?, 1, ?)
         ON CONFLICT (prompt_id, norm) DO UPDATE SET sessions = sessions + 1, shown = MAX(shown, excluded.shown)`,
      )
      .bind(args.promptId, args.countKey, args.shown ? 1 : 0),
    db
      .prepare(
        "INSERT INTO submissions (prompt_id, norm, result, session_hash, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(args.promptId, args.norm, args.result, args.sessionHash, args.at),
  ]);
}

export async function insertReport(
  db: D1Database,
  args: {
    promptId: string;
    norm: string;
    note: string | null;
    sessionHash: string;
    at: string;
  },
): Promise<void> {
  await db
    .prepare(
      "INSERT INTO reports (prompt_id, norm, note, session_hash, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(args.promptId, args.norm, args.note, args.sessionHash, args.at)
    .run();
}

export interface CountRow {
  norm: string;
  sessions: number;
}

export async function getCounts(
  db: D1Database,
  promptId: string,
  topMinUnlisted: number,
  ownKey: string | null,
): Promise<{ total: number; top: CountRow[]; own: number }> {
  const [totalRes, topRes, ownRes] = await db.batch<{
    total?: number;
    norm?: string;
    sessions?: number;
  }>([
    db
      .prepare(
        "SELECT COALESCE(SUM(sessions), 0) AS total FROM answer_counts WHERE prompt_id = ?",
      )
      .bind(promptId),
    db
      .prepare(
        `SELECT norm, sessions FROM answer_counts
         WHERE prompt_id = ? AND shown = 1 AND (norm LIKE 'a:%' OR sessions >= ?)
         ORDER BY sessions DESC, norm ASC LIMIT 3`,
      )
      .bind(promptId, topMinUnlisted),
    db
      .prepare(
        "SELECT sessions FROM answer_counts WHERE prompt_id = ? AND norm = ?",
      )
      .bind(promptId, ownKey ?? ""),
  ]);
  return {
    total: Number(totalRes?.results[0]?.total ?? 0),
    top: (topRes?.results ?? []).map((r) => ({
      norm: String(r.norm),
      sessions: Number(r.sessions),
    })),
    own: Number(ownRes?.results[0]?.sessions ?? 0),
  };
}

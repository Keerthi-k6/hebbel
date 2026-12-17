/**
 * Leagues, members and standings (migration 0002). The only name a league shows is the
 * league-scoped nickname. Standings read verified daily results only and carry no answer,
 * display or prompt field. Races and rule hits come back as values, not exceptions.
 */

import {
  HISTORY_DAYS,
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  type LeagueSummary,
  type StandingsRow,
  TIERS,
  type TierId,
  TierIdSchema,
} from "@hebbel/contracts";
import { rowToResult } from "./results";

const CODE_ATTEMPTS = 5;

/** Uniform draw from the 32-letter alphabet: one byte, low five bits, no modulo bias. */
export function newInviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(INVITE_CODE_LENGTH));
  return Array.from(bytes, (b) => INVITE_CODE_ALPHABET[b & 31]).join("");
}

const newLeagueId = (): string => crypto.randomUUID().replaceAll("-", "");

export type CreateLeagueResult =
  | { status: "created"; league: LeagueSummary }
  | { status: "code_collision" };

/**
 * Makes a league and puts the owner in it as a member, in one batch. A code clash retries with
 * a fresh code. `leagueId` and `inviteCode` are for tests: with a fixed code there is one try.
 */
export async function createLeague(
  db: D1Database,
  args: {
    ownerUserId: string;
    name: string;
    nickname: string;
    at: string;
    leagueId?: string;
    inviteCode?: string;
  },
): Promise<CreateLeagueResult> {
  const attempts = args.inviteCode ? 1 : CODE_ATTEMPTS;
  for (let i = 0; i < attempts; i++) {
    const leagueId = args.leagueId ?? newLeagueId();
    const inviteCode = args.inviteCode ?? newInviteCode();
    const [made] = await db.batch([
      db
        .prepare(
          `INSERT INTO leagues (league_id, name, invite_code, owner_user_id, created_at)
           VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .bind(leagueId, args.name, inviteCode, args.ownerUserId, args.at),
      db
        .prepare(
          `INSERT INTO league_members (league_id, user_id, nickname, role, joined_at)
           SELECT ?, ?, ?, 'owner', ?
           WHERE EXISTS (SELECT 1 FROM leagues WHERE league_id = ? AND invite_code = ? AND owner_user_id = ?)
           ON CONFLICT DO NOTHING`,
        )
        .bind(
          leagueId,
          args.ownerUserId,
          args.nickname,
          args.at,
          leagueId,
          inviteCode,
          args.ownerUserId,
        ),
    ]);
    if ((made?.meta.changes ?? 0) > 0) {
      return {
        status: "created",
        league: {
          leagueId,
          name: args.name,
          inviteCode,
          memberCount: 1,
          role: "owner",
        },
      };
    }
  }
  return { status: "code_collision" };
}

export type JoinLeagueResult =
  | { status: "joined"; league: LeagueSummary }
  | { status: "unknown_code" }
  | { status: "already_member" }
  | { status: "nickname_taken" };

async function summary(
  db: D1Database,
  leagueId: string,
  userId: string,
): Promise<LeagueSummary | null> {
  const row = await db
    .prepare(
      `SELECT l.league_id, l.name, l.invite_code, m.role,
              (SELECT COUNT(*) FROM league_members c WHERE c.league_id = l.league_id) AS member_count
       FROM league_members m JOIN leagues l ON l.league_id = m.league_id
       WHERE m.league_id = ? AND m.user_id = ?`,
    )
    .bind(leagueId, userId)
    .first<SummaryRow>();
  return row ? toSummary(row) : null;
}

interface SummaryRow {
  league_id: string;
  name: string;
  invite_code: string;
  role: "owner" | "member";
  member_count: number;
}

const toSummary = (r: SummaryRow): LeagueSummary => ({
  leagueId: r.league_id,
  name: r.name,
  inviteCode: r.invite_code,
  memberCount: Number(r.member_count),
  role: r.role,
});

/** `code` is the canonical upper-case invite code. Unknown code, existing member and a taken nickname are distinct results. */
export async function joinLeague(
  db: D1Database,
  args: { userId: string; code: string; nickname: string; at: string },
): Promise<JoinLeagueResult> {
  const league = await db
    .prepare("SELECT league_id FROM leagues WHERE invite_code = ?")
    .bind(args.code)
    .first<{ league_id: string }>();
  if (!league) return { status: "unknown_code" };
  const res = await db
    .prepare(
      `INSERT INTO league_members (league_id, user_id, nickname, role, joined_at)
       VALUES (?, ?, ?, 'member', ?) ON CONFLICT DO NOTHING`,
    )
    .bind(league.league_id, args.userId, args.nickname, args.at)
    .run();
  if (res.meta.changes === 0) {
    const member = await db
      .prepare(
        "SELECT 1 AS x FROM league_members WHERE league_id = ? AND user_id = ?",
      )
      .bind(league.league_id, args.userId)
      .first();
    return { status: member ? "already_member" : "nickname_taken" };
  }
  const joined = await summary(db, league.league_id, args.userId);
  // The row was just written, so this only fails if the league vanished in between.
  return joined
    ? { status: "joined", league: joined }
    : { status: "unknown_code" };
}

export type LeaveLeagueResult =
  | { status: "left" }
  | { status: "not_member" }
  /** The owner cannot leave while other members remain. */
  | { status: "owner_must_stay" };

/** The last member leaving removes the league. */
export async function leaveLeague(
  db: D1Database,
  args: { userId: string; leagueId: string },
): Promise<LeaveLeagueResult> {
  const [left] = await db.batch([
    db
      .prepare(
        `DELETE FROM league_members WHERE league_id = ? AND user_id = ?
           AND NOT (role = 'owner' AND (SELECT COUNT(*) FROM league_members WHERE league_id = ?) > 1)`,
      )
      .bind(args.leagueId, args.userId, args.leagueId),
    db
      .prepare(
        `DELETE FROM leagues WHERE league_id = ?
           AND NOT EXISTS (SELECT 1 FROM league_members WHERE league_id = ?)`,
      )
      .bind(args.leagueId, args.leagueId),
  ]);
  if ((left?.meta.changes ?? 0) > 0) return { status: "left" };
  const member = await db
    .prepare(
      "SELECT 1 AS x FROM league_members WHERE league_id = ? AND user_id = ?",
    )
    .bind(args.leagueId, args.userId)
    .first();
  return { status: member ? "owner_must_stay" : "not_member" };
}

/** A user's leagues, oldest membership first, each with its member count. */
export async function listLeagues(
  db: D1Database,
  userId: string,
): Promise<LeagueSummary[]> {
  const res = await db
    .prepare(
      `SELECT l.league_id, l.name, l.invite_code, m.role,
              (SELECT COUNT(*) FROM league_members c WHERE c.league_id = l.league_id) AS member_count
       FROM league_members m JOIN leagues l ON l.league_id = m.league_id
       WHERE m.user_id = ? ORDER BY m.joined_at, l.league_id`,
    )
    .bind(userId)
    .all<SummaryRow>();
  return (res.results ?? []).map(toSummary);
}

const DAY_MS = 86_400_000;
const dayMs = (dayId: string): number => Date.parse(`${dayId}T00:00:00Z`);
const toDayId = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const addDays = (dayId: string, n: number): string =>
  toDayId(dayMs(dayId) + n * DAY_MS);

/** Monday to Sunday, UTC, around `dayId`. A proposed default: P2-60 owns the week rule. */
export function weekOf(dayId: string): { from: string; to: string } {
  const sinceMonday = (new Date(dayMs(dayId)).getUTCDay() + 6) % 7;
  const from = addDays(dayId, -sinceMonday);
  return { from, to: addDays(from, 6) };
}

/**
 * Consecutive played days counted back from `anchor`. When the anchor day itself is not played
 * yet, the count starts from the day before, so an open day does not break a running streak.
 */
export function streakAt(played: ReadonlySet<string>, anchor: string): number {
  let day = played.has(anchor) ? anchor : addDays(anchor, -1);
  let n = 0;
  while (played.has(day) && n < HISTORY_DAYS) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}

interface MemberResultRow {
  user_id: string;
  nickname: string;
  day_id: string | null;
  tiers: string | null;
  points: number | null;
}

// Standings read, member side. League members by the primary key, then each member's verified
// results over the day range by daily_results_user_day.
export const STANDINGS_SQL = `SELECT m.user_id, m.nickname, r.day_id, r.tiers, r.points
   FROM league_members m
   LEFT JOIN daily_results r
     ON r.user_id = m.user_id AND r.verified = 1 AND r.day_id BETWEEN ? AND ?
   WHERE m.league_id = ?`;

// Streak read. The same index, over the year before the anchor day.
export const STREAK_SQL = `SELECT r.user_id, r.day_id
   FROM league_members m
   JOIN daily_results r ON r.user_id = m.user_id
   WHERE m.league_id = ? AND r.verified = 1 AND r.day_id BETWEEN ? AND ?`;

const better = (a: TierId, b: TierId): TierId =>
  TIERS[a].index >= TIERS[b].index ? a : b;

/**
 * Standings over verified results from `fromDay` to `toDay`, one row per member (members who
 * did not play get zero points and played = false), best points first, then nickname. Streak
 * counts back from `anchorDay`. Returns null when `callerUserId` is not in the league.
 * Unverified rows are never read.
 */
export async function standings(
  db: D1Database,
  args: {
    leagueId: string;
    callerUserId: string;
    fromDay: string;
    toDay: string;
    anchorDay: string;
  },
): Promise<StandingsRow[] | null> {
  const member = await db
    .prepare(
      "SELECT 1 AS x FROM league_members WHERE league_id = ? AND user_id = ?",
    )
    .bind(args.leagueId, args.callerUserId)
    .first();
  if (!member) return null;
  const [windowRes, streakRes] = await db.batch<
    MemberResultRow & { user_id: string; day_id: string | null }
  >([
    db.prepare(STANDINGS_SQL).bind(args.fromDay, args.toDay, args.leagueId),
    db
      .prepare(STREAK_SQL)
      .bind(
        args.leagueId,
        addDays(args.anchorDay, -HISTORY_DAYS),
        args.anchorDay,
      ),
  ]);
  const days = new Map<string, Set<string>>();
  for (const r of streakRes?.results ?? []) {
    if (r.day_id === null) continue;
    const set = days.get(r.user_id) ?? new Set<string>();
    set.add(r.day_id);
    days.set(r.user_id, set);
  }
  const byUser = new Map<
    string,
    { nickname: string; points: number; best: TierId | null; played: boolean }
  >();
  for (const r of windowRes?.results ?? []) {
    let acc = byUser.get(r.user_id);
    if (!acc) {
      acc = { nickname: r.nickname, points: 0, best: null, played: false };
      byUser.set(r.user_id, acc);
    }
    if (r.day_id === null || r.tiers === null || r.points === null) continue;
    const parsed = rowToResult({
      day_id: r.day_id,
      tiers: r.tiers,
      points: r.points,
      verified: 1,
    });
    if (!parsed) continue;
    acc.played = true;
    acc.points += parsed.points;
    for (const t of parsed.tiers) {
      const tier = TierIdSchema.parse(t);
      acc.best = acc.best ? better(acc.best, tier) : tier;
    }
  }
  const rows: StandingsRow[] = [];
  for (const [userId, acc] of byUser) {
    rows.push({
      nickname: acc.nickname,
      points: acc.points,
      streak: streakAt(days.get(userId) ?? new Set(), args.anchorDay),
      bestTier: acc.best,
      played: acc.played,
      isYou: userId === args.callerUserId,
    });
  }
  rows.sort(
    (a, b) => b.points - a.points || a.nickname.localeCompare(b.nickname),
  );
  return rows;
}

export const dailyStandings = (
  db: D1Database,
  args: { leagueId: string; callerUserId: string; dayId: string },
): Promise<StandingsRow[] | null> =>
  standings(db, {
    leagueId: args.leagueId,
    callerUserId: args.callerUserId,
    fromDay: args.dayId,
    toDay: args.dayId,
    anchorDay: args.dayId,
  });

/** The Monday-to-Sunday week (UTC) that holds `dayId`. The streak counts back from `dayId`. */
export const weeklyStandings = (
  db: D1Database,
  args: { leagueId: string; callerUserId: string; dayId: string },
): Promise<StandingsRow[] | null> => {
  const week = weekOf(args.dayId);
  return standings(db, {
    leagueId: args.leagueId,
    callerUserId: args.callerUserId,
    fromDay: week.from,
    toDay: week.to,
    anchorDay: args.dayId,
  });
};

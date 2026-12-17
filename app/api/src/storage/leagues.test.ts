import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
  InviteCodeSchema,
  StandingsRowSchema,
  type TierId,
} from "@hebbel/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openDb, statements, type TestDb } from "../testkit";
import {
  createLeague,
  dailyStandings,
  joinLeague,
  leaveLeague,
  listLeagues,
  newInviteCode,
  STANDINGS_SQL,
  STREAK_SQL,
  streakAt,
  weeklyStandings,
  weekOf,
} from "./leagues";
import { recordResult } from "./results";

const MIGRATION_2 = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "migrations",
    "0002_accounts.sql",
  ),
  "utf8",
);

const AT = "2026-12-01T10:00:00.000Z";
const AT2 = "2026-12-01T10:00:05.000Z";
const AT3 = "2026-12-01T10:00:09.000Z";

let kit: TestDb;
beforeAll(async () => {
  kit = await openDb();
  await kit.db.batch(statements(MIGRATION_2).map((s) => kit.db.prepare(s)));
});
afterAll(async () => {
  await kit.dispose();
});
beforeEach(async () => {
  await kit.db.batch([
    kit.db.prepare("DELETE FROM daily_results"),
    kit.db.prepare("DELETE FROM league_members"),
    kit.db.prepare("DELETE FROM leagues"),
    kit.db.prepare("DELETE FROM users"),
    ...["u1", "u2", "u3", "u4"].map((u) =>
      kit.db
        .prepare("INSERT INTO users (user_id, created_at) VALUES (?, ?)")
        .bind(u, AT),
    ),
  ]);
});

const make = async (owner = "u1", name = "Friends", nickname = "one") => {
  const r = await createLeague(kit.db, {
    ownerUserId: owner,
    name,
    nickname,
    at: AT,
  });
  if (r.status !== "created") throw new Error("setup");
  return r.league;
};

const play = (
  user: string,
  dayId: string,
  tier: TierId,
  verified = true,
  points = 0,
) =>
  recordResult(
    kit.db,
    user,
    {
      dayId,
      tiers: Array(7).fill(tier) as TierId[],
      points: points || 10,
      verified,
    },
    AT,
  );

describe("invite codes", () => {
  it("draws the right length from the contract alphabet, and the contract accepts it", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const c = newInviteCode();
      expect(c).toHaveLength(INVITE_CODE_LENGTH);
      for (const ch of c) expect(INVITE_CODE_ALPHABET).toContain(ch);
      expect(InviteCodeSchema.safeParse(c).success).toBe(true);
      seen.add(c);
    }
    expect(seen.size).toBe(200);
  });
});

describe("create, join and leave", () => {
  it("creates a league with the owner as a member in the same batch", async () => {
    const lg = await make();
    expect(lg).toMatchObject({
      name: "Friends",
      memberCount: 1,
      role: "owner",
    });
    expect(await listLeagues(kit.db, "u1")).toEqual([lg]);
    expect(await listLeagues(kit.db, "u2")).toEqual([]);
  });

  it("joins by invite code and counts members", async () => {
    const lg = await make();
    const r = await joinLeague(kit.db, {
      userId: "u2",
      code: lg.inviteCode,
      nickname: "two",
      at: AT2,
    });
    expect(r).toEqual({
      status: "joined",
      league: { ...lg, memberCount: 2, role: "member" },
    });
    expect((await listLeagues(kit.db, "u1"))[0]?.memberCount).toBe(2);
  });

  it("reports an unknown invite code as a value", async () => {
    await make();
    expect(
      await joinLeague(kit.db, {
        userId: "u2",
        code: "0000000000",
        nickname: "two",
        at: AT2,
      }),
    ).toEqual({ status: "unknown_code" });
  });

  it("keeps nicknames unique in a league, ignoring ASCII case, and allows the same one in another", async () => {
    const lg = await make("u1", "A", "Ada");
    expect(
      await joinLeague(kit.db, {
        userId: "u2",
        code: lg.inviteCode,
        nickname: "ada",
        at: AT2,
      }),
    ).toEqual({ status: "nickname_taken" });
    expect(await listLeagues(kit.db, "u2")).toEqual([]);
    const other = await make("u2", "B", "Ada");
    expect(other.memberCount).toBe(1);
  });

  it("tells an existing member apart from a taken nickname", async () => {
    const lg = await make();
    expect(
      await joinLeague(kit.db, {
        userId: "u1",
        code: lg.inviteCode,
        nickname: "another",
        at: AT2,
      }),
    ).toEqual({ status: "already_member" });
    expect((await listLeagues(kit.db, "u1"))[0]?.memberCount).toBe(1);
  });

  it("retries a code clash with a new code, and reports a clash it cannot fix", async () => {
    const first = await make();
    const clash = await createLeague(kit.db, {
      ownerUserId: "u2",
      name: "Second",
      nickname: "two",
      at: AT2,
      inviteCode: first.inviteCode,
    });
    expect(clash).toEqual({ status: "code_collision" });
    expect(await listLeagues(kit.db, "u2")).toEqual([]);
    expect(
      (await kit.db.prepare("SELECT * FROM leagues").all()).results,
    ).toHaveLength(1);
  });

  it("lets a member leave, keeps the owner in while others remain, and removes an emptied league", async () => {
    const lg = await make();
    await joinLeague(kit.db, {
      userId: "u2",
      code: lg.inviteCode,
      nickname: "two",
      at: AT2,
    });
    expect(
      await leaveLeague(kit.db, { userId: "u1", leagueId: lg.leagueId }),
    ).toEqual({ status: "owner_must_stay" });
    expect(
      await leaveLeague(kit.db, { userId: "u3", leagueId: lg.leagueId }),
    ).toEqual({ status: "not_member" });
    expect(
      await leaveLeague(kit.db, { userId: "u2", leagueId: lg.leagueId }),
    ).toEqual({ status: "left" });
    expect(
      await leaveLeague(kit.db, { userId: "u2", leagueId: lg.leagueId }),
    ).toEqual({ status: "not_member" });
    expect(
      await leaveLeague(kit.db, { userId: "u1", leagueId: lg.leagueId }),
    ).toEqual({ status: "left" });
    expect(
      (await kit.db.prepare("SELECT * FROM leagues").all()).results,
    ).toEqual([]);
    expect(
      await leaveLeague(kit.db, { userId: "u1", leagueId: "nope" }),
    ).toEqual({ status: "not_member" });
  });
});

describe("standings", () => {
  const setup = async () => {
    const lg = await make("u1", "Friends", "one");
    await joinLeague(kit.db, {
      userId: "u2",
      code: lg.inviteCode,
      nickname: "two",
      at: AT2,
    });
    await joinLeague(kit.db, {
      userId: "u3",
      code: lg.inviteCode,
      nickname: "three",
      at: AT3,
    });
    return lg;
  };

  it("ranks members for a day with points, streak, best tier and the caller flag", async () => {
    const lg = await setup();
    await play("u1", "2026-12-02", "fine", true, 100);
    await play("u1", "2026-12-03", "baseline", true, 60);
    await play("u2", "2026-12-03", "frontier", true, 300);
    const rows = await dailyStandings(kit.db, {
      leagueId: lg.leagueId,
      callerUserId: "u1",
      dayId: "2026-12-03",
    });
    expect(rows).toEqual([
      {
        nickname: "two",
        points: 300,
        streak: 1,
        bestTier: "frontier",
        played: true,
        isYou: false,
      },
      {
        nickname: "one",
        points: 60,
        streak: 2,
        bestTier: "baseline",
        played: true,
        isYou: true,
      },
      {
        nickname: "three",
        points: 0,
        streak: 0,
        bestTier: null,
        played: false,
        isYou: false,
      },
    ]);
  });

  it("sums a week (Monday to Sunday), and keeps rows free of answer, display and prompt fields", async () => {
    const lg = await setup();
    // 2026-12-07 is a Monday.
    await play("u1", "2026-12-06", "frontier", true, 999); // previous Sunday, outside
    await play("u1", "2026-12-07", "slop", true, 10);
    await play("u1", "2026-12-09", "fine", true, 40);
    await play("u2", "2026-12-13", "emergent", true, 70); // Sunday, inside
    await play("u2", "2026-12-14", "frontier", true, 999); // next Monday, outside
    const rows = await weeklyStandings(kit.db, {
      leagueId: lg.leagueId,
      callerUserId: "u2",
      dayId: "2026-12-09",
    });
    expect(rows?.map((r) => [r.nickname, r.points, r.bestTier])).toEqual([
      ["two", 70, "emergent"],
      ["one", 50, "fine"],
      ["three", 0, null],
    ]);
    for (const r of rows ?? []) {
      expect(StandingsRowSchema.safeParse(r).success).toBe(true);
      expect(Object.keys(r).sort()).toEqual([
        "bestTier",
        "isYou",
        "nickname",
        "played",
        "points",
        "streak",
      ]);
    }
    expect(rows?.find((r) => r.isYou)?.nickname).toBe("two");
  });

  it("never lets an unverified imported result into standings", async () => {
    const lg = await setup();
    await play("u1", "2026-12-03", "frontier", false, 5000);
    await play("u1", "2026-12-02", "frontier", false, 5000);
    await play("u2", "2026-12-03", "slop", true, 10);
    const day = await dailyStandings(kit.db, {
      leagueId: lg.leagueId,
      callerUserId: "u1",
      dayId: "2026-12-03",
    });
    const one = day?.find((r) => r.nickname === "one");
    expect(one).toMatchObject({
      points: 0,
      played: false,
      bestTier: null,
      streak: 0,
    });
    expect(day?.[0]?.nickname).toBe("two");
    const week = await weeklyStandings(kit.db, {
      leagueId: lg.leagueId,
      callerUserId: "u1",
      dayId: "2026-12-03",
    });
    expect(week?.find((r) => r.nickname === "one")?.points).toBe(0);
  });

  it("returns null for a caller who is not in the league", async () => {
    const lg = await setup();
    expect(
      await dailyStandings(kit.db, {
        leagueId: lg.leagueId,
        callerUserId: "u4",
        dayId: "2026-12-03",
      }),
    ).toBeNull();
    expect(
      await dailyStandings(kit.db, {
        leagueId: "nope",
        callerUserId: "u1",
        dayId: "2026-12-03",
      }),
    ).toBeNull();
  });

  it("uses indexes for both reads, not a full scan", async () => {
    const plan = async (sql: string, ...b: unknown[]) =>
      (
        await kit.db
          .prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .bind(...b)
          .all<{ detail: string }>()
      ).results
        .map((r) => r.detail)
        .join("\n");
    const standingsPlan = await plan(
      STANDINGS_SQL,
      "2026-12-01",
      "2026-12-07",
      "l",
    );
    expect(standingsPlan).toMatch(/SEARCH m USING (COVERING )?INDEX/);
    expect(standingsPlan).toMatch(
      /SEARCH r USING (COVERING )?INDEX daily_results_user_day/,
    );
    expect(standingsPlan).not.toMatch(/SCAN/);
    const streakPlan = await plan(STREAK_SQL, "l", "2026-01-01", "2026-12-07");
    expect(streakPlan).toMatch(/SEARCH m USING (COVERING )?INDEX/);
    expect(streakPlan).toMatch(
      /SEARCH r USING (COVERING )?INDEX daily_results_user_day/,
    );
    expect(streakPlan).not.toMatch(/SCAN/);
  });
});

describe("week and streak rules", () => {
  it("weeks run Monday to Sunday in UTC", () => {
    expect(weekOf("2026-12-09")).toEqual({
      from: "2026-12-07",
      to: "2026-12-13",
    });
    expect(weekOf("2026-12-07")).toEqual({
      from: "2026-12-07",
      to: "2026-12-13",
    });
    expect(weekOf("2026-12-13")).toEqual({
      from: "2026-12-07",
      to: "2026-12-13",
    });
    expect(weekOf("2027-01-01")).toEqual({
      from: "2026-12-28",
      to: "2027-01-03",
    });
  });

  it("counts back from the anchor, and an unplayed anchor day does not break a running streak", () => {
    const played = new Set(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(streakAt(played, "2026-12-03")).toBe(3);
    expect(streakAt(played, "2026-12-04")).toBe(3);
    expect(streakAt(played, "2026-12-05")).toBe(0);
    expect(streakAt(new Set(), "2026-12-05")).toBe(0);
    expect(streakAt(new Set(["2026-12-03", "2026-12-01"]), "2026-12-03")).toBe(
      1,
    );
  });
});

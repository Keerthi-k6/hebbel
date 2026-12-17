import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openDb, statements, type TestDb } from "../testkit";
import {
  addIdentity,
  createUserWithIdentity,
  deleteUser,
  findUserByIdentity,
  getPlayerState,
  getUser,
  listMethods,
  MAX_STATE_BYTES,
  putPlayerState,
} from "./accounts";
import { createLeague, joinLeague, listLeagues } from "./leagues";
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
const NEW_TABLES = [
  "daily_results",
  "identities",
  "league_members",
  "leagues",
  "player_state",
  "users",
];
const OLD_TABLES = [
  "answer_counts",
  "answers",
  "bank",
  "days",
  "judge_budget",
  "locks",
  "prompts",
  "reports",
  "score_cache",
  "submissions",
];

const applyAccounts = (db: D1Database) =>
  db.batch(statements(MIGRATION_2).map((s) => db.prepare(s)));
const tableNames = async (db: D1Database): Promise<string[]> =>
  (
    await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name",
      )
      .all<{ name: string }>()
  ).results.map((r) => r.name);

const AT = "2026-12-01T10:00:00.000Z";
const AT2 = "2026-12-01T10:00:05.000Z";
const AT3 = "2026-12-01T10:00:09.000Z";
const SESSION = "123e4567-e89b-42d3-a456-426614174000";

const state = (over: Record<string, unknown> = {}) => ({
  version: 1,
  sessionId: SESSION,
  createdAt: "2026-12-01T09:00:00Z",
  history: [
    {
      dayId: "2026-12-01",
      tiers: [
        "fine",
        "hall",
        "slop",
        "baseline",
        "emergent",
        "frontier",
        "fine",
      ],
      timedOut: [false, true, false, false, false, false, false],
      points: 190,
    },
  ],
  totals: { pointsAllTime: 190, epochs: 1, stage: 1 },
  streak: { current: 1, best: 1, lastDayId: "2026-12-01" },
  settings: {
    renderer: "auto",
    fastMode: false,
    reduceEffects: false,
    waitForContinue: false,
    sound: true,
  },
  ...over,
});

let kit: TestDb;
beforeAll(async () => {
  kit = await openDb();
  await applyAccounts(kit.db);
});
afterAll(async () => {
  await kit.dispose();
});
beforeEach(async () => {
  await kit.db.batch(
    [
      "daily_results",
      "league_members",
      "leagues",
      "player_state",
      "identities",
      "users",
    ].map((t) => kit.db.prepare(`DELETE FROM ${t}`)),
  );
});

const makeUser = async (subject: string, userId = `u-${subject}`) => {
  const r = await createUserWithIdentity(kit.db, {
    provider: "github",
    subject,
    at: AT,
    userId,
  });
  expect(r.status).toBe("created");
  return userId;
};

describe("migration 0002", () => {
  it("adds exactly six tables and leaves the old ones as they were, with seeded rows", async () => {
    const fresh = await openDb();
    try {
      expect(await tableNames(fresh.db)).toEqual(OLD_TABLES);
      await fresh.db.batch([
        fresh.db.prepare(
          "INSERT INTO days (day_id, status, content_version) VALUES ('2026-12-01', 'published', 'v1')",
        ),
        fresh.db.prepare(
          "INSERT INTO locks (prompt_id, session_hash, status, created_at) VALUES ('p', 'h', 'scored', 't')",
        ),
        fresh.db.prepare(
          "INSERT INTO answer_counts (prompt_id, norm, sessions, shown) VALUES ('p', 'a:x', 4, 1)",
        ),
      ]);
      const oldSql = () =>
        fresh.db
          .prepare(
            "SELECT name, sql FROM sqlite_master WHERE name IN (SELECT value FROM json_each(?)) ORDER BY name",
          )
          .bind(JSON.stringify(OLD_TABLES))
          .all();
      const before = await oldSql();
      await applyAccounts(fresh.db);
      expect(await tableNames(fresh.db)).toEqual(
        [...OLD_TABLES, ...NEW_TABLES].sort(),
      );
      expect((await oldSql()).results).toEqual(before.results);
      expect(await fresh.db.prepare("SELECT * FROM days").all()).toMatchObject({
        results: [{ day_id: "2026-12-01" }],
      });
      expect(
        (await fresh.db.prepare("SELECT * FROM locks").all()).results,
      ).toHaveLength(1);
      expect(
        await fresh.db
          .prepare("SELECT sessions FROM answer_counts WHERE norm = 'a:x'")
          .first(),
      ).toEqual({ sessions: 4 });
    } finally {
      await fresh.dispose();
    }
  });

  it("fails a second apply instead of changing anything (not idempotent by design)", async () => {
    await expect(applyAccounts(kit.db)).rejects.toThrow();
  });

  it("has no column that could hold an answer, a normalised answer, a display string or text (ADR-012)", async () => {
    const cols: { tbl: string; col: string }[] = [];
    for (const tbl of NEW_TABLES) {
      const res = await kit.db
        .prepare(`PRAGMA table_info(${tbl})`)
        .all<{ name: string }>();
      for (const c of res.results) cols.push({ tbl, col: c.name });
    }
    expect(cols.length).toBeGreaterThan(20);
    const bad = cols.filter((c) => /answer|norm|display|text/i.test(c.col));
    expect(bad).toEqual([]);
  });

  it("enforces its CHECK constraints", async () => {
    await makeUser("a");
    const run = (sql: string, ...b: unknown[]) =>
      kit.db
        .prepare(sql)
        .bind(...b)
        .run();
    await expect(
      run(
        "INSERT INTO identities (provider, subject, user_id, created_at) VALUES ('myspace', 's', 'u-a', 't')",
      ),
    ).rejects.toThrow(/CHECK/i);
    await run(
      "INSERT INTO leagues (league_id, name, invite_code, owner_user_id, created_at) VALUES ('l', 'n', 'C', 'u-a', 't')",
    );
    await expect(
      run(
        "INSERT INTO league_members (league_id, user_id, nickname, role, joined_at) VALUES ('l', 'u-a', 'a', 'admin', 't')",
      ),
    ).rejects.toThrow(/CHECK/i);
    const tiers = "fine,fine,fine,fine,fine,fine,fine";
    await expect(
      run(
        "INSERT INTO daily_results (day_id, user_id, tiers, points, verified, created_at) VALUES ('2026-12-01', 'u-a', ?, 1, 2, 't')",
        tiers,
      ),
    ).rejects.toThrow(/CHECK/i);
    await expect(
      run(
        "INSERT INTO daily_results (day_id, user_id, tiers, points, verified, created_at) VALUES ('2026-12-01', 'u-a', ?, -1, 1, 't')",
        tiers,
      ),
    ).rejects.toThrow(/CHECK/i);
    await expect(
      run(
        "INSERT INTO daily_results (day_id, user_id, tiers, points, verified, created_at) VALUES ('2026-12-01', 'u-a', 'fine,fine', 1, 1, 't')",
      ),
    ).rejects.toThrow(/CHECK/i);
  });

  it("enforces foreign keys, so a row cannot point at a missing user", async () => {
    await expect(
      kit.db
        .prepare(
          "INSERT INTO player_state (user_id, state_json, updated_at) VALUES ('nobody', '{}', 't')",
        )
        .run(),
    ).rejects.toThrow(/FOREIGN KEY/i);
  });
});

describe("users and identities", () => {
  it("creates a user with an identity and finds it again", async () => {
    const r = await createUserWithIdentity(kit.db, {
      provider: "google",
      subject: "sub-1",
      at: AT,
    });
    expect(r.status).toBe("created");
    if (r.status !== "created") return;
    expect(r.user.userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await findUserByIdentity(kit.db, "google", "sub-1")).toEqual(r.user);
    expect(await getUser(kit.db, r.user.userId)).toEqual(r.user);
    expect(await findUserByIdentity(kit.db, "github", "sub-1")).toBeNull();
    expect(await getUser(kit.db, "nope")).toBeNull();
  });

  it("refuses a duplicate identity and leaves no stray user", async () => {
    await createUserWithIdentity(kit.db, {
      provider: "google",
      subject: "dup",
      at: AT,
      userId: "u1",
    });
    const again = await createUserWithIdentity(kit.db, {
      provider: "google",
      subject: "dup",
      at: AT2,
      userId: "u2",
    });
    expect(again).toEqual({ status: "duplicate_identity" });
    expect(await getUser(kit.db, "u2")).toBeNull();
    expect(
      (await kit.db.prepare("SELECT * FROM users").all()).results,
    ).toHaveLength(1);
  });

  it("adds identities, lists methods, and reports duplicates and unknown users", async () => {
    const u = await makeUser("a");
    const other = await makeUser("b");
    expect(
      await addIdentity(kit.db, {
        userId: u,
        provider: "email",
        subject: "e-1",
        at: AT2,
      }),
    ).toEqual({ status: "added" });
    expect(await listMethods(kit.db, u)).toEqual(["github", "email"]);
    expect(
      await addIdentity(kit.db, {
        userId: u,
        provider: "email",
        subject: "e-1",
        at: AT3,
      }),
    ).toEqual({ status: "duplicate_identity", sameUser: true });
    expect(
      await addIdentity(kit.db, {
        userId: other,
        provider: "email",
        subject: "e-1",
        at: AT3,
      }),
    ).toEqual({ status: "duplicate_identity", sameUser: false });
    expect(
      await addIdentity(kit.db, {
        userId: "ghost",
        provider: "google",
        subject: "g-1",
        at: AT3,
      }),
    ).toEqual({ status: "unknown_user" });
    expect(await listMethods(kit.db, "ghost")).toEqual([]);
  });
});

describe("server player state", () => {
  it("saves a first copy and reads it back", async () => {
    const u = await makeUser("a");
    expect(await getPlayerState(kit.db, u)).toBeNull();
    const r = await putPlayerState(kit.db, {
      userId: u,
      state: state(),
      baseUpdatedAt: null,
      at: AT,
    });
    expect(r).toEqual({ status: "saved", updatedAt: AT });
    const got = await getPlayerState(kit.db, u);
    expect(got?.updatedAt).toBe(AT);
    expect(got?.state.history).toHaveLength(1);
  });

  it("accepts a write based on the current copy and returns a conflict for a stale base", async () => {
    const u = await makeUser("a");
    await putPlayerState(kit.db, {
      userId: u,
      state: state(),
      baseUpdatedAt: null,
      at: AT,
    });
    const second = await putPlayerState(kit.db, {
      userId: u,
      state: state({ totals: { pointsAllTime: 500, epochs: 2, stage: 1 } }),
      baseUpdatedAt: AT,
      at: AT2,
    });
    expect(second).toEqual({ status: "saved", updatedAt: AT2 });
    // A device that still holds the first copy tries to save.
    const stale = await putPlayerState(kit.db, {
      userId: u,
      state: state({ totals: { pointsAllTime: 1, epochs: 0, stage: 0 } }),
      baseUpdatedAt: AT,
      at: AT3,
    });
    expect(stale).toEqual({ status: "conflict", updatedAt: AT2 });
    expect((await getPlayerState(kit.db, u))?.state.totals.pointsAllTime).toBe(
      500,
    );
    // A first save (null base) cannot overwrite an existing copy either.
    const firstAgain = await putPlayerState(kit.db, {
      userId: u,
      state: state(),
      baseUpdatedAt: null,
      at: AT3,
    });
    expect(firstAgain).toEqual({ status: "conflict", updatedAt: AT2 });
  });

  it("treats a write with an unchanged timestamp as a conflict, so the token always moves", async () => {
    const u = await makeUser("a");
    await putPlayerState(kit.db, {
      userId: u,
      state: state(),
      baseUpdatedAt: null,
      at: AT,
    });
    const r = await putPlayerState(kit.db, {
      userId: u,
      state: state(),
      baseUpdatedAt: AT,
      at: AT,
    });
    expect(r).toEqual({ status: "conflict", updatedAt: AT });
  });

  it("rejects a state that breaks the contract, and one over the size bound", async () => {
    const u = await makeUser("a");
    expect(
      await putPlayerState(kit.db, {
        userId: u,
        state: state({ version: 2 }),
        baseUpdatedAt: null,
        at: AT,
      }),
    ).toEqual({ status: "invalid" });
    expect(
      await putPlayerState(kit.db, {
        userId: u,
        state: { ...state(), extra: "field" },
        baseUpdatedAt: null,
        at: AT,
      }),
    ).toEqual({ status: "invalid" });
    const big = "A".repeat(MAX_STATE_BYTES);
    const cache = {
      rulesVersion: "r1",
      topology: [7, 10, 3],
      edgeWeightsQ: big,
      neuronLevelsQ: "AAEC",
      loss: 0.9,
    };
    expect(
      await putPlayerState(kit.db, {
        userId: u,
        state: state({ cache }),
        baseUpdatedAt: null,
        at: AT,
      }),
    ).toEqual({ status: "too_large" });
    expect(await getPlayerState(kit.db, u)).toBeNull();
  });

  it("does not store the round in progress, which carries an answer display string", async () => {
    const u = await makeUser("a");
    const today = {
      dayId: "2026-12-02",
      results: [
        { tier: "fine", display: "Some Accepted Answer", points: 45 },
        null,
        null,
        null,
        null,
        null,
        null,
      ],
      currentPosition: 2,
    };
    const r = await putPlayerState(kit.db, {
      userId: u,
      state: state({ today }),
      baseUpdatedAt: null,
      at: AT,
    });
    expect(r.status).toBe("saved");
    const raw = await kit.db
      .prepare("SELECT state_json FROM player_state WHERE user_id = ?")
      .bind(u)
      .first<{ state_json: string }>();
    expect(raw?.state_json).not.toContain("Some Accepted Answer");
    expect((await getPlayerState(kit.db, u))?.state.today).toBeUndefined();
  });

  it("reads a corrupt stored state as null and never throws", async () => {
    const u = await makeUser("a");
    const put = (json: string) =>
      kit.db
        .prepare(
          "INSERT INTO player_state (user_id, state_json, updated_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET state_json = excluded.state_json",
        )
        .bind(u, json, AT)
        .run();
    await put("{not json");
    expect(await getPlayerState(kit.db, u)).toBeNull();
    await put(JSON.stringify({ version: 1 }));
    expect(await getPlayerState(kit.db, u)).toBeNull();
  });

  it("throws for an unknown user because the foreign key refuses the row", async () => {
    await expect(
      putPlayerState(kit.db, {
        userId: "ghost",
        state: state(),
        baseUpdatedAt: null,
        at: AT,
      }),
    ).rejects.toThrow(/FOREIGN KEY/i);
  });
});

describe("deleteUser", () => {
  const tiers = [
    "fine",
    "fine",
    "fine",
    "fine",
    "fine",
    "fine",
    "fine",
  ] as const;

  it("removes the user and everything tied to them, and keeps other people's rows", async () => {
    const a = await makeUser("a");
    const b = await makeUser("b");
    await addIdentity(kit.db, {
      userId: a,
      provider: "email",
      subject: "e",
      at: AT,
    });
    await putPlayerState(kit.db, {
      userId: a,
      state: state(),
      baseUpdatedAt: null,
      at: AT,
    });
    for (const u of [a, b]) {
      await recordResult(
        kit.db,
        u,
        { dayId: "2026-12-01", tiers: [...tiers], points: 315, verified: true },
        AT,
      );
    }
    const lg = await createLeague(kit.db, {
      ownerUserId: b,
      name: "L",
      nickname: "bee",
      at: AT,
    });
    if (lg.status !== "created") throw new Error("setup");
    await joinLeague(kit.db, {
      userId: a,
      code: lg.league.inviteCode,
      nickname: "ay",
      at: AT2,
    });

    expect(await deleteUser(kit.db, a)).toBe(true);

    const count = async (t: string, col = "user_id") =>
      (
        await kit.db
          .prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE ${col} = ?`)
          .bind(a)
          .first<{ n: number }>()
      )?.n;
    for (const t of [
      "users",
      "identities",
      "player_state",
      "daily_results",
      "league_members",
    ]) {
      expect(await count(t), t).toBe(0);
    }
    expect(await getUser(kit.db, b)).not.toBeNull();
    expect(await listMethods(kit.db, b)).toEqual(["github"]);
    expect((await listLeagues(kit.db, b))[0]?.memberCount).toBe(1);
    expect(
      (await kit.db.prepare("SELECT * FROM daily_results").all()).results,
    ).toHaveLength(1);
  });

  it("hands a league to the longest-standing member, and removes one nobody else is in", async () => {
    const owner = await makeUser("o");
    const m1 = await makeUser("m1");
    const m2 = await makeUser("m2");
    const shared = await createLeague(kit.db, {
      ownerUserId: owner,
      name: "Shared",
      nickname: "own",
      at: AT,
    });
    const solo = await createLeague(kit.db, {
      ownerUserId: owner,
      name: "Solo",
      nickname: "own",
      at: AT,
    });
    if (shared.status !== "created" || solo.status !== "created")
      throw new Error("setup");
    await joinLeague(kit.db, {
      userId: m2,
      code: shared.league.inviteCode,
      nickname: "two",
      at: AT3,
    });
    await joinLeague(kit.db, {
      userId: m1,
      code: shared.league.inviteCode,
      nickname: "one",
      at: AT2,
    });

    expect(await deleteUser(kit.db, owner)).toBe(true);

    const row = await kit.db
      .prepare("SELECT owner_user_id FROM leagues WHERE league_id = ?")
      .bind(shared.league.leagueId)
      .first<{ owner_user_id: string }>();
    expect(row?.owner_user_id).toBe(m1);
    expect((await listLeagues(kit.db, m1))[0]?.role).toBe("owner");
    expect((await listLeagues(kit.db, m2))[0]?.role).toBe("member");
    expect(
      await kit.db
        .prepare("SELECT 1 AS x FROM leagues WHERE league_id = ?")
        .bind(solo.league.leagueId)
        .first(),
    ).toBeNull();
  });

  it("returns false for an unknown user and changes nothing", async () => {
    const a = await makeUser("a");
    expect(await deleteUser(kit.db, "ghost")).toBe(false);
    expect(await getUser(kit.db, a)).not.toBeNull();
  });
});

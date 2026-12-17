import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DailyResult } from "@hebbel/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openDb, statements, type TestDb } from "../testkit";
import {
  countPlayers,
  listResults,
  pointsDistribution,
  recordResult,
} from "./results";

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
const AT2 = "2026-12-01T11:00:00.000Z";

const result = (over: Partial<DailyResult> = {}): DailyResult => ({
  dayId: "2026-12-01",
  tiers: ["fine", "hall", "slop", "baseline", "emergent", "frontier", "fine"],
  points: 190,
  verified: true,
  ...over,
});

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
    kit.db.prepare("DELETE FROM users"),
    ...["u1", "u2", "u3", "u4"].map((u) =>
      kit.db
        .prepare("INSERT INTO users (user_id, created_at) VALUES (?, ?)")
        .bind(u, AT),
    ),
  ]);
});

describe("recordResult", () => {
  it("records a result and lists it back, newest day first", async () => {
    expect(await recordResult(kit.db, "u1", result(), AT)).toEqual({
      status: "recorded",
    });
    await recordResult(
      kit.db,
      "u1",
      result({ dayId: "2026-12-02", points: 20 }),
      AT,
    );
    const list = await listResults(kit.db, "u1");
    expect(list.map((r) => r.dayId)).toEqual(["2026-12-02", "2026-12-01"]);
    expect(list[1]).toEqual(result());
    expect(await listResults(kit.db, "u2")).toEqual([]);
  });

  it("is idempotent: a second write does not change a verified row", async () => {
    await recordResult(kit.db, "u1", result(), AT);
    const again = await recordResult(
      kit.db,
      "u1",
      result({ points: 999, tiers: Array(7).fill("hall") as never }),
      AT2,
    );
    expect(again).toEqual({ status: "unchanged" });
    // An unverified write cannot touch it either.
    expect(
      await recordResult(kit.db, "u1", result({ verified: false }), AT2),
    ).toEqual({ status: "unchanged" });
    const [row] = await listResults(kit.db, "u1");
    expect(row).toEqual(result());
    const created = await kit.db
      .prepare("SELECT created_at FROM daily_results")
      .first();
    expect(created).toEqual({ created_at: AT });
  });

  it("lets a verified write replace an imported one, but not the other way round", async () => {
    await recordResult(
      kit.db,
      "u1",
      result({ verified: false, points: 5 }),
      AT,
    );
    expect(
      await recordResult(
        kit.db,
        "u1",
        result({ verified: false, points: 7 }),
        AT2,
      ),
    ).toEqual({ status: "unchanged" });
    expect((await listResults(kit.db, "u1"))[0]?.points).toBe(5);
    expect(await recordResult(kit.db, "u1", result(), AT2)).toEqual({
      status: "recorded",
    });
    expect((await listResults(kit.db, "u1"))[0]).toEqual(result());
  });

  it("rejects a malformed result without writing", async () => {
    const bad: unknown[] = [
      result({ points: 1.5 }),
      result({ points: -1 }),
      result({ dayId: "2026-02-31" }),
      { ...result(), tiers: ["fine"] },
      { ...result(), tiers: Array(7).fill("answer text") },
      { ...result(), answer: "Elixir" },
    ];
    for (const b of bad) {
      expect(await recordResult(kit.db, "u1", b as DailyResult, AT)).toEqual({
        status: "invalid",
      });
    }
    expect(await listResults(kit.db, "u1")).toEqual([]);
  });

  it("throws for an unknown user because the foreign key refuses the row", async () => {
    await expect(recordResult(kit.db, "ghost", result(), AT)).rejects.toThrow(
      /FOREIGN KEY/i,
    );
  });

  it("skips a stored row that no longer parses", async () => {
    await recordResult(kit.db, "u1", result(), AT);
    await kit.db
      .prepare(
        "INSERT INTO daily_results (day_id, user_id, tiers, points, verified, created_at) VALUES ('2026-12-02', 'u1', 'a,b,c,d,e,f,g', 1, 1, 't')",
      )
      .run();
    expect((await listResults(kit.db, "u1")).map((r) => r.dayId)).toEqual([
      "2026-12-01",
    ]);
  });
});

describe("daily stats reads", () => {
  it("counts verified players and groups points, ignoring imported rows and other days", async () => {
    const put = (u: string, points: number, verified = true, dayId?: string) =>
      recordResult(
        kit.db,
        u,
        result({ points, verified, ...(dayId ? { dayId } : {}) }),
        AT,
      );
    await put("u1", 100);
    await put("u2", 100);
    await put("u3", 40);
    await put("u4", 900, false);
    await put("u1", 55, true, "2026-12-02");
    expect(await countPlayers(kit.db, "2026-12-01")).toBe(3);
    expect(await pointsDistribution(kit.db, "2026-12-01")).toEqual([
      { points: 40, count: 1 },
      { points: 100, count: 2 },
    ]);
    expect(await countPlayers(kit.db, "2026-11-30")).toBe(0);
    expect(await pointsDistribution(kit.db, "2026-11-30")).toEqual([]);
  });

  it("uses an index, not a full scan, and no sort step", async () => {
    for (const sql of [
      "SELECT COUNT(*) AS n FROM daily_results WHERE day_id = ? AND verified = 1",
      "SELECT points, COUNT(*) AS n FROM daily_results WHERE day_id = ? AND verified = 1 GROUP BY points ORDER BY points",
    ]) {
      const plan = (
        await kit.db
          .prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .bind("2026-12-01")
          .all<{ detail: string }>()
      ).results.map((r) => r.detail);
      expect(plan.join("\n")).toMatch(
        /SEARCH daily_results USING (COVERING )?INDEX daily_results_day_points/,
      );
      expect(plan.join("\n")).not.toMatch(/SCAN daily_results|TEMP B-TREE/);
    }
  });
});

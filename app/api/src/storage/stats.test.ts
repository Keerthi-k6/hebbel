import { TIERS, type TierId } from "@hebbel/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openDb, resetDb, type TestDb } from "../testkit";
import { closeLock } from "./sessions";
import { BUCKET_POINTS, getDayStats } from "./stats";

let kit: TestDb;
beforeAll(async () => {
  kit = await openDb();
});
afterAll(async () => {
  await kit.dispose();
});
beforeEach(async () => {
  await resetDb(kit.db);
});

const AT = "2026-12-01T10:00:00.000Z";
const PROMPTS = ["p1", "p2", "p3", "p4", "p5", "p6", "p7"];

const scored = (tier: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    tier,
    matchedId: null,
    scoredBy: "exact",
    countKey: "a:x",
    ...extra,
  });

/** One lock per prompt, all the same tier, for a session hash. */
async function play(hash: string, tier: TierId, prompts = PROMPTS) {
  for (const p of prompts) {
    await closeLock(kit.db, p, hash, "scored", scored(tier), AT);
  }
}

const rawLock = (
  prompt: string,
  hash: string,
  status: string,
  resultJson: string | null,
) =>
  kit.db
    .prepare(
      "INSERT INTO locks (prompt_id, session_hash, status, no_signal_count, result_json, created_at) VALUES (?, ?, ?, 0, ?, ?)",
    )
    .bind(prompt, hash, status, resultJson, AT)
    .run();

describe("getDayStats", () => {
  it("returns nothing for an empty day, with no caller", async () => {
    expect(await getDayStats(kit.db, PROMPTS, null)).toEqual({
      players: 0,
      distribution: [],
      caller: null,
    });
    expect((await getDayStats(kit.db, PROMPTS, "nobody")).caller).toBeNull();
  });

  it("sums points per session and groups them into buckets in SQL", async () => {
    await play("s-top", "frontier");
    await play("s-mid", "emergent");
    await play("s-mid2", "emergent");
    await play("s-low", "hall");
    const stats = await getDayStats(kit.db, PROMPTS, null);
    expect(stats.players).toBe(4);
    expect(stats.distribution).toEqual([
      { minPoints: 0, maxPoints: 99, count: 1 },
      { minPoints: 400, maxPoints: 499, count: 2 },
      { minPoints: 700, maxPoints: 700, count: 1 },
    ]);
    expect(BUCKET_POINTS).toBe(100);
    expect(TIERS.frontier.points * PROMPTS.length).toBe(700);
  });

  it("ranks the caller at or below their own total", async () => {
    await play("s-top", "frontier");
    await play("s-mid", "emergent");
    await play("s-mid2", "emergent");
    await play("s-low", "hall");
    const mid = (await getDayStats(kit.db, PROMPTS, "s-mid")).caller;
    expect(mid).toEqual({ total: 490, prompts: 7, atOrBelow: 3 });
    const top = (await getDayStats(kit.db, PROMPTS, "s-top")).caller;
    expect(top?.atOrBelow).toBe(4);
    const low = (await getDayStats(kit.db, PROMPTS, "s-low")).caller;
    expect(low?.atOrBelow).toBe(1);
  });

  it("counts a timeout as a player with zero points", async () => {
    for (const p of PROMPTS) {
      await closeLock(kit.db, p, "s-slow", "timeout", null, AT);
    }
    const stats = await getDayStats(kit.db, PROMPTS, "s-slow");
    expect(stats.players).toBe(1);
    expect(stats.distribution).toEqual([
      { minPoints: 0, maxPoints: 99, count: 1 },
    ]);
    expect(stats.caller).toEqual({ total: 0, prompts: 7, atOrBelow: 1 });
  });

  it("skips open locks and other days' prompts", async () => {
    await play("s-real", "fine");
    await rawLock("p1", "s-open", "open", null);
    await rawLock("other-1", "s-elsewhere", "scored", scored("frontier"));
    const stats = await getDayStats(kit.db, PROMPTS, null);
    expect(stats.players).toBe(1);
    expect(stats.distribution.map((b) => b.count)).toEqual([1]);
  });

  it("drops a dev-stub scored row but keeps the session's real rows", async () => {
    await rawLock(
      "p1",
      "s-mixed",
      "scored",
      scored("frontier", { devStub: true }),
    );
    await rawLock("p2", "s-mixed", "scored", scored("fine"));
    const stats = await getDayStats(kit.db, PROMPTS, "s-mixed");
    expect(stats.caller).toEqual({
      total: TIERS.fine.points,
      prompts: 1,
      atOrBelow: 1,
    });
    await rawLock(
      "p1",
      "s-only-stub",
      "scored",
      scored("fine", { devStub: true }),
    );
    expect((await getDayStats(kit.db, PROMPTS, null)).players).toBe(1);
  });

  it("skips corrupt or unreadable result JSON instead of failing", async () => {
    await play("s-ok", "baseline");
    await rawLock("p1", "s-bad1", "scored", "{not json");
    await rawLock("p1", "s-bad2", "scored", null);
    await rawLock("p1", "s-bad3", "scored", scored("no-such-tier"));
    await rawLock("p1", "s-bad4", "scored", "5");
    await rawLock("p1", "s-bad5", "scored", JSON.stringify({ tier: 7 }));
    await rawLock("p2", "s-bad1", "scored", scored("fine"));
    const stats = await getDayStats(kit.db, PROMPTS, "s-bad1");
    // s-bad1 keeps its one readable row; the other four sessions have none.
    expect(stats.players).toBe(2);
    expect(stats.caller?.prompts).toBe(1);
  });

  it("keeps the caller hash out of the SQL text (bound only)", async () => {
    await play("s'; DROP TABLE locks; --", "fine");
    const stats = await getDayStats(
      kit.db,
      PROMPTS,
      "s'; DROP TABLE locks; --",
    );
    expect(stats.players).toBe(1);
    expect(stats.caller?.total).toBe(TIERS.fine.points * 7);
  });
});

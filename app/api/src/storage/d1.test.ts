import type { CachedScore } from "@hebbel/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openDb, resetDb, type TestDb } from "../testkit";
import { createBudget, createScoreCache } from "./d1";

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

const scored = (tier: "hall" | "fine"): CachedScore => ({
  createdAt: "2026-12-01T12:00:00.000Z",
  outcome: {
    status: "scored",
    tier,
    matched: null,
    normalised: "x",
    provenance: {
      scoredBy: "judge",
      provider: "fixture",
      model: "fixture-v1",
      promptVersion: "judge-v1",
      at: "2026-12-01T12:00:00.000Z",
    },
  },
});

describe("score cache", () => {
  it("never stores a hall verdict, and stores a fine one with its provenance columns", async () => {
    const cache = createScoreCache(kit.db);
    await cache.put("p", "bananas", scored("hall"));
    expect(await cache.get("p", "bananas")).toBeNull();
    await cache.put("p", "elixir", scored("fine"));
    const hit = await cache.get("p", "elixir");
    expect(hit?.outcome.tier).toBe("fine");
    const row = await kit.db
      .prepare(
        "SELECT written_by, scored_by, provider, model, prompt_version FROM score_cache",
      )
      .first();
    expect(row).toEqual({
      written_by: "judge",
      scored_by: "judge",
      provider: "fixture",
      model: "fixture-v1",
      prompt_version: "judge-v1",
    });
  });

  it("does not overwrite a review-written entry, and the runbook flush keeps it", async () => {
    await kit.db
      .prepare(
        "INSERT INTO score_cache (prompt_id, norm, tier, matched_id, scored_by, written_by, outcome_json, created_at) VALUES ('p', 'zig', 'frontier', 'zig', 'judge', 'review', '{}', 't')",
      )
      .run();
    const cache = createScoreCache(kit.db);
    await cache.put("p", "zig", scored("fine"));
    await cache.put("p", "elixir", scored("fine"));
    const tier = await kit.db
      .prepare("SELECT tier FROM score_cache WHERE norm = 'zig'")
      .first<{ tier: string }>();
    expect(tier?.tier).toBe("frontier");
    // The flush from RUNBOOK.md.
    await kit.db
      .prepare("DELETE FROM score_cache WHERE written_by = 'judge'")
      .run();
    const left = await kit.db.prepare("SELECT norm FROM score_cache").all();
    expect(left.results).toEqual([{ norm: "zig" }]);
  });

  it("treats a corrupt row as a miss", async () => {
    await kit.db
      .prepare(
        "INSERT INTO score_cache (prompt_id, norm, tier, scored_by, outcome_json, created_at) VALUES ('p', 'bad', 'fine', 'judge', '{nope', 't')",
      )
      .run();
    expect(await createScoreCache(kit.db).get("p", "bad")).toBeNull();
  });
});

describe("judge budget", () => {
  it("lets exactly `limit` concurrent requests through", async () => {
    const budget = createBudget(kit.db, "2026-12-01", 3);
    const results = await Promise.all(
      Array.from({ length: 10 }, () => budget.tryConsume()),
    );
    expect(results.filter(Boolean)).toHaveLength(3);
    const row = await kit.db
      .prepare("SELECT used FROM judge_budget")
      .first<{ used: number }>();
    expect(row?.used).toBe(3);
  });

  it("is closed at a limit of zero and starts fresh on a new day", async () => {
    expect(await createBudget(kit.db, "2026-12-01", 0).tryConsume()).toBe(
      false,
    );
    const day1 = createBudget(kit.db, "2026-12-01", 1);
    expect(await day1.tryConsume()).toBe(true);
    expect(await day1.tryConsume()).toBe(false);
    expect(await createBudget(kit.db, "2026-12-02", 1).tryConsume()).toBe(true);
  });
});

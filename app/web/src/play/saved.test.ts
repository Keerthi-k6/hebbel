import { PLAYER_STATE_KEY } from "@hebbel/contracts";
import { createMemoryStorage } from "@hebbel/game-core";
import { describe, expect, it } from "vitest";
import { browserStorage, readState, readTotals, sumPoints } from "./saved";

describe("readState", () => {
  it("returns null when nothing is stored", () => {
    expect(readState(createMemoryStorage())).toBeNull();
  });
  it("returns null on garbage instead of throwing (failure path)", () => {
    const s = createMemoryStorage({ [PLAYER_STATE_KEY]: "{not json" });
    expect(readState(s)).toBeNull();
    const t = createMemoryStorage({ [PLAYER_STATE_KEY]: '{"version":1}' });
    expect(readState(t)).toBeNull();
  });
});

describe("readTotals", () => {
  it("reads a new player as zero", () => {
    expect(readTotals(createMemoryStorage()).stage).toBe(0);
  });
  it("does not throw on garbage (failure path)", () => {
    const s = createMemoryStorage({ [PLAYER_STATE_KEY]: "{not json" });
    expect(readTotals(s)).toEqual({
      pointsAllTime: 0,
      stage: 0,
      reduceEffects: false,
    });
    const t = createMemoryStorage({ [PLAYER_STATE_KEY]: '{"version":1}' });
    expect(readTotals(t).pointsAllTime).toBe(0);
  });
});

describe("browserStorage", () => {
  it("falls back to memory when localStorage throws", () => {
    const s = browserStorage(() => {
      throw new Error("blocked");
    });
    s.setItem("a", "b");
    expect(s.getItem("a")).toBe("b");
  });
});

describe("sumPoints", () => {
  it("skips timeouts and empty squares", () => {
    expect(sumPoints(["fine", "timeout", null, "hall"], () => 10)).toBe(20);
  });
});

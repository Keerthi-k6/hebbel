import {
  PLAYER_STATE_KEY,
  type PlayerStateV1,
  PlayerStateV1Schema,
} from "@hebbel/contracts";
import { createMemoryStorage } from "@hebbel/game-core";
import { describe, expect, it } from "vitest";
import {
  browserStorage,
  isFirstRun,
  readState,
  readTotals,
  sumPoints,
} from "./saved";

/** A valid minimal stored state, built through the contract schema. */
function stored(over: Record<string, unknown> = {}): PlayerStateV1 {
  return PlayerStateV1Schema.parse({
    version: 1,
    sessionId: "123e4567-e89b-42d3-a456-426614174000",
    createdAt: "2026-12-01T09:00:00Z",
    history: [],
    totals: { pointsAllTime: 0, epochs: 0, stage: 0 },
    streak: { current: 0, best: 0, lastDayId: null },
    settings: {
      renderer: "auto",
      fastMode: false,
      reduceEffects: false,
      waitForContinue: false,
      sound: true,
    },
    ...over,
  });
}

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
      firstRun: true,
    });
    const t = createMemoryStorage({ [PLAYER_STATE_KEY]: '{"version":1}' });
    expect(readTotals(t).pointsAllTime).toBe(0);
  });
});

describe("isFirstRun (D-085)", () => {
  it("a missing state is a first run", () => {
    expect(isFirstRun(null)).toBe(true);
  });
  it("no history and no round is a first run", () => {
    expect(isFirstRun(stored())).toBe(true);
  });
  it("a round with only empty slots is a first run", () => {
    const today = {
      dayId: "2026-12-01",
      results: [null, null, null, null, null, null, null],
      currentPosition: 1,
    };
    expect(isFirstRun(stored({ today }))).toBe(true);
  });
  it("a stored result is not a first run (failure path)", () => {
    const today = {
      dayId: "2026-12-01",
      results: [
        { tier: "fine", display: null, points: 45 },
        null,
        null,
        null,
        null,
        null,
        null,
      ],
      currentPosition: 2,
    };
    expect(isFirstRun(stored({ today }))).toBe(false);
  });
  it("a timeout counts as a result: the first arrival has passed", () => {
    const today = {
      dayId: "2026-12-01",
      results: [{ timedOut: true }, null, null, null, null, null, null],
      currentPosition: 2,
    };
    expect(isFirstRun(stored({ today }))).toBe(false);
  });
  it("a finished day is never a first run, even with an empty round", () => {
    const s = stored({
      history: [
        {
          dayId: "2026-11-30",
          tiers: ["fine", "fine", "fine", "fine", "fine", "fine", "fine"],
          timedOut: [false, false, false, false, false, false, false],
          points: 315,
        },
      ],
    });
    expect(isFirstRun(s)).toBe(false);
  });
  it("readTotals carries the flag from the stored state", () => {
    const empty = createMemoryStorage();
    expect(readTotals(empty).firstRun).toBe(true);
    const withResult = createMemoryStorage();
    withResult.setItem(
      PLAYER_STATE_KEY,
      JSON.stringify(
        stored({
          today: {
            dayId: "2026-12-01",
            results: [
              { tier: "slop", display: null, points: 5 },
              null,
              null,
              null,
              null,
              null,
              null,
            ],
            currentPosition: 2,
          },
        }),
      ),
    );
    expect(readTotals(withResult).firstRun).toBe(false);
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

import { describe, expect, it } from "vitest";
import { NO_RECORD, personalBest, recordLine } from "./personal-best";

const day = (dayId: string, points: number) => ({
  dayId,
  tiers: ["fine", "fine", "fine", "fine", "fine", "fine", "fine"] as const,
  timedOut: [false, false, false, false, false, false, false] as const,
  points,
});

const state = (history: unknown[]) => ({
  version: 1,
  sessionId: "11111111-1111-4111-8111-111111111111",
  createdAt: "2026-12-01T12:00:00.000Z",
  history,
  totals: { pointsAllTime: 0, epochs: history.length, stage: 0 },
  streak: { current: 1, best: 1, lastDayId: "2026-12-01" },
  settings: {
    renderer: "auto",
    fastMode: false,
    reduceEffects: false,
    waitForContinue: false,
    sound: false,
  },
});

describe("personalBest", () => {
  it("reads a first record as no previous best", () => {
    const info = personalBest(state([day("2026-12-01", 315)]));
    expect(info.best).toBe(315);
    expect(info.previousBest).toBeNull();
    expect(info.last?.points).toBe(315);
  });
  it("takes the maximum over history and keeps the last run", () => {
    const info = personalBest(
      state([day("2026-11-30", 120), day("2026-12-01", 315)]),
    );
    expect(info.best).toBe(315);
    expect(info.previousBest).toBe(120);
    expect(info.last?.dayId).toBe("2026-12-01");
  });
  it("a corrupt or missing state reads as no record and never throws (failure path)", () => {
    for (const bad of [
      null,
      undefined,
      "{not json",
      {},
      { history: "nope" },
      state([]),
    ]) {
      expect(personalBest(bad)).toEqual(NO_RECORD);
    }
  });
});

describe("recordLine", () => {
  const first = personalBest(state([day("2026-12-01", 315)]));
  const later = personalBest(
    state([day("2026-11-30", 315), day("2026-12-01", 400)]),
  );
  it("says the first record plainly", () => {
    expect(recordLine(315, first)).toBe("Personal best set.");
  });
  it("says an improvement with the difference", () => {
    expect(recordLine(400, later)).toBe("New personal best. +85 pts");
  });
  it("says full charge at 700", () => {
    expect(recordLine(700, later)).toBe(
      "Full charge. All seven answers reached Frontier.",
    );
  });
  it("says the waiting line at zero, even on a first record", () => {
    expect(recordLine(0, first)).toBe(
      "The pixel is still waiting. Give it another shot.",
    );
    expect(recordLine(0, later)).toBe(
      "The pixel is still waiting. Give it another shot.",
    );
  });
  it("says nothing on a run that is not a record", () => {
    expect(recordLine(200, later)).toBeNull();
    expect(recordLine(315, later)).toBeNull();
  });
  it("says nothing when there is no record at all (failure path)", () => {
    expect(recordLine(315, NO_RECORD)).toBeNull();
  });
  it("the line check catches a missing difference (failure path)", () => {
    expect("New personal best.").not.toBe(recordLine(400, later));
  });
});

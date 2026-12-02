import { HISTORY_DAYS, PlayerStateV1Schema, TIERS } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { rebuild } from "../network";
import {
  baseEpochs,
  beginDay,
  DEFAULT_SETTINGS,
  effectiveStreak,
  freshState,
  networkFor,
  readCache,
  rebuildNetwork,
  recordAnswer,
  resolveActiveDay,
  withFreshCache,
} from "./player";
import { playDay, SLOW, START, simulate, simulateAll, UUID } from "./testing";

describe("recordAnswer", () => {
  it("saves each answer and moves to the next prompt", () => {
    let s = beginDay(freshState(UUID, START), "2026-01-01");
    s = recordAnswer(s, 1, { tier: "slop", display: "a", points: 5 });
    expect(s.today?.currentPosition).toBe(2);
    expect(s.today?.results[0]).toEqual({
      tier: "slop",
      display: "a",
      points: 5,
    });
    expect(s.history).toHaveLength(0);
  });

  it("rejects the wrong position, no round, and a finished round", () => {
    const s = beginDay(freshState(UUID, START), "2026-01-01");
    expect(() => recordAnswer(s, 2, { timedOut: true })).toThrow(
      /expected position 1/,
    );
    expect(() =>
      recordAnswer(freshState(UUID, START), 1, { timedOut: true }),
    ).toThrow(/no round/);
    const done = playDay(freshState(UUID, START), "2026-01-01");
    expect(() => recordAnswer(done, 1, { timedOut: true })).toThrow(/finished/);
  });

  it("stores a timeout as a hall tier with timedOut and no points", () => {
    let s = beginDay(freshState(UUID, START), "2026-01-01");
    s = recordAnswer(s, 1, { timedOut: true });
    expect(s.today?.results[0]).toEqual({ timedOut: true });
    for (let p = 2; p <= 7; p++) {
      s = recordAnswer(s, p, { tier: "fine", display: "x", points: 45 });
    }
    const rec = s.history[0];
    expect(rec?.tiers[0]).toBe("hall");
    expect(rec?.timedOut).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(rec?.points).toBe(45 * 6);
    expect(s.totals.pointsAllTime).toBe(270);
    expect(PlayerStateV1Schema.safeParse(s).success).toBe(true);
  });

  it("trains a timeout as a hallucination", () => {
    let s = beginDay(freshState(UUID, START), "2026-01-01");
    const before = networkFor(s);
    s = recordAnswer(s, 1, { timedOut: true });
    const net = networkFor(s);
    expect(net.inputs[0]).toBe("hall");
    expect(net.loss).toBeCloseTo(before.loss * TIERS.hall.lossFactor, 10);
  });

  it("refuses a day that is not after the last one", () => {
    const s = playDay(freshState(UUID, START), "2026-01-05");
    const stale = {
      ...s,
      today: {
        dayId: "2026-01-04",
        results: [
          ...Array.from({ length: 6 }, () => ({ timedOut: true as const })),
          null,
        ],
        currentPosition: 7,
      },
    };
    expect(() => recordAnswer(stale, 7, { timedOut: true })).toThrow(
      /not after/,
    );
  });
});

describe("network", () => {
  it("cache matches a rebuild and epochs match totals", () => {
    const s = simulate(5);
    expect(readCache(s)).not.toBeNull();
    expect(rebuildNetwork(s).epoch).toBe(s.totals.epochs);
    expect(readCache(s)?.epoch).toBe(5);
  });

  it("rebuilds when the rules version differs or the cache does not decode", () => {
    const s = simulate(3);
    const stale = {
      ...s,
      cache: { ...(s.cache as NonNullable<typeof s.cache>), rulesVersion: "0" },
    };
    expect(readCache(stale)).toBeNull();
    expect(withFreshCache(stale).cache?.rulesVersion).toBe(
      s.cache?.rulesVersion,
    );
    const short = {
      ...s,
      cache: {
        ...(s.cache as NonNullable<typeof s.cache>),
        edgeWeightsQ: "AAAA",
      },
    };
    expect(readCache(short)).toBeNull();
    expect(withFreshCache(short).cache?.edgeWeightsQ).toBe(
      s.cache?.edgeWeightsQ,
    );
  });

  it("adds today's answers so far on top of finished days", () => {
    let s = simulate(2);
    const before = networkFor(s);
    s = beginDay(s, "2026-01-10");
    s = recordAnswer(s, 1, { tier: "frontier", display: "x", points: 100 });
    const mid = networkFor(s);
    expect(mid.epoch).toBe(before.epoch + 1);
    expect(mid.loss).toBeLessThan(before.loss);
    expect(mid.inputs[0]).toBe("frontier");
  });
});

// Measured worst edge difference: 0.0019 (one quantisation step is 1/255, about 0.0039).
const DRIFT_BOUND = 0.01;

describe("history fold", () => {
  const long = () => simulate(HISTORY_DAYS + 3);

  it(
    "keeps 365 days and folds older ones into base",
    () => {
      const L = long();
      expect(L.history).toHaveLength(HISTORY_DAYS);
      expect(L.base).toBeDefined();
      expect(L.history[0]?.dayId).toBe("2026-01-04");
      expect(PlayerStateV1Schema.safeParse(L).success).toBe(true);
    },
    SLOW,
  );

  it(
    "keeps epochs equal to totals before and after the fold",
    () => {
      const L = long();
      const at365 = simulate(HISTORY_DAYS);
      expect(at365.base).toBeUndefined();
      expect(rebuildNetwork(at365).epoch).toBe(at365.totals.epochs);
      expect(baseEpochs(at365)).toBe(0);
      expect(rebuildNetwork(L).epoch).toBe(L.totals.epochs);
      expect(baseEpochs(L)).toBe(3);
      expect(L.totals.epochs).toBe(HISTORY_DAYS + 3);
    },
    SLOW,
  );

  it(
    "stays close to the unfolded network",
    () => {
      const { state, all } = simulateAll(HISTORY_DAYS + 3);
      const full = rebuild(all);
      const folded = rebuildNetwork(state);
      expect(folded.epoch).toBe(full.epoch);
      expect(folded.loss).toBeCloseTo(full.loss, 6);
      let worst = 0;
      full.edgeWeights.forEach((w, i) => {
        worst = Math.max(
          worst,
          Math.abs(w - (folded.edgeWeights[i] as number)),
        );
      });
      console.info(`HEBBEL-DRIFT worst edge difference: ${worst}`);
      expect(worst).toBeLessThan(DRIFT_BOUND);
    },
    SLOW,
  );
});

describe("streak and grace", () => {
  const at = (iso: string) => Date.parse(iso);

  it("counts consecutive days and resets after a missed day", () => {
    let s = freshState(UUID, START);
    s = playDay(s, "2026-01-01");
    s = playDay(s, "2026-01-02");
    s = playDay(s, "2026-01-03");
    expect(s.streak).toEqual({ current: 3, best: 3, lastDayId: "2026-01-03" });
    s = playDay(s, "2026-01-05");
    expect(s.streak).toEqual({ current: 1, best: 3, lastDayId: "2026-01-05" });
  });

  it("shows a live streak until a whole day is missed", () => {
    const s = playDay(
      playDay(freshState(UUID, START), "2026-01-01"),
      "2026-01-02",
    );
    expect(effectiveStreak(s, "2026-01-02")).toBe(2);
    expect(effectiveStreak(s, "2026-01-03")).toBe(2);
    expect(effectiveStreak(s, "2026-01-04")).toBe(0);
    expect(effectiveStreak(freshState(UUID, START), "2026-01-04")).toBe(0);
  });

  it("counts a round finished after midnight inside grace for its own day", () => {
    let s = playDay(freshState(UUID, START), "2026-01-01");
    s = beginDay(s, "2026-01-02");
    s = recordAnswer(s, 1, { timedOut: true });
    // Resumes at 00:05 on the 3rd: day 2 is still the active day.
    const now = at("2026-01-03T00:05:00Z");
    expect(resolveActiveDay(s, now)).toBe("2026-01-02");
    for (let p = 2; p <= 7; p++) s = recordAnswer(s, p, { timedOut: true });
    expect(s.streak).toEqual({ current: 2, best: 2, lastDayId: "2026-01-02" });
    // Then the 3rd is a new day and extends the streak once.
    expect(resolveActiveDay(s, now)).toBe("2026-01-03");
    s = playDay(s, "2026-01-03");
    expect(s.streak.current).toBe(3);
    expect(s.history.map((d) => d.dayId)).toEqual([
      "2026-01-01",
      "2026-01-02",
      "2026-01-03",
    ]);
  });

  it("drops an unfinished round once grace has passed", () => {
    let s = beginDay(freshState(UUID, START), "2026-01-02");
    s = recordAnswer(s, 1, { timedOut: true });
    expect(resolveActiveDay(s, at("2026-01-03T00:10:00Z"))).toBe("2026-01-03");
    const next = beginDay(s, "2026-01-03");
    expect(next.today?.dayId).toBe("2026-01-03");
    expect(next.history).toHaveLength(0);
    expect(next.streak.current).toBe(0);
  });

  it("does not reopen a day that is already finished", () => {
    const s = playDay(freshState(UUID, START), "2026-01-01");
    expect(beginDay(s, "2026-01-01")).toBe(s);
  });
});

describe("settings", () => {
  it("defaults sound to on for a new player", () => {
    expect(freshState(UUID, START).settings.sound).toBe(true);
    expect(DEFAULT_SETTINGS.sound).toBe(true);
  });

  it("rejects a non-boolean sound setting", () => {
    const bad = { ...freshState(UUID, START), settings: { sound: "yes" } };
    expect(PlayerStateV1Schema.safeParse(bad).success).toBe(false);
  });
});

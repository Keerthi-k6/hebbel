import { describe, expect, it } from "vitest";
import { uuid } from "./fixtures";
import {
  ChallengePayloadSchema,
  DayRecordSchema,
  PlayerStateV1Schema,
} from "./player-state";

const record = () => ({
  dayId: "2026-12-01",
  tiers: ["fine", "hall", "slop", "baseline", "emergent", "frontier", "fine"],
  timedOut: [false, true, false, false, false, false, false],
  points: 190,
});
const state = () => ({
  version: 1,
  sessionId: uuid,
  createdAt: "2026-12-01T09:00:00Z",
  history: [record()],
  totals: { pointsAllTime: 190, epochs: 1, stage: 1 },
  streak: { current: 1, best: 1, lastDayId: "2026-12-01" },
  settings: {
    renderer: "auto",
    fastMode: false,
    reduceEffects: false,
    waitForContinue: false,
    sound: true,
  },
});

describe("PlayerStateV1Schema", () => {
  it("accepts a minimal state", () =>
    expect(PlayerStateV1Schema.safeParse(state()).success).toBe(true));
  it("accepts a state with cache and a round in progress", () => {
    const cache = {
      rulesVersion: "r1",
      topology: [7, 10, 10, 6, 3],
      edgeWeightsQ: "AAEC",
      neuronLevelsQ: "AAEC",
      loss: 0.9,
    };
    const today = {
      dayId: "2026-12-02",
      results: [
        { tier: "fine", display: null, points: 45 },
        { timedOut: true },
        null,
        null,
        null,
        null,
        null,
      ],
      currentPosition: 3,
    };
    expect(
      PlayerStateV1Schema.safeParse({ ...state(), cache, base: cache, today })
        .success,
    ).toBe(true);
  });
  it.each([
    ["wrong version", { ...state(), version: 2 }],
    ["bad session id", { ...state(), sessionId: "abc" }],
    [
      "unknown renderer",
      { ...state(), settings: { ...state().settings, renderer: "webgpu" } },
    ],
    [
      "stage 5",
      { ...state(), totals: { pointsAllTime: 0, epochs: 0, stage: 5 } },
    ],
    [
      "366 history days",
      { ...state(), history: Array.from({ length: 366 }, record) },
    ],
    [
      "round with 6 slots",
      {
        ...state(),
        today: {
          dayId: "2026-12-02",
          results: [null, null, null, null, null, null],
          currentPosition: 1,
        },
      },
    ],
    ["not an object", "hello"],
  ])("rejects %s", (_n, v) =>
    expect(PlayerStateV1Schema.safeParse(v).success).toBe(false),
  );
});

describe("settings.renderer legacy values", () => {
  const withRenderer = (renderer: string) => ({
    ...state(),
    settings: { ...state().settings, renderer },
  });
  it.each(["pixi", "three"])("reads a stored %s as auto", (legacy) => {
    const parsed = PlayerStateV1Schema.safeParse(withRenderer(legacy));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.settings.renderer).toBe("auto");
      expect(parsed.data.version).toBe(1);
      // Saving writes the mapped value.
      expect(JSON.stringify(parsed.data)).toContain('"renderer":"auto"');
      expect(JSON.stringify(parsed.data)).not.toContain(legacy);
    }
  });
  it("keeps canvas as canvas", () => {
    const parsed = PlayerStateV1Schema.parse(withRenderer("canvas"));
    expect(parsed.settings.renderer).toBe("canvas");
  });
  it.each(["gl", "webgpu", "", "Three"])("still rejects %j", (bad) =>
    expect(PlayerStateV1Schema.safeParse(withRenderer(bad)).success).toBe(
      false,
    ),
  );
  it("still validates a state written before this change", () => {
    // The pre-change shape, byte for byte as an old build stored it.
    const stored = JSON.stringify({
      version: 1,
      sessionId: uuid,
      createdAt: "2026-11-20T09:00:00Z",
      history: [record()],
      totals: { pointsAllTime: 190, epochs: 1, stage: 1 },
      streak: { current: 1, best: 1, lastDayId: "2026-12-01" },
      settings: {
        renderer: "three",
        fastMode: true,
        reduceEffects: false,
        waitForContinue: false,
        sound: true,
      },
    });
    const parsed = PlayerStateV1Schema.safeParse(JSON.parse(stored));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.settings.fastMode).toBe(true);
  });
});

describe("DayRecordSchema", () => {
  it("rejects 6 tiers", () => {
    expect(
      DayRecordSchema.safeParse({
        ...record(),
        tiers: record().tiers.slice(0, 6),
      }).success,
    ).toBe(false);
  });
});

describe("ChallengePayloadSchema", () => {
  const ok = { v: 1, d: "2026-12-01", t: [0, 1, 2, 3, 4, 5, 5], s: 200 };
  it("accepts a payload", () =>
    expect(ChallengePayloadSchema.safeParse(ok).success).toBe(true));
  it("rejects tier index 6, wrong length and answer fields", () => {
    expect(
      ChallengePayloadSchema.safeParse({ ...ok, t: [6, 1, 2, 3, 4, 5, 5] })
        .success,
    ).toBe(false);
    expect(ChallengePayloadSchema.safeParse({ ...ok, t: [0, 1] }).success).toBe(
      false,
    );
    expect(
      ChallengePayloadSchema.safeParse({ ...ok, answers: ["qdrant"] }).success,
    ).toBe(false);
  });
});

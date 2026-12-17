import { describe, expect, it } from "vitest";
import { statsClosed, statsOpen } from "./fixtures";
import { STATS_PATH, StatsBucketSchema, StatsResponseSchema } from "./stats";

const ok = (v: unknown) => StatsResponseSchema.safeParse(v).success;

describe("StatsResponseSchema", () => {
  it("has its path under /api/v1/stats", () =>
    expect(STATS_PATH).toBe("/api/v1/stats/:dayId"));
  it("accepts an open day and a closed day", () => {
    expect(ok(statsOpen())).toBe(true);
    expect(ok(statsClosed())).toBe(true);
  });
  it("accepts a null percentile and an empty distribution", () => {
    expect(
      ok({
        ...statsOpen(),
        percentile: null,
        distribution: [],
        players: 0,
        estimated: true,
      }),
    ).toBe(true);
    expect(ok({ ...statsClosed(), mostCommon: {} })).toBe(true);
  });
  it("rejects an open-day payload with mostCommon", () => {
    expect(ok({ ...statsOpen(), mostCommon: statsClosed().mostCommon })).toBe(
      false,
    );
  });
  it("rejects a closed day without mostCommon", () => {
    const { mostCommon: _m, ...rest } = statsClosed();
    expect(ok(rest)).toBe(false);
  });
  it.each([
    ["a percentile above 100", { ...statsOpen(), percentile: 100.5 }],
    ["a negative percentile", { ...statsOpen(), percentile: -1 }],
    ["a missing percentile", { ...statsOpen(), percentile: undefined }],
    ["a negative player count", { ...statsOpen(), players: -1 }],
    ["a fractional player count", { ...statsOpen(), players: 1.5 }],
    ["a missing estimated flag", { ...statsOpen(), estimated: undefined }],
    ["a bad day id", { ...statsOpen(), dayId: "today" }],
    ["no dayClosed", { ...statsOpen(), dayClosed: undefined }],
    ["an extra key", { ...statsOpen(), answers: [] }],
    [
      "a bucket with a negative count",
      {
        ...statsOpen(),
        distribution: [{ minPoints: 0, maxPoints: 9, count: -1 }],
      },
    ],
    [
      "a backwards bucket",
      {
        ...statsOpen(),
        distribution: [{ minPoints: 10, maxPoints: 9, count: 1 }],
      },
    ],
  ])("rejects %s", (_n, v) => expect(ok(v)).toBe(false));
  it.each([
    [
      "four entries for a prompt",
      { p1: [1, 2, 3, 4].map((n) => ({ display: `A${n}`, pct: n })) },
    ],
    ["a pct above 100", { p1: [{ display: "A", pct: 101 }] }],
    [
      "a display over 60 characters",
      { p1: [{ display: "x".repeat(61), pct: 5 }] },
    ],
    ["an extra key on an entry", { p1: [{ display: "A", pct: 5, raw: "x" }] }],
    ["an empty prompt id", { "": [{ display: "A", pct: 5 }] }],
  ])("rejects mostCommon with %s", (_n, mostCommon) =>
    expect(ok({ ...statsClosed(), mostCommon })).toBe(false),
  );
  it("checks a bucket on its own", () => {
    expect(
      StatsBucketSchema.safeParse({ minPoints: 0, maxPoints: 0, count: 0 })
        .success,
    ).toBe(true);
    expect(
      StatsBucketSchema.safeParse({ minPoints: 5, maxPoints: 1, count: 0 })
        .success,
    ).toBe(false);
  });
});

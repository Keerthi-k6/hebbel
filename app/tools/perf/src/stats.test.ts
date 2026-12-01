import { describe, expect, it } from "vitest";
import {
  budgetTrips,
  percentileSorted,
  summarizeFrameSegments,
  summarizeFrames,
} from "./stats";

describe("percentileSorted", () => {
  it("returns the only value of a single-item list", () => {
    expect(percentileSorted([5], 95)).toBe(5);
  });

  it("interpolates between neighbours", () => {
    // Rank 0.5 of a two-item list sits exactly between the two.
    expect(percentileSorted([10, 20], 50)).toBe(15);
    expect(percentileSorted([10, 20], 0)).toBe(10);
    expect(percentileSorted([10, 20], 100)).toBe(20);
  });

  it("picks the nearest rank on a longer list", () => {
    const sorted = [1, 2, 3, 4];
    expect(percentileSorted(sorted, 50)).toBe(2.5);
    expect(percentileSorted(sorted, 95)).toBeCloseTo(3.85, 10);
  });

  it("rejects an empty list and a bad p (failure path)", () => {
    expect(() => percentileSorted([], 50)).toThrow(RangeError);
    expect(() => percentileSorted([1], Number.NaN)).toThrow(RangeError);
    expect(() => percentileSorted([1], 101)).toThrow(RangeError);
  });
});

describe("summarizeFrames", () => {
  it("summarises a steady 60 Hz run", () => {
    // 61 timestamps, one second apart by 16.67 ms.
    const timestamps = Array.from({ length: 61 }, (_, i) => (i * 1000) / 60);
    const s = summarizeFrames(timestamps);
    expect(s.frames).toBe(60);
    expect(s.durationMs).toBeCloseTo(1000, 6);
    expect(s.fps).toBeCloseTo(60, 6);
    expect(s.p50).toBeCloseTo(1000 / 60, 6);
    expect(s.p99).toBeCloseTo(1000 / 60, 6);
    expect(s.worst).toBeCloseTo(1000 / 60, 6);
  });

  it("puts the slow frames into the upper percentiles, not the median", () => {
    // 19 quick frames and one 200 ms hitch.
    const timestamps: number[] = [];
    let t = 0;
    for (let i = 0; i < 20; i++) {
      timestamps.push(t);
      t += i === 10 ? 200 : 16;
    }
    const s = summarizeFrames(timestamps);
    expect(s.worst).toBe(200);
    expect(s.p95).toBeGreaterThan(16);
    expect(s.p50).toBe(16);
  });

  it("rejects too few timestamps and non-monotonic input (failure path)", () => {
    expect(() => summarizeFrames([1])).toThrow(RangeError);
    expect(() => summarizeFrames([10, 5])).toThrow(RangeError);
    expect(() => summarizeFrames([1, Number.NaN])).toThrow(RangeError);
  });
});

describe("summarizeFrameSegments", () => {
  it("does not count the pause between segments as a frame", () => {
    // Two 60 Hz segments with a 5 s capture stall between them.
    const a = Array.from({ length: 31 }, (_, i) => (i * 1000) / 60);
    const b = Array.from({ length: 31 }, (_, i) => 5000 + (i * 1000) / 60);
    const s = summarizeFrameSegments([a, b]);
    expect(s.frames).toBe(60);
    expect(s.worst).toBeCloseTo(1000 / 60, 6);
    expect(s.durationMs).toBeCloseTo(1000, 6);
    expect(s.fps).toBeCloseTo(60, 6);
  });

  it("still rejects segments with too few timestamps in total (failure path)", () => {
    expect(() => summarizeFrameSegments([[1], [2]])).toThrow(RangeError);
    expect(() => summarizeFrameSegments([])).toThrow(RangeError);
  });
});

describe("budgetTrips", () => {
  it("trips only after enough slow reports in a row", () => {
    expect(budgetTrips([40, 40], 28, 3)).toBe(false);
    expect(budgetTrips([40, 40, 40], 28, 3)).toBe(true);
  });

  it("a fast report resets the streak", () => {
    expect(budgetTrips([40, 40, 16, 40, 40], 28, 3)).toBe(false);
    expect(budgetTrips([40, 40, 16, 40, 40, 40], 28, 3)).toBe(true);
  });
});

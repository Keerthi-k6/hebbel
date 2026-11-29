import { describe, expect, it } from "vitest";
import { FRAME_WINDOW, FrameTimes, ResolutionScaler } from "./quality";

function feed(s: ResolutionScaler, ms: number, n: number) {
  for (let i = 0; i < n; i++) s.update(ms);
}

describe("ResolutionScaler", () => {
  it("starts at full resolution and stays there for fast frames", () => {
    const s = new ResolutionScaler();
    expect(s.scale).toBe(1);
    feed(s, 12, 200);
    expect(s.scale).toBe(1);
  });

  it("drops when frames stay slow, and never below 0.5", () => {
    const s = new ResolutionScaler();
    feed(s, 40, 20);
    expect(s.scale).toBeLessThan(1);
    feed(s, 40, 500);
    expect(s.scale).toBe(0.5);
  });

  it("one slow frame is not enough", () => {
    const s = new ResolutionScaler();
    s.update(120);
    feed(s, 12, 10);
    expect(s.scale).toBe(1);
  });

  it("recovers slowly: far slower than it dropped", () => {
    const s = new ResolutionScaler();
    feed(s, 40, 500);
    expect(s.scale).toBe(0.5);
    // One second of fast frames (about 83 frames at 12 ms) recovers nothing.
    feed(s, 12, 83);
    expect(s.scale).toBe(0.5);
    // Then it creeps up a step at a time and tops out at 1.
    feed(s, 12, 260);
    expect(s.scale).toBeGreaterThan(0.5);
    expect(s.scale).toBeLessThan(1);
    feed(s, 12, 5000);
    expect(s.scale).toBe(1);
  });

  it("a mid-speed frame resets both counters", () => {
    const s = new ResolutionScaler({ dropAfterMs: 100 });
    s.update(30);
    s.update(30);
    s.update(21); // between fast and slow
    s.update(30);
    s.update(30);
    expect(s.scale).toBe(1);
  });

  it("ignores hidden-tab pauses and junk frame times", () => {
    const s = new ResolutionScaler();
    for (const bad of [Number.NaN, -5, 0, Number.POSITIVE_INFINITY, 5000]) {
      expect(s.update(bad)).toBe(false);
    }
    expect(s.scale).toBe(1);
  });

  it("bounds a bad config", () => {
    const s = new ResolutionScaler({ min: -4, max: 9, dropStep: Number.NaN });
    feed(s, 40, 5000);
    expect(s.scale).toBeGreaterThanOrEqual(0.25);
    expect(s.scale).toBeLessThanOrEqual(1);
  });
});

describe("FrameTimes", () => {
  it("is empty and safe before any frame", () => {
    expect(new FrameTimes().percentiles(1)).toEqual({
      p50: 0,
      p95: 0,
      p99: 0,
      frames: 0,
      scale: 1,
    });
  });

  it("gives p50, p95 and p99", () => {
    const t = new FrameTimes();
    for (let i = 1; i <= 100; i++) t.record(i);
    const p = t.percentiles(0.8);
    expect(p).toMatchObject({
      p50: 50,
      p95: 95,
      p99: 99,
      frames: 100,
      scale: 0.8,
    });
  });

  it("covers only the last 300 frames", () => {
    const t = new FrameTimes();
    for (let i = 0; i < 1000; i++) t.record(500);
    for (let i = 0; i < FRAME_WINDOW; i++) t.record(10);
    const p = t.percentiles(1);
    expect(p.frames).toBe(300);
    expect(p.p99).toBe(10);
  });

  it("drops junk samples", () => {
    const t = new FrameTimes();
    t.record(Number.NaN);
    t.record(-1);
    expect(t.percentiles(1).frames).toBe(0);
  });
});

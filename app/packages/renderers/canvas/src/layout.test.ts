import { describe, expect, it } from "vitest";
import {
  checkTopology,
  edgeCount,
  isPortrait,
  layerU,
  mascotU,
  neuronCount,
  project,
  worldPos,
} from "./layout";

describe("layout", () => {
  it("picks portrait for tall hosts and honours a forced orientation", () => {
    expect(isPortrait("auto", 390, 844)).toBe(true);
    expect(isPortrait("auto", 1440, 900)).toBe(false);
    expect(isPortrait("landscape", 390, 844)).toBe(false);
    expect(isPortrait("portrait", 1440, 900)).toBe(true);
  });

  it("grows top to bottom in portrait", () => {
    const ys = [0, 1, 2, 3, 4].map((l) => {
      const p = project(
        worldPos(layerU(5, l), 0, 0, 390, 844, true),
        390,
        844,
        0,
        0,
      );
      return p.y;
    });
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(ys[4]).toBeGreaterThan(ys[0] ?? 0);
    const x = project(
      worldPos(layerU(5, 0), 0, 0, 390, 844, true),
      390,
      844,
      0,
      0,
    ).x;
    const x4 = project(
      worldPos(layerU(5, 4), 0, 0, 390, 844, true),
      390,
      844,
      0,
      0,
    ).x;
    expect(x4).toBeCloseTo(x, 5);
  });

  it("grows left to right in landscape, with the mascot past the output", () => {
    const xs = [0, 1, 2, 3, 4].map(
      (l) =>
        project(worldPos(layerU(5, l), 0, 0, 1440, 900, false), 1440, 900, 0, 0)
          .x,
    );
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    const m = project(
      worldPos(mascotU(5), 0, 0, 1440, 900, false),
      1440,
      900,
      0,
      0,
    ).x;
    expect(m).toBeGreaterThan(xs[4] ?? 0);
  });

  it("counts neurons and edges", () => {
    const t = { layers: [7, 10, 10, 6, 3] };
    expect(neuronCount(t)).toBe(36);
    expect(edgeCount(t)).toBe(70 + 100 + 60 + 18);
  });

  it("rejects a topology that cannot be drawn", () => {
    expect(() => checkTopology({ layers: [7] })).toThrow(RangeError);
    expect(() => checkTopology({ layers: [7, 0] })).toThrow(RangeError);
    expect(() => checkTopology({ layers: [7, 3] })).not.toThrow();
  });
});

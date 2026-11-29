import { describe, expect, it } from "vitest";
import {
  checkTopology,
  clampInsets,
  computeFrame,
  edgeCount,
  type FitInput,
  type Frame,
  freeArea,
  isPortrait,
  layerU,
  limitView,
  MASCOT_BOOST_LANDSCAPE,
  MASCOT_BOOST_PORTRAIT,
  MAX_PITCH,
  MAX_YAW,
  mascotBoost,
  mascotCellSize,
  mascotHalfExtent,
  mascotU,
  measure,
  neuronCount,
  parseInset,
  project,
  worldPos,
} from "./layout";

function fit(
  width: number,
  height: number,
  top: number,
  bottom: number,
  orientation: "auto" | "portrait" | "landscape" = "auto",
): { frame: Frame; input: FitInput } {
  const insets = clampInsets(top, bottom, height);
  const portrait = isPortrait(orientation, width, height);
  const input: FitInput = {
    width,
    height,
    insets,
    portrait,
    mascotHalf: mascotHalfExtent(
      mascotCellSize(width, height, insets),
      mascotBoost(portrait),
    ),
    nodeMargin: 12,
  };
  return { frame: computeFrame(input), input };
}

const PHONES: [number, number, number, number][] = [
  [360, 640, 56, 150],
  [390, 844, 64, 170],
  [412, 915, 64, 170],
  [430, 932, 70, 180],
  [390, 844, 0, 0],
];

describe("orientation", () => {
  it("picks portrait for tall hosts and honours a forced orientation", () => {
    expect(isPortrait("auto", 390, 844)).toBe(true);
    expect(isPortrait("auto", 1440, 900)).toBe(false);
    expect(isPortrait("landscape", 390, 844)).toBe(false);
    expect(isPortrait("portrait", 1440, 900)).toBe(true);
  });
});

describe("insets", () => {
  it("reads pixel lengths and treats everything else as zero", () => {
    expect(parseInset("64px")).toBe(64);
    expect(parseInset(" 12.5px ")).toBe(12.5);
    expect(parseInset("80")).toBe(80);
    for (const bad of [
      "",
      "auto",
      "-20px",
      "NaN",
      "5em",
      "calc(1px+2px)",
      "1e3px",
      null,
      undefined,
    ]) {
      expect(parseInset(bad)).toBe(0);
    }
  });

  it("never lets the insets collapse the free area", () => {
    const i = clampInsets(500, 600, 700);
    expect(700 - i.top - i.bottom).toBeGreaterThanOrEqual(280 - 0.001);
    expect(clampInsets(-5, -9, 700)).toEqual({ top: 0, bottom: 0 });
    expect(clampInsets(40, 60, 844)).toEqual({ top: 40, bottom: 60 });
    const tiny = clampInsets(100, 100, 100);
    expect(tiny.top + tiny.bottom).toBeLessThanOrEqual(1e-9);
  });
});

describe("frame fit", () => {
  it("keeps the whole picture clear of the panels and uses the free height on phones", () => {
    for (const [w, h, top, bottom] of PHONES) {
      const { frame, input } = fit(w, h, top, bottom);
      expect(frame.portrait).toBe(true);
      const area = freeArea(input);
      const b = measure(frame, input);
      expect(b.y0).toBeGreaterThanOrEqual(area.y0 - 1);
      expect(b.y1).toBeLessThanOrEqual(area.y1 + 1);
      expect(b.x0).toBeGreaterThanOrEqual(area.x0 - 1);
      expect(b.x1).toBeLessThanOrEqual(area.x1 + 1);
      // It fills most of the free area, in both directions.
      expect((b.y1 - b.y0) / (area.y1 - area.y0)).toBeGreaterThan(0.8);
      expect((b.x1 - b.x0) / (area.x1 - area.x0)).toBeGreaterThan(0.7);
    }
  });

  it("keeps nodes inside the free area at rest and at the extreme turns", () => {
    const { frame, input } = fit(390, 844, 64, 170);
    const area = freeArea(input);
    for (const yaw of [-MAX_YAW, 0, MAX_YAW]) {
      for (const want of [-MAX_PITCH, 0, MAX_PITCH]) {
        const pitch = limitView(yaw, want).pitch;
        for (let l = 0; l < 5; l++) {
          const p = project(
            worldPos(layerU(5, l), 0.9, 0.3, frame),
            frame,
            yaw,
            pitch,
          );
          expect(p.y).toBeGreaterThan(area.y0);
          expect(p.y).toBeLessThan(area.y1);
          expect(p.x).toBeGreaterThan(area.x0);
          expect(p.x).toBeLessThan(area.x1);
        }
        const m = project(worldPos(mascotU(5), 0, 0, frame), frame, yaw, pitch);
        expect(m.y).toBeLessThan(area.y1);
        expect(m.y).toBeGreaterThan(area.y0);
      }
    }
  });

  it("grows top to bottom in portrait, with the mascot past the output", () => {
    const { frame } = fit(390, 844, 64, 170);
    const ys = [0, 1, 2, 3, 4].map(
      (l) => project(worldPos(layerU(5, l), 0, 0, frame), frame, 0, 0).y,
    );
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    const m = project(worldPos(mascotU(5), 0, 0, frame), frame, 0, 0);
    expect(m.y).toBeGreaterThan(ys[4] ?? 0);
    const xs = [0, 4].map(
      (l) => project(worldPos(layerU(5, l), 0, 0, frame), frame, 0, 0).x,
    );
    expect(xs[1]).toBeCloseTo(xs[0] ?? 0, 5);
  });

  it("grows left to right in landscape and keeps clear of the bar and dock", () => {
    for (const [w, h, top, bottom] of [
      [1440, 900, 56, 120],
      [844, 390, 40, 70],
    ] as const) {
      const { frame, input } = fit(w, h, top, bottom);
      expect(frame.portrait).toBe(false);
      const xs = [0, 1, 2, 3, 4].map(
        (l) => project(worldPos(layerU(5, l), 0, 0, frame), frame, 0, 0).x,
      );
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      const m = project(worldPos(mascotU(5), 0, 0, frame), frame, 0, 0);
      expect(m.x).toBeGreaterThan(xs[4] ?? 0);
      const area = freeArea(input);
      const b = measure(frame, input);
      expect(b.y0).toBeGreaterThanOrEqual(area.y0 - 1);
      expect(b.y1).toBeLessThanOrEqual(area.y1 + 1);
      expect(b.x0).toBeGreaterThanOrEqual(-1);
      expect(b.x1).toBeLessThanOrEqual(w + 1);
    }
  });

  it("still draws when the keyboard shrinks the height", () => {
    const { frame, input } = fit(390, 340, 60, 130);
    const area = freeArea(input);
    expect(area.y1 - area.y0).toBeGreaterThanOrEqual(136 - 0.001);
    const b = measure(frame, input);
    expect(b.y0).toBeGreaterThanOrEqual(area.y0 - 1);
    expect(b.y1).toBeLessThanOrEqual(area.y1 + 1);
    expect(frame.along).toBeGreaterThan(10);
    expect(frame.across).toBeGreaterThan(30);
  });

  it("moves with the insets", () => {
    const a = fit(390, 844, 0, 0).frame;
    const b = fit(390, 844, 100, 300).frame;
    expect(b.cy).toBeLessThan(a.cy);
    expect(b.along).toBeLessThan(a.along);
  });
});

describe("limitView", () => {
  it("clamps the turn and leaves less pitch at a big yaw", () => {
    expect(limitView(5, 0).yaw).toBeCloseTo(MAX_YAW);
    expect(limitView(-5, 0).yaw).toBeCloseTo(-MAX_YAW);
    expect(limitView(0, 5).pitch).toBeCloseTo(MAX_PITCH);
    expect(limitView(MAX_YAW, 5).pitch).toBeLessThan(0.13);
    expect(limitView(0.1, -0.05)).toEqual({ yaw: 0.1, pitch: -0.05 });
  });
});

describe("counts and topology checks", () => {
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

describe("mascot boost", () => {
  it("is 1.7 in portrait and 1.15 in landscape, easing back to 1 in the tunnel", () => {
    expect(mascotBoost(true)).toBeCloseTo(MASCOT_BOOST_PORTRAIT, 6);
    expect(mascotBoost(false)).toBeCloseTo(MASCOT_BOOST_LANDSCAPE, 6);
    expect(mascotBoost(true, 1)).toBe(1);
    expect(mascotBoost(true, 0.5)).toBeCloseTo(1.35, 6);
  });
  it("copes with a blend outside 0 to 1", () => {
    expect(mascotBoost(true, 5)).toBe(1);
    expect(mascotBoost(true, -5)).toBeCloseTo(MASCOT_BOOST_PORTRAIT, 6);
  });
  it("draws at least 1.5 times today's cell at 412 by 915, with room to hop", () => {
    const insets = clampInsets(64, 170, 915);
    const base = mascotCellSize(412, 915, insets);
    expect(base).toBeLessThanOrEqual(9);
    expect(base * mascotBoost(true)).toBeGreaterThanOrEqual(1.5 * base);
    const { frame, input } = fit(412, 915, 64, 170);
    const area = freeArea(input);
    const m = project(worldPos(mascotU(5), 0, 0, frame), frame, 0, 0);
    const half = mascotHalfExtent(base, mascotBoost(true)) * m.s;
    expect(m.y + half).toBeLessThanOrEqual(area.y1 + 1);
    expect(m.x - half).toBeGreaterThanOrEqual(area.x0 - 1);
    expect(m.x + half).toBeLessThanOrEqual(area.x1 + 1);
  });
});

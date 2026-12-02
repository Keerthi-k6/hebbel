import { describe, expect, it } from "vitest";
import {
  ALONG_RATIO,
  checkTopology,
  clampInsets,
  computeFrame,
  easeInsets,
  easeOutCubic,
  edgeCount,
  type FitInput,
  type Frame,
  freeArea,
  IDLE_YAW,
  INSET_EASE_MS,
  isPortrait,
  layerU,
  limitView,
  MASCOT_BOOST_LANDSCAPE,
  MASCOT_BOOST_PORTRAIT,
  MASCOT_GAP_SHARE,
  MASCOT_GAP_U,
  MAX_PITCH,
  MAX_YAW,
  MIN_RADIUS_HIDDEN,
  MIN_RADIUS_INPUT,
  mascotBoost,
  mascotCellCap,
  mascotCellSize,
  mascotHalfExtent,
  mascotRestExtent,
  mascotU,
  measure,
  neuronCount,
  nodeRadius,
  parseInset,
  project,
  restBox,
  STRETCH_LANDSCAPE,
  STRETCH_PORTRAIT,
  worldPos,
} from "./layout";
import { V7_LOOK } from "./tiers";

function fit(
  width: number,
  height: number,
  top: number,
  bottom: number,
  orientation: "auto" | "portrait" | "landscape" = "auto",
): { frame: Frame; input: FitInput } {
  const insets = clampInsets(top, bottom, height);
  const portrait = isPortrait(orientation, width, height);
  const cell = mascotCellSize(width, height, insets);
  const boost = mascotBoost(portrait);
  const input: FitInput = {
    width,
    height,
    insets,
    portrait,
    mascotHalf: mascotHalfExtent(cell, boost),
    mascotRest: mascotRestExtent(cell, boost),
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

  it("keeps the bottom inset true while the top can absorb the clamp (P2-30)", () => {
    // The sheet-open dock at 360x640 exceeds the clamp room. The old proportional
    // clamp shrank the bottom inset too, so the fitted free area extended under the
    // sheet and the network overlapped it. The dock keeps its true size instead.
    const sheet = clampInsets(56, 348, 640);
    expect(sheet.bottom).toBe(348);
    expect(640 - sheet.bottom).toBe(292);
    expect(640 - sheet.top - sheet.bottom).toBeGreaterThanOrEqual(256 - 0.001);
    // A host smaller than its panels still keeps the floor: the top is exhausted
    // first, only then may the bottom shrink.
    const extreme = clampInsets(500, 600, 700);
    expect(extreme).toEqual({ top: 0, bottom: 420 });
    expect(700 - extreme.top - extreme.bottom).toBeGreaterThanOrEqual(
      280 - 0.001,
    );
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
      expect((b.y1 - b.y0) / (area.y1 - area.y0)).toBeGreaterThan(0.6);
      expect((b.x1 - b.x0) / (area.x1 - area.x0)).toBeGreaterThan(0.6);
    }
  });

  it("shrinks the network into the free area above the sheet at 360x640 (P2-30)", () => {
    // The sheet-open dock (the shipped cap plus the dock's own chrome) and the
    // status bar exceed the clamp room at the smallest width. The refit must fit
    // the true free area above the dock: the picture shrinks, the free area's
    // bottom stays at the dock top, and the network never reaches the sheet.
    const { frame, input } = fit(360, 640, 56, 348);
    expect(frame.portrait).toBe(true);
    expect(input.insets.bottom).toBe(348);
    const area = freeArea(input);
    expect(area.y1).toBe(640 - 348);
    const b = measure(frame, input);
    expect(b.y1).toBeLessThanOrEqual(area.y1 + 1);
    expect(b.y0).toBeGreaterThanOrEqual(area.y0 - 1);
    expect(b.x0).toBeGreaterThanOrEqual(area.x0 - 1);
    expect(b.x1).toBeLessThanOrEqual(area.x1 + 1);
  });

  it("keeps nodes inside the free area at rest and across the idle sway", () => {
    const { frame, input } = fit(390, 844, 64, 170);
    const area = freeArea(input);
    for (const yaw of [-IDLE_YAW, 0, IDLE_YAW]) {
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

const FIT_SIZES: [number, number][] = [
  [360, 640],
  [390, 844],
  [412, 915],
  [450, 980],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
  [1920, 600],
  [2576, 801],
];

describe("design fit", () => {
  for (const dock of [230, 100]) {
    it(`keeps the design, centred, inside the free area with a ${dock} px dock`, () => {
      for (const [w, h] of FIT_SIZES) {
        const { frame, input } = fit(w, h, 64, dock);
        const area = freeArea(input);
        const fw = area.x1 - area.x0;
        const fh = area.y1 - area.y0;
        const b = measure(frame, input);
        expect(b.x0, `${w}x${h}`).toBeGreaterThanOrEqual(area.x0 - 0.5);
        expect(b.x1).toBeLessThanOrEqual(area.x1 + 0.5);
        expect(b.y0).toBeGreaterThanOrEqual(area.y0 - 0.5);
        expect(b.y1).toBeLessThanOrEqual(area.y1 + 0.5);
        expect(
          Math.abs((b.x0 + b.x1) / 2 - (area.x0 + area.x1) / 2),
        ).toBeLessThan(0.03 * fw);
        expect(
          Math.abs((b.y0 + b.y1) / 2 - (area.y0 + area.y1) / 2),
        ).toBeLessThan(0.03 * fh);
        const hCov = (b.y1 - b.y0) / fh;
        const wCov = (b.x1 - b.x0) / fw;
        // P1-70: the fit fills the free area on its limiting side, the axis whose reserved box
        // comes nearest to an edge. The other side keeps the design proportions, so the old
        // "either height or width" disjunction is replaced by the fill on that one side.
        const minX = Math.min(b.x0 - area.x0, area.x1 - b.x1);
        const minY = Math.min(b.y0 - area.y0, area.y1 - b.y1);
        const heightLimits = minY <= minX;
        expect(
          (heightLimits ? hCov : wCov) >= 0.9,
          `${w}x${h} fill h=${(hCov * 100).toFixed(1)}% w=${(wCov * 100).toFixed(1)}%`,
        ).toBe(true);
        if (w >= 1440) expect(hCov).toBeGreaterThanOrEqual(0.7);
        const limit = frame.portrait ? STRETCH_PORTRAIT : STRETCH_LANDSCAPE;
        expect(frame.stretch).toBeGreaterThanOrEqual(1);
        expect(frame.stretch).toBeLessThanOrEqual(limit + 1e-9);
        // The layer gap never passes the stretch limit times the design gap.
        expect(frame.along).toBeLessThanOrEqual(
          frame.across * ALONG_RATIO * limit + 1e-6,
        );
      }
    });
  }

  it("leaves extra width as space on a wide window instead of stretching", () => {
    const wide = fit(2576, 801, 64, 100);
    const normal = fit(1440, 900, 64, 100);
    const b = measure(wide.frame, wide.input);
    expect(b.x1 - b.x0).toBeLessThan(0.5 * 2576);
    // The aspect of the box stays near the demo's, 1.2 wide to 1 tall (estimate), in both.
    for (const f of [wide, normal]) {
      const m = measure(f.frame, f.input);
      const aspect = (m.x1 - m.x0) / (m.y1 - m.y0);
      expect(aspect).toBeGreaterThan(1.05);
      expect(aspect).toBeLessThan(1.6);
    }
  });

  it("scales up until the reserved box fills the limiting side, with no cap below the fill (P1-70)", () => {
    for (const [w, h] of [
      [412, 915],
      [1440, 900],
      [1920, 600],
    ] as const) {
      const { frame, input } = fit(w, h, 64, 230);
      const area = freeArea(input);
      // One percent more scale, re-centred the way the fit centres, must overflow the free area:
      // the uniform scale is maximal, never capped below the fill.
      const bigger: Frame = {
        ...frame,
        across: frame.across * 1.01,
        along: frame.along * 1.01,
        depth: frame.depth * 1.01,
      };
      const rb = restBox(bigger, input);
      bigger.cx += (area.x0 + area.x1) / 2 - (rb.x0 + rb.x1) / 2;
      bigger.cy += (area.y0 + area.y1) / 2 - (rb.y0 + rb.y1) / 2;
      const b = measure(bigger, input);
      const over =
        b.x0 < area.x0 - 0.5 ||
        b.x1 > area.x1 + 0.5 ||
        b.y0 < area.y0 - 0.5 ||
        b.y1 > area.y1 + 0.5;
      expect(over, `${w}x${h}: a 1 percent bigger scale must not fit`).toBe(
        true,
      );
    }
  });

  it("keeps the mascot within 1.15 times the layer gap of the nearest output neuron", () => {
    for (const [w, h] of FIT_SIZES) {
      const { frame } = fit(w, h, 64, 230);
      const at = (l: number) =>
        project(worldPos(layerU(5, l), 0, 0, frame), frame, 0, 0);
      const gap = Math.hypot(at(4).x - at(3).x, at(4).y - at(3).y);
      const m = project(worldPos(mascotU(5), 0, 0, frame), frame, 0, 0);
      let near = 1e9;
      for (let k = 0; k < 3; k++) {
        const a = 0.1 + (6.2832 * k) / 3;
        const p = project(
          worldPos(
            layerU(5, 4),
            Math.cos(a) * 0.579,
            Math.sin(a) * 0.579,
            frame,
          ),
          frame,
          0,
          0,
        );
        near = Math.min(near, Math.hypot(p.x - m.x, p.y - m.y));
      }
      expect(near).toBeLessThanOrEqual(1.15 * gap);
    }
  });

  it("keeps the network at least 40 percent of the height with the keyboard open", () => {
    // Visual viewport 412 by about 520; the dock holds only the input row (about 70 px, estimate).
    const { frame, input } = fit(412, 520, 56, 70);
    const area = freeArea(input);
    const b = measure(frame, input);
    expect(b.y0).toBeGreaterThanOrEqual(area.y0 - 0.5);
    expect(b.y1).toBeLessThanOrEqual(area.y1 + 0.5);
    expect((b.y1 - b.y0) / 520).toBeGreaterThanOrEqual(0.4);
  });

  it("refuses nothing on a tiny or zero-sized area and stays finite", () => {
    const { frame } = fit(160, 200, 500, 500);
    for (const v of [frame.cx, frame.cy, frame.along, frame.across]) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });
});

describe("node size and look", () => {
  it("keeps a minimum radius, bigger for an input node", () => {
    expect(nodeRadius(1, 1, 0.1)).toBe(MIN_RADIUS_HIDDEN);
    expect(nodeRadius(0, 1, 0.1)).toBe(MIN_RADIUS_INPUT);
    expect(nodeRadius(1, 2, 1)).toBeCloseTo(7.2, 6);
    expect(nodeRadius(0, 2, 1, 1)).toBeCloseTo(18, 6);
  });

  it("pins the v7 edge and node look", () => {
    // v7: alpha .035 + .7w, width (.7 + 3.4w) * U * s, glow radius 6 (input) or 4.2. Within 10 percent.
    const within = (a: number, b: number) =>
      expect(Math.abs(a - b) / b).toBeLessThanOrEqual(0.1);
    within(V7_LOOK.edgeAlphaBase, 0.035);
    within(V7_LOOK.edgeAlphaGain, 0.7);
    within(V7_LOOK.edgeWidthBase, 0.7);
    within(V7_LOOK.edgeWidthGain, 3.4);
    within(V7_LOOK.glowInput, 6);
    within(V7_LOOK.glowHidden, 4.2);
  });
});

describe("inset easing", () => {
  it("runs from 0 to 1 and never overshoots", () => {
    expect(INSET_EASE_MS).toBe(250);
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    let prev = 0;
    for (let k = 0; k <= 1.0001; k += 0.05) {
      const v = easeOutCubic(k);
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v).toBeLessThanOrEqual(1);
      prev = v;
    }
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });

  it("clamps garbage and blends the insets", () => {
    expect(easeOutCubic(-3)).toBe(0);
    expect(easeOutCubic(9)).toBe(1);
    expect(easeOutCubic(Number.NaN)).toBe(1);
    const a = { top: 60, bottom: 100 };
    const b = { top: 60, bottom: 300 };
    expect(easeInsets(a, b, 0)).toEqual(a);
    expect(easeInsets(a, b, 1)).toEqual(b);
    const mid = easeInsets(a, b, 0.3);
    expect(mid.bottom).toBeGreaterThan(100);
    expect(mid.bottom).toBeLessThan(300);
  });
});

describe("mascot cap", () => {
  it("keeps the sprite's half height within its share of the layer gap", () => {
    const cap = mascotCellCap(84, 1.7);
    expect(4.5 * cap * 1.7).toBeCloseTo(MASCOT_GAP_SHARE * 84, 6);
    expect(mascotCellCap(0, 1.7)).toBe(3.5);
    expect(mascotCellCap(Number.NaN, 1.7)).toBe(3.5);
    expect(mascotCellCap(10, 1.7)).toBe(3.5);
  });
});

describe("mascot size (D-059b finding 3)", () => {
  // The P1-56 size list, phone sizes first: width, height, top inset, bottom inset.
  const SIZE_LIST: [number, number, number, number][] = [
    [360, 640, 64, 230],
    [390, 844, 64, 230],
    [412, 915, 64, 230],
    [430, 932, 70, 180],
    [450, 980, 64, 230],
    [1024, 768, 64, 230],
    [1280, 720, 64, 230],
    [1440, 900, 64, 230],
    [1920, 1080, 64, 230],
    [1920, 600, 64, 230],
    [2576, 801, 64, 230],
  ];

  /** The cell the renderer's refit settles on: base cell, node-margin pass, then the layer-gap cap. */
  function settledCell(w: number, h: number, top: number, bottom: number) {
    const insets = clampInsets(top, bottom, h);
    const portrait = isPortrait("auto", w, h);
    const boost = mascotBoost(portrait);
    const fitWith = (cell: number, nodeMargin: number) =>
      computeFrame({
        width: w,
        height: h,
        insets,
        portrait,
        mascotHalf: mascotHalfExtent(cell, boost),
        mascotRest: mascotRestExtent(cell, boost),
        nodeMargin,
      });
    let cell = mascotCellSize(w, h, insets);
    let frame = fitWith(cell, 12);
    const unit = Math.min(2.2, Math.max(1, frame.across / 110));
    const margin = 6 * unit + 1.5;
    if (Math.abs(margin - 12) > 0.01) frame = fitWith(cell, margin);
    const capped = Math.min(
      cell,
      mascotCellCap(MASCOT_GAP_U * frame.along, boost),
    );
    if (capped < cell) {
      cell = capped;
      frame = fitWith(cell, margin);
    }
    return { cell, boost, frame };
  }

  it("draws the overview sprite at 56 CSS px or more at every tested size", () => {
    for (const [w, h, top, bottom] of SIZE_LIST) {
      const { cell, boost } = settledCell(w, h, top, bottom);
      // The sprite grid is 9 cells; the P1-55 stage scale applies on top of this base size.
      const drawn = 9 * cell * boost;
      expect(drawn, `${w}x${h}`).toBeGreaterThanOrEqual(56);
    }
  });

  it("still keeps the mascot inside its share of the layer gap at every size (failure path)", () => {
    // The link lines to the output layer must keep showing: the sprite's half height stays
    // within its share of the output-to-mascot gap, even where the 56 px floor pushes it.
    for (const [w, h, top, bottom] of SIZE_LIST) {
      const { cell, boost, frame } = settledCell(w, h, top, bottom);
      expect(cell).toBeLessThanOrEqual(
        mascotCellCap(MASCOT_GAP_U * frame.along, boost) + 1e-9,
      );
    }
  });
});

import { describe, expect, it } from "vitest";
import { buildRoute } from "../chase";
import { mascotCells, TRAVELLER_SPAN } from "../mascot";
import { FakeCanvas, FakeClock } from "./fakes";
import { createTunnel } from "./index";
import type { ChaseSetup } from "./types";

/**
 * The arrival frame in the 2D fallback (D-059b finding 5). The finding was made on the WebGL
 * path; its fix is pinned in shader.test.ts. This file pins the same property on the fallback:
 * at arrival there is no dark disc around the traveller, only the dead-end plug may be dark.
 */
function make2D(w = 390, h = 844, dpr = 2, reducedMotion = false) {
  const canvas = new FakeCanvas({ gl: null });
  const clock = new FakeClock();
  const tunnel = createTunnel(canvas, {
    now: clock.now,
    reducedMotion,
    createCanvas: () => null,
  });
  expect(tunnel.kind).toBe("2d");
  tunnel.resize(w, h, dpr);
  return { tunnel, canvas, clock };
}

/** The dead-end plug is the one dark disc the tunnel draws, at the centre. */
const darkDiscs = (canvas: FakeCanvas) =>
  canvas.ctx2d.filledArcs.filter(
    (a) => a.r > 1 && String(a.fill).startsWith("rgb(2,"),
  );

describe("2D arrival frame", () => {
  it("draws no dark disc around the traveller at arrival", () => {
    const { tunnel, canvas } = make2D();
    tunnel.setFace([{ x: 3, y: 3, w: 3, h: 3, fill: "#3dff7a" }]);
    tunnel.draw({ progress: 1, litDepth: 1, deadEnd: false });
    expect(darkDiscs(canvas)).toEqual([]);
  });

  it("still plugs a dead end with darkness, so this test can see the disc", () => {
    const { tunnel, canvas } = make2D();
    tunnel.draw({ progress: 1, litDepth: 1, deadEnd: true });
    const plugs = darkDiscs(canvas);
    expect(plugs).toHaveLength(1);
    expect(plugs[0]?.x).toBe(0);
    expect(plugs[0]?.y).toBe(0);
  });
});

describe("2D arrival traveller size (D-064)", () => {
  /** The traveller's cells are the frame's last fillRect calls; the bbox in CSS px. */
  const drawnBox = (canvas: FakeCanvas, count: number, dpr: number) => {
    const rects = canvas.ctx2d.rects.slice(-count);
    expect(rects).toHaveLength(count);
    const xs: number[] = [];
    const ys: number[] = [];
    for (const r of rects) {
      // A recorded rect always has four numbers; the fallbacks keep strict TS happy.
      const x = r[0] ?? 0;
      const y = r[1] ?? 0;
      const w = r[2] ?? 0;
      const h = r[3] ?? 0;
      xs.push(x, x + w);
      ys.push(y, y + h);
    }
    return {
      w: (Math.max(...xs) - Math.min(...xs)) / dpr,
      h: (Math.max(...ys) - Math.min(...ys)) / dpr,
    };
  };

  const SIZES: [number, number, number][] = [
    [360, 915, 2],
    [412, 915, 2],
    [1440, 900, 1],
  ];

  it("draws the traveller's face at least 56 CSS px wide and tall at arrival, stages 0 to 3", () => {
    for (const [w, h, dpr] of SIZES) {
      for (const stage of [0, 1, 2, 3] as const) {
        const { tunnel, canvas } = make2D(w, h, dpr);
        const cells = mascotCells(stage, "awake");
        tunnel.setFace(cells, TRAVELLER_SPAN[stage]);
        tunnel.draw({ progress: 1, litDepth: 1, deadEnd: false });
        const box = drawnBox(canvas, cells.length, dpr);
        expect(box.w, `${w}x${h} stage ${stage} width`).toBeGreaterThanOrEqual(
          56,
        );
        expect(box.h, `${w}x${h} stage ${stage} height`).toBeGreaterThanOrEqual(
          56,
        );
      }
    }
  });

  it("sees a face too small to read, so the floor above is a real measure", () => {
    // Control for the measurement: a 3 by 3 face at the smallest span draws below the
    // floor, so the test cannot pass while the traveller's cells are drawn too small.
    const { tunnel, canvas } = make2D(412, 915, 2);
    const cells = [{ x: 3, y: 3, w: 3, h: 3, fill: "#3dff7a" }] as const;
    tunnel.setFace([...cells], 1);
    tunnel.draw({ progress: 1, litDepth: 1, deadEnd: false });
    const box = drawnBox(canvas, cells.length, 2);
    expect(box.w).toBeLessThan(56);
    expect(box.h).toBeLessThan(56);
  });
});

describe("2D arrival effects (D-086 step 2)", () => {
  const NODES = [
    [-300, 0, 0],
    [-165, 80, 40],
    [-30, -60, -30],
    [105, 50, 20],
    [240, -30, 10],
  ] as const;
  const ROUTE = buildRoute(NODES, { toMascot: true, mascot: [375, 0, 0] });
  const SETUP: ChaseSetup = {
    route: ROUTE,
    fail: false,
    tube: 12,
    gap: 21,
    rails: 6,
    roll: 0.06,
    fovPulse: 8,
    stage: 2,
    strong: true,
  };
  const arrived = (id: number) => ({
    progress: 1,
    litDepth: 1,
    deadEnd: false,
    chase: {
      s: ROUTE.length,
      built: ROUTE.endD + 10,
      headOn: false,
      vNorm: 0,
      arrive: {
        id,
        mood: "happy" as const,
        moodAgeMs: 0,
        fail: false,
        bright: 0.82,
        rgb: "61,255,122",
        tierIdx: 3,
      },
    },
  });

  it("draws the same effects as the GL path: flash, sparks and the posed billboard", () => {
    const { tunnel, canvas, clock } = make2D(390, 844, 2);
    tunnel.setChase?.(SETUP);
    tunnel.draw(arrived(1));
    // The flash fill is the frame's last rect, at half the flash value (T:1799).
    expect(String(canvas.ctx2d.rectStyles.at(-1))).toBe(
      "rgba(61,255,122,0.348)",
    );
    // The billboard drew the strong happy face in the page's ink.
    expect(canvas.ctx2d.rectStyles.some((s) => s === "#07100b")).toBe(true);
    // The sparks drew as world-space dashes in the tier colour and the green.
    expect(canvas.ctx2d.count("stroke")).toBeGreaterThan(30);
    // One frame later the hop squashes the billboard: popT was set at the arrival.
    clock.tick(16);
    canvas.ctx2d.scales.length = 0;
    tunnel.draw({
      progress: 1,
      litDepth: 1,
      deadEnd: false,
      chase: {
        s: ROUTE.length,
        built: ROUTE.endD + 10,
        headOn: false,
        vNorm: 0,
      },
    });
    expect(
      canvas.ctx2d.scales.some(([x, y]) => (x ?? 0) > 1 && (y ?? 0) < 1),
    ).toBe(true);
  });

  it("does not draw the billboard or the flash without an arrival", () => {
    const { tunnel, canvas } = make2D(390, 844, 2);
    tunnel.setChase?.(SETUP);
    tunnel.draw({
      progress: 1,
      litDepth: 1,
      deadEnd: false,
      chase: {
        s: ROUTE.length,
        built: ROUTE.endD + 10,
        headOn: false,
        vNorm: 0,
      },
    });
    expect(String(canvas.ctx2d.rectStyles.at(-1))).not.toContain("rgba");
    // No hop: the only scales are the glow sprites', which shrink both axes alike.
    expect(
      canvas.ctx2d.scales.some(([x, y]) => (x ?? 0) > 1 && (y ?? 0) < 1),
    ).toBe(false);
  });
});

describe("2D pull-back blend (P1-103, option 2 of D-088)", () => {
  const NODES = [
    [-300, 0, 0],
    [-165, 80, 40],
    [-30, -60, -30],
    [105, 50, 20],
    [240, -30, 10],
  ] as const;
  const ROUTE = buildRoute(NODES, { toMascot: true, mascot: [375, 0, 0] });
  const SETUP: ChaseSetup = {
    route: ROUTE,
    fail: false,
    tube: 12,
    gap: 21,
    rails: 6,
    roll: 0.06,
    fovPulse: 8,
    stage: 2,
    strong: true,
  };
  const pulling = (blend: number) => ({
    progress: 1,
    litDepth: 1,
    deadEnd: false,
    chase: {
      s: ROUTE.length,
      built: ROUTE.endD + 10,
      headOn: false,
      vNorm: 0,
      blend,
    },
  });

  /**
   * The billboard's drawn bounding box in backing pixels. Its cells are the only hex-ink
   * fillRects a chase frame draws (the tunnel's own fills are rgb() strings), so the hex
   * rects are the billboard's, whatever else the frame added.
   */
  const billboardBox = (canvas: FakeCanvas) => {
    const cells = canvas.ctx2d.rects.filter((_, i) =>
      String(canvas.ctx2d.rectStyles[i]).startsWith("#"),
    );
    const xs = cells.map((r) => r[0] ?? 0);
    const ys = cells.map((r) => r[1] ?? 0);
    return {
      w: Math.max(...xs) - Math.min(...xs),
      h: Math.max(...ys) - Math.min(...ys),
    };
  };

  it("moves the camera along the blend: the billboard recedes as it falls", () => {
    const { tunnel, canvas } = make2D(390, 844, 2);
    tunnel.setChase?.(SETUP);
    tunnel.draw(pulling(1));
    const near = billboardBox(canvas);
    canvas.ctx2d.rects.length = 0;
    canvas.ctx2d.rectStyles.length = 0;
    tunnel.draw(pulling(0));
    const far = billboardBox(canvas);
    // At the arrival pose the D-064 floor keeps the billboard large; at the rest framing,
    // 600 units back, the plain projection has shrunk it well below that.
    expect(near.w).toBeGreaterThan(200);
    expect(far.w).toBeGreaterThan(0);
    expect(far.w).toBeLessThan(near.w / 2);
    expect(far.h).toBeLessThan(near.h / 2);
  });

  it("treats an absent blend as the arrival pose, and ignores the blend under reduced motion", () => {
    const { tunnel, canvas } = make2D(390, 844, 2);
    tunnel.setChase?.(SETUP);
    tunnel.draw({
      progress: 1,
      litDepth: 1,
      deadEnd: false,
      chase: {
        s: ROUTE.length,
        built: ROUTE.endD + 10,
        headOn: false,
        vNorm: 0,
      },
    });
    const absent = billboardBox(canvas);
    canvas.ctx2d.rects.length = 0;
    canvas.ctx2d.rectStyles.length = 0;
    // Absent means 1: the same frame with the field set draws exactly the same picture.
    tunnel.draw(pulling(1));
    expect(billboardBox(canvas)).toEqual(absent);
    canvas.ctx2d.rects.length = 0;
    canvas.ctx2d.rectStyles.length = 0;
    // A falling blend does move the camera when motion is wanted.
    tunnel.draw(pulling(0.2));
    expect(billboardBox(canvas).w).toBeLessThan(absent.w);
    // Reduced motion never leaves the flight pose, whatever the blend says: its pull is
    // the opacity fade alone.
    const calm = make2D(390, 844, 2, true);
    calm.tunnel.setChase?.(SETUP);
    calm.tunnel.draw({
      progress: 1,
      litDepth: 1,
      deadEnd: false,
      chase: {
        s: ROUTE.length,
        built: ROUTE.endD + 10,
        headOn: false,
        vNorm: 0,
      },
    });
    const calmAbsent = billboardBox(calm.canvas);
    calm.canvas.ctx2d.rects.length = 0;
    calm.canvas.ctx2d.rectStyles.length = 0;
    calm.tunnel.draw(pulling(0.2));
    expect(billboardBox(calm.canvas)).toEqual(calmAbsent);
  });
});

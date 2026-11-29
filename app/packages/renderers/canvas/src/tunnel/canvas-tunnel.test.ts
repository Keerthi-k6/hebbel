import { describe, expect, it } from "vitest";
import { mascotCells, TRAVELLER_SPAN } from "../mascot";
import { FakeCanvas, FakeClock } from "./fakes";
import { createTunnel } from "./index";

/**
 * The arrival frame in the 2D fallback (D-059b finding 5). The finding was made on the WebGL
 * path; its fix is pinned in shader.test.ts. This file pins the same property on the fallback:
 * at arrival there is no dark disc around the traveller, only the dead-end plug may be dark.
 */
function make2D(w = 390, h = 844, dpr = 2) {
  const canvas = new FakeCanvas({ gl: null });
  const clock = new FakeClock();
  const tunnel = createTunnel(canvas, {
    now: clock.now,
    reducedMotion: false,
    createCanvas: () => null,
  });
  expect(tunnel.kind).toBe("2d");
  tunnel.resize(w, h, dpr);
  return { tunnel, canvas };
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

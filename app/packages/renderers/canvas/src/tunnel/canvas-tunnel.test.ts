import { describe, expect, it } from "vitest";
import { FakeCanvas, FakeClock } from "./fakes";
import { createTunnel } from "./index";

/**
 * The arrival frame in the 2D fallback (D-059b finding 5). The finding was made on the WebGL
 * path; its fix is pinned in shader.test.ts. This file pins the same property on the fallback:
 * at arrival there is no dark disc around the traveller, only the dead-end plug may be dark.
 */
function make2D() {
  const canvas = new FakeCanvas({ gl: null });
  const clock = new FakeClock();
  const tunnel = createTunnel(canvas, {
    now: clock.now,
    reducedMotion: false,
    createCanvas: () => null,
  });
  expect(tunnel.kind).toBe("2d");
  tunnel.resize(390, 844, 2);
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

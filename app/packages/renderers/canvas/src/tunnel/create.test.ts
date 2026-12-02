import { describe, expect, it, vi } from "vitest";
import { buildRoute } from "../chase";
import { FakeCanvas, FakeClock, FakeGL, type GLOptions } from "./fakes";
import { createTunnel } from "./index";
import type {
  Tunnel,
  TunnelFailure,
  TunnelOptions,
  TunnelState,
} from "./types";

const STATE: TunnelState = { progress: 0.5, litDepth: 0.6, deadEnd: false };

function make(
  glOpts: GLOptions | null = {},
  canvasOpts: ConstructorParameters<typeof FakeCanvas>[0] = {},
  options: TunnelOptions = {},
) {
  const gl = glOpts === null ? null : new FakeGL(glOpts);
  const canvas = new FakeCanvas({ gl, ...canvasOpts });
  const clock = new FakeClock();
  const failures: TunnelFailure[] = [];
  const spares: FakeCanvas[] = [];
  const tunnel = createTunnel(canvas, {
    now: clock.now,
    reducedMotion: false,
    onFailure: (f) => failures.push(f),
    createCanvas: () => {
      const c = new FakeCanvas({ gl: null });
      spares.push(c);
      return c;
    },
    ...options,
  });
  return { tunnel, canvas, gl, clock, failures, spares };
}

describe("implementation choice", () => {
  it("uses WebGL when it works, and draws through it", () => {
    const { tunnel, gl, canvas, failures } = make();
    expect(tunnel.kind).toBe("webgl");
    tunnel.resize(390, 844, 2);
    tunnel.draw(STATE);
    expect(gl?.draws).toBe(1);
    expect(canvas.listenerCount("webglcontextlost")).toBe(1);
    expect(failures).toEqual([]);
  });

  it("falls back to 2D on the same canvas when WebGL is missing, and says so once", () => {
    const { tunnel, canvas, failures } = make(null);
    expect(tunnel.kind).toBe("2d");
    expect(tunnel.canvas).toBe(canvas);
    tunnel.draw(STATE);
    tunnel.draw(STATE);
    expect(canvas.ctx2d.count("fillRect")).toBeGreaterThan(0);
    expect(failures).toHaveLength(1);
    expect(failures[0]?.reason).toBe("no-webgl");
  });

  it("falls back to 2D when getContext throws", () => {
    const { tunnel, failures } = make(null, { glThrows: true });
    expect(tunnel.kind).toBe("2d");
    expect(failures[0]?.message).toContain("webgl blocked");
  });

  it.each(["vertex", "fragment"] as const)(
    "falls back to 2D on a failed %s shader compile, on a fresh canvas",
    (stage) => {
      const { tunnel, canvas, gl, failures, spares } = make({
        failCompile: stage,
      });
      expect(tunnel.kind).toBe("2d");
      expect(failures).toHaveLength(1);
      expect(failures[0]?.reason).toBe("shader-compile");
      // The original canvas holds a WebGL context and cannot do 2D: a spare took over.
      expect(canvas.requests).not.toContain("2d");
      expect(tunnel.canvas).toBe(spares[0]);
      expect(canvas.style.display).toBe("none");
      expect(gl?.loseContextCalls).toBe(1);
      tunnel.draw(STATE);
      expect(spares[0]?.ctx2d.count("fillRect")).toBeGreaterThan(0);
    },
  );

  it("falls back to 2D on a failed program link", () => {
    const { tunnel, failures } = make({ failLink: true });
    expect(tunnel.kind).toBe("2d");
    expect(failures[0]?.reason).toBe("shader-link");
  });

  it("quality low uses 2D from the start and never asks for WebGL", () => {
    const { tunnel, canvas, failures } = make({}, {}, { quality: "low" });
    expect(tunnel.kind).toBe("2d");
    expect(canvas.requests).toEqual(["2d"]);
    expect(failures).toEqual([]);
  });

  it("reduced motion uses 2D from the start and never asks for WebGL", () => {
    const { tunnel, canvas, failures } = make({}, {}, { reducedMotion: true });
    expect(tunnel.kind).toBe("2d");
    expect(canvas.requests).toEqual(["2d"]);
    expect(failures).toEqual([]);
  });

  it("keeps WebGL when reduced motion is off and quality is normal, even after junk quality values", () => {
    const { tunnel } = make();
    tunnel.setQuality("ultra" as never);
    tunnel.setQuality(null as never);
    expect(tunnel.kind).toBe("webgl");
  });

  it("does not throw and draws nothing when not even 2D is available", () => {
    const { tunnel, canvas } = make(
      null,
      { has2d: false },
      { createCanvas: () => null },
    );
    expect(tunnel.kind).toBe("2d");
    expect(() => {
      tunnel.resize(300, 200, 1);
      tunnel.draw(STATE);
    }).not.toThrow();
    expect(canvas.ctx2d.count("fillRect")).toBe(0);
  });

  it("a callback that throws does not break the tunnel", () => {
    const canvas = new FakeCanvas({ gl: null });
    const tunnel = createTunnel(canvas, {
      reducedMotion: false,
      onFailure: () => {
        throw new Error("boom");
      },
    });
    expect(tunnel.kind).toBe("2d");
    expect(() => tunnel.draw(STATE)).not.toThrow();
  });
});

describe("switching in the middle of a flight", () => {
  it("a lost context switches to 2D at once, draws that frame, and reports once", () => {
    const { tunnel, canvas, gl, failures, spares } = make();
    tunnel.resize(390, 844, 2);
    tunnel.draw(STATE);
    expect(tunnel.kind).toBe("webgl");

    const event = canvas.fire("webglcontextlost");
    expect(event.prevented).toBe(true);
    expect(tunnel.kind).toBe("2d");
    // No blank frame: the 2D frame was drawn inside the handler, before any later draw call.
    expect(spares[0]?.ctx2d.count("fillRect")).toBeGreaterThan(0);
    expect(failures).toHaveLength(1);
    expect(failures[0]?.reason).toBe("context-lost");
    expect(canvas.listenerCount("webglcontextlost")).toBe(0);

    tunnel.draw({ ...STATE, progress: 0.8 });
    expect(gl?.draws).toBe(1);
    canvas.fire("webglcontextlost");
    expect(failures).toHaveLength(1);
  });

  it("a context that reports lost at draw time also switches, without throwing", () => {
    const { tunnel, gl, failures } = make();
    tunnel.draw(STATE);
    if (gl) gl.lost = true;
    expect(() => tunnel.draw(STATE)).not.toThrow();
    expect(tunnel.kind).toBe("2d");
    expect(failures[0]?.reason).toBe("context-lost");
  });

  it("a GL draw call that throws switches to 2D", () => {
    const { tunnel, failures, spares } = make({ throwOnDraw: true });
    expect(() => tunnel.draw(STATE)).not.toThrow();
    expect(tunnel.kind).toBe("2d");
    expect(failures).toHaveLength(1);
    expect(spares[0]?.ctx2d.count("fillRect")).toBeGreaterThan(0);
  });

  it("setQuality low switches mid-flight without a failure report", () => {
    const { tunnel, failures, spares } = make();
    tunnel.draw(STATE);
    tunnel.setQuality("low");
    expect(tunnel.kind).toBe("2d");
    expect(spares[0]?.ctx2d.count("fillRect")).toBeGreaterThan(0);
    expect(failures).toEqual([]);
    tunnel.setQuality("normal");
    expect(tunnel.kind).toBe("2d");
  });

  it("a resize redraws the last frame so the cleared canvas is never left blank", () => {
    const { tunnel, canvas } = make(null);
    tunnel.draw(STATE);
    const before = canvas.ctx2d.count("fillRect");
    tunnel.resize(500, 300, 1);
    expect(canvas.ctx2d.count("fillRect")).toBeGreaterThan(before);
  });
});

describe("resolution scale", () => {
  it("drops the WebGL backing size on slow frames and recovers slowly", () => {
    const { tunnel, canvas, clock } = make();
    tunnel.resize(400, 800, 1);
    tunnel.draw(STATE);
    expect(canvas.width).toBe(400);
    for (let i = 0; i < 60; i++) {
      clock.tick(40);
      tunnel.draw(STATE);
    }
    expect(canvas.width).toBeLessThan(400);
    expect(canvas.width).toBeGreaterThanOrEqual(200);
    expect(canvas.height).toBeGreaterThanOrEqual(400);
    const low = canvas.width;
    for (let i = 0; i < 100; i++) {
      clock.tick(12);
      tunnel.draw(STATE);
    }
    expect(canvas.width).toBeLessThanOrEqual(low + 20); // 1.2 s of fast frames: not back yet
    for (let i = 0; i < 4000; i++) {
      clock.tick(12);
      tunnel.draw(STATE);
    }
    expect(canvas.width).toBe(400);
  });

  it("never goes below half, however slow", () => {
    const { tunnel, canvas, clock } = make();
    tunnel.resize(400, 800, 1);
    for (let i = 0; i < 2000; i++) {
      clock.tick(60);
      tunnel.draw(STATE);
    }
    expect(canvas.width).toBe(200);
  });

  it("2D does not change resolution under load", () => {
    const { tunnel, canvas, clock } = make(null);
    tunnel.resize(400, 800, 1);
    for (let i = 0; i < 300; i++) {
      clock.tick(60);
      tunnel.draw(STATE);
    }
    expect(canvas.width).toBe(400);
  });

  it("a hidden-tab gap does not drop the scale", () => {
    const { tunnel, canvas, clock } = make();
    tunnel.resize(400, 800, 1);
    for (let i = 0; i < 20; i++) {
      clock.tick(i % 2 ? 10 : 8000);
      tunnel.draw(STATE);
    }
    expect(canvas.width).toBe(400);
  });
});

describe("bounds", () => {
  it("keeps the old size for NaN and clamps huge sizes and bad dpr", () => {
    const { tunnel, canvas } = make(null);
    tunnel.resize(390, 844, 2);
    expect([canvas.width, canvas.height]).toEqual([780, 1688]);
    tunnel.resize(Number.NaN, Number.POSITIVE_INFINITY, Number.NaN);
    expect([canvas.width, canvas.height]).toEqual([780, 1688]);
    tunnel.resize(1e9, 1e9, 1e9);
    expect(canvas.width).toBeLessThanOrEqual(4096);
    expect(canvas.height).toBeLessThanOrEqual(4096);
    tunnel.resize(-5, 0, -1);
    expect(canvas.width).toBeGreaterThanOrEqual(1);
    expect(canvas.height).toBeGreaterThanOrEqual(1);
  });

  it("survives junk state and look on both implementations", () => {
    for (const { tunnel } of [make(), make(null)]) {
      expect(() => {
        tunnel.setLook({ stretch: Number.NaN, color: "red" as never });
        tunnel.setLook(null as never);
        tunnel.draw({
          progress: Number.NaN,
          litDepth: -4,
          deadEnd: 3 as never,
          layers: 1e9,
        });
        tunnel.draw(null as never);
        tunnel.draw(undefined as never);
      }).not.toThrow();
    }
  });
});

describe("dispose", () => {
  it("releases the GL context, its objects and its listener, and removes the spare", () => {
    const { tunnel, canvas, gl } = make();
    tunnel.draw(STATE);
    tunnel.dispose();
    expect(canvas.listenerCount("webglcontextlost")).toBe(0);
    expect(gl?.loseContextCalls).toBe(1);
    expect(gl?.deleted).toEqual(
      expect.arrayContaining(["texture", "buffer", "program", "shader"]),
    );
    expect(() => tunnel.draw(STATE)).not.toThrow();
    expect(gl?.draws).toBe(1);
    expect(() => tunnel.dispose()).not.toThrow();
    expect(gl?.loseContextCalls).toBe(1);
  });

  it("removes the spare canvas and shows the original again after a fallback", () => {
    const { tunnel, canvas, spares } = make({ failCompile: "fragment" });
    expect(canvas.parentNode?.children).toContain(spares[0]);
    tunnel.dispose();
    expect(canvas.parentNode?.children).not.toContain(spares[0]);
    expect(canvas.style.display).toBe("");
  });

  it("a lost context after dispose does nothing", () => {
    const { tunnel, canvas, failures } = make();
    tunnel.dispose();
    canvas.fire("webglcontextlost");
    expect(failures).toEqual([]);
  });

  it("ignores every call after dispose", () => {
    const { tunnel, canvas } = make(null);
    tunnel.dispose();
    const before = canvas.ctx2d.count("fillRect");
    tunnel.setLook({ stretch: 1 });
    tunnel.resize(100, 100, 1);
    tunnel.setQuality("low");
    tunnel.draw(STATE);
    expect(canvas.ctx2d.count("fillRect")).toBe(before);
  });
});

describe("debug percentiles", () => {
  it("is undefined unless asked for", () => {
    expect(make().tunnel.debug).toBeUndefined();
  });

  it("reports p50, p95 and p99 over the last 300 frames", () => {
    const { tunnel, clock } = make(null, {}, { debug: true });
    const read = tunnel.debug;
    expect(read?.().frames).toBe(0);
    for (let i = 0; i < 400; i++) {
      clock.tick(i < 100 ? 100 : 10);
      tunnel.draw(STATE);
    }
    const p = read?.();
    expect(p?.frames).toBe(300);
    expect(p?.p50).toBe(10);
    expect(p?.p99).toBe(10);
    clock.tick(50);
    tunnel.draw(STATE);
    expect(read?.().p99).toBeGreaterThanOrEqual(10);
  });
});

describe("the look", () => {
  it("state carries the tier look and it is bounded like setLook", () => {
    const { tunnel, canvas } = make(null);
    expect(() =>
      tunnel.draw({
        ...STATE,
        look: { stretch: 9, color: [1, 0, 0], brightness: Number.NaN },
      }),
    ).not.toThrow();
    expect(canvas.ctx2d.count("fillRect")).toBeGreaterThan(0);
  });

  it("pushing the same look every frame builds no new gradients; a new colour builds one", () => {
    const { tunnel, canvas } = make(null);
    const look = {
      stretch: 0.5,
      color: [0.2, 0.9, 0.4] as [number, number, number],
    };
    tunnel.draw({ ...STATE, look });
    const g = canvas.ctx2d.gradients;
    for (let i = 0; i < 50; i++) {
      tunnel.setLook(look);
      tunnel.draw({
        ...STATE,
        progress: i / 50,
        look: { ...look, stretch: 0.5 + i / 100 },
      });
    }
    expect(canvas.ctx2d.gradients).toBe(g);
    tunnel.draw({ ...STATE, look: { color: [1, 0.2, 0.2] } });
    tunnel.draw({ ...STATE, look: { color: [1, 0.2, 0.2] } });
    expect(canvas.ctx2d.gradients).toBe(g + 1);
  });
});

describe("no per-frame allocation", () => {
  it("does not build gradients or canvases while drawing", () => {
    const { tunnel, canvas, spares } = make(null);
    tunnel.draw(STATE);
    const g = canvas.ctx2d.gradients;
    for (let i = 0; i < 50; i++) tunnel.draw({ ...STATE, progress: i / 50 });
    expect(canvas.ctx2d.gradients).toBe(g);
    expect(spares).toHaveLength(0);
  });

  it("makes no GL objects while drawing", () => {
    const { tunnel, gl } = make();
    const spy = vi.spyOn(gl as FakeGL, "createTexture");
    const spy2 = vi.spyOn(gl as FakeGL, "createBuffer");
    for (let i = 0; i < 20; i++) tunnel.draw(STATE);
    expect(spy).not.toHaveBeenCalled();
    expect(spy2).not.toHaveBeenCalled();
  });
});

// Type-only: a real canvas and document must fit the module (tsc checks this, nothing runs it).
export const _realElementsFit = (c: HTMLCanvasElement, d: Document): Tunnel =>
  createTunnel(c, { createCanvas: () => d.createElement("canvas") });

describe("traveller face", () => {
  const CELLS = [
    { x: 2, y: 2, w: 5, h: 5, fill: "#3dff7a" },
    { x: 3, y: 3, w: 1, h: 1, fill: "#07100b" },
    { x: 5, y: 3, w: 1, h: 1, fill: "#07100b" },
    { x: 3, y: 5, w: 3, h: 0.3, fill: "#07100b" },
  ];

  it("draws every face cell in the 2D fallback, and a plain body without one", () => {
    const plain = make(null);
    plain.tunnel.draw(STATE);
    const base = plain.canvas.ctx2d.count("fillRect");
    const withFace = make(null);
    withFace.tunnel.setFace(CELLS);
    withFace.tunnel.draw(STATE);
    expect(withFace.canvas.ctx2d.count("fillRect")).toBe(
      base - 1 + CELLS.length,
    );
  });

  it("keeps the face when WebGL fails mid-flight and the tunnel falls back to 2D", () => {
    const { tunnel, canvas, spares } = make();
    tunnel.setFace(CELLS);
    tunnel.draw(STATE);
    canvas.fire("webglcontextlost");
    tunnel.draw(STATE);
    expect(tunnel.kind).toBe("2d");
    expect(spares[0]?.ctx2d.count("fillRect")).toBeGreaterThanOrEqual(
      CELLS.length,
    );
  });

  it("scales the 2D face by the span, and a bad span falls back to the default", () => {
    const widest = (span: unknown) => {
      const { tunnel, canvas } = make(null);
      tunnel.setFace(CELLS, span as number);
      tunnel.draw(STATE);
      const rects = canvas.ctx2d.rects.slice(-CELLS.length);
      return Math.max(...rects.map((r) => r[2] ?? 0));
    };
    expect(widest(4.5)).toBeGreaterThan(widest(1.8));
    expect(widest(Number.NaN)).toBe(widest(1.8));
    expect(widest(99)).toBe(widest(6));
  });

  it("ignores a face that is not a list", () => {
    const { tunnel, canvas } = make(null);
    tunnel.setFace(null as never);
    tunnel.draw(STATE);
    expect(canvas.ctx2d.count("fillRect")).toBeGreaterThan(0);
  });
});

describe("the chase scene (D-068)", () => {
  const NODES = [
    [-300, 0, 0],
    [-165, 80, 40],
    [-30, -60, -30],
    [105, 50, 20],
    [240, -30, 10],
  ] as const;
  const ROUTE = buildRoute(NODES, { toMascot: true, mascot: [375, 0, 0] });
  const SETUP = {
    route: ROUTE,
    fail: false,
    tube: 12,
    gap: 21,
    rails: 6,
    roll: 0.06,
    fovPulse: 8,
    // The billboard wears the small grid, not the strong happy face, until the arrival says so.
    stage: 2,
    strong: false,
  };
  const CHASE_STATE: TunnelState = {
    progress: 0.5,
    litDepth: 1,
    deadEnd: false,
    chase: { s: 500, built: 980, headOn: true, vNorm: 1 },
  };

  it("draws on its own spare canvas when the tunnel canvas is bound to WebGL", () => {
    const { tunnel, gl, canvas, spares } = make();
    expect(tunnel.kind).toBe("webgl");
    tunnel.resize(390, 844, 2);
    tunnel.setChase?.(SETUP);
    tunnel.draw(CHASE_STATE);
    // The chase scene is plain 2D on a fresh canvas; the GL canvas is hidden and untouched.
    expect(spares.length).toBe(1);
    const spare = spares[0];
    if (!spare) throw new Error("no spare canvas");
    expect(tunnel.canvas).toBe(spare);
    expect(spare.style.display).toBe("block");
    expect(canvas.style.display).toBe("none");
    expect(spare.ctx2d.count("stroke")).toBeGreaterThan(20);
    expect(spare.ctx2d.count("fillRect")).toBeGreaterThan(0);
    expect(gl?.draws).toBe(0);
    // Back on a warp frame the spare hides and the GL canvas shows again.
    tunnel.draw(STATE);
    expect(tunnel.canvas).toBe(canvas);
    expect(spare.style.display).toBe("none");
    expect(gl?.draws).toBe(1);
    tunnel.dispose();
  });

  it("reuses the tunnel canvas when the warp already runs on 2D", () => {
    const { tunnel, canvas, spares } = make(null);
    tunnel.setChase?.(SETUP);
    tunnel.draw(CHASE_STATE);
    expect(spares).toHaveLength(0);
    expect(tunnel.canvas).toBe(canvas);
    expect(canvas.ctx2d.count("stroke")).toBeGreaterThan(20);
    tunnel.dispose();
  });

  it("falls back to the warp when a chase frame arrives without a setup", () => {
    const { tunnel, gl } = make();
    tunnel.draw({ ...CHASE_STATE, chase: undefined });
    expect(gl?.draws).toBe(1);
    // A setup that cannot be made (no spare canvas available) also keeps the warp working.
    const bare = make(null, { has2d: false }, {});
    bare.tunnel.setChase?.(SETUP);
    expect(() => bare.tunnel.draw(CHASE_STATE)).not.toThrow();
    bare.tunnel.dispose();
  });

  it("keeps the chase canvas sized with the tunnel and removes it on dispose", () => {
    const { tunnel, spares } = make();
    tunnel.resize(390, 844, 2);
    tunnel.setChase?.(SETUP);
    tunnel.draw(CHASE_STATE);
    const spare = spares[0];
    if (!spare) throw new Error("no spare canvas");
    expect(spare.width).toBe(780);
    expect(spare.height).toBe(1688);
    tunnel.dispose();
    // The spare canvas is taken out of the page on dispose.
    expect(spare.parentNode?.children).not.toContain(spare);
  });

  it("draws the arrival effects on the spare canvas too, when the warp is on WebGL", () => {
    const { tunnel, spares } = make();
    tunnel.resize(390, 844, 2);
    tunnel.setChase?.(SETUP);
    // A frontier arrival: flash .75, drawn at half of it (T:2527, T:1799).
    tunnel.draw({
      progress: 1,
      litDepth: 1,
      deadEnd: false,
      chase: {
        s: ROUTE.length,
        built: ROUTE.endD + 10,
        headOn: false,
        vNorm: 0,
        arrive: {
          id: 1,
          mood: "smug",
          moodAgeMs: 0,
          fail: false,
          bright: 1.25,
          rgb: "255,233,160",
          tierIdx: 5,
        },
      },
    });
    const spare = spares[0];
    if (!spare) throw new Error("no spare canvas");
    expect(String(spare.ctx2d.rectStyles.at(-1))).toBe(
      "rgba(255,233,160,0.375)",
    );
    // The billboard drew the smug face in the page's ink.
    expect(spare.ctx2d.rectStyles.some((s) => s === "#07100b")).toBe(true);
    tunnel.dispose();
  });
});

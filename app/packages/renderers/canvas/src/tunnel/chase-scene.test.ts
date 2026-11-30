import { describe, expect, it } from "vitest";
import {
  buildRoute,
  CHASE,
  chaseCamera,
  flightPose,
  projectPoint,
  routeAt,
} from "../chase";
import { CHASE_FX, lookFor } from "../tunnel-look";
import type { Ctx2D } from "./canvas-tunnel";
import {
  createChasePainter,
  createPassFx,
  drawTag,
  GLOW_CORE,
  newlyPassed,
  type PassStart,
  passSparksOf,
  SCANLINE,
  TAG,
  UNLIT_RGB,
} from "./chase-scene";
import type { ChaseFrameState, ChaseSetup, TunnelCanvas } from "./types";

/**
 * The per-neuron flight effects (arrival-compare item 12), pinned to the terminal page's
 * onPass (T:1824-1836) and its pass loop (T:1868-1869). One frame is 16 ms in every loop.
 */

const start = (over: Partial<PassStart> = {}): PassStart => ({
  at: [10, 20, 30],
  rgb: "61,255,122",
  sparks: 12,
  bright: 0.82,
  flare: 0.3,
  low: false,
  reduced: false,
  ...over,
});

describe("the pass burst (T:1829)", () => {
  it("bursts the tier's sparks at the neuron, at the page's speed and life", () => {
    const fx = createPassFx();
    fx.pass(start());
    expect(fx.sparks).toHaveLength(12);
    // Speed 1.2 + bright * 1.6 = 2.512 at the fine tier's brightness; every spark was
    // given a share of it.
    const fastest = Math.max(
      ...fx.sparks.map((s) => Math.hypot(s.v[0], s.v[1], s.v[2])),
    );
    expect(fastest).toBeGreaterThan(0);
    expect(fastest).toBeLessThanOrEqual(2.512 * 1.25 + 1e-9);
    // Life 700 ms: alive just before, gone just after (one frame is 16 ms).
    let ms = 0;
    while (ms <= 660) {
      fx.update(16);
      ms += 16;
    }
    expect(fx.sparks.length, "alive before 700 ms").toBeGreaterThan(0);
    while (ms <= 720) {
      fx.update(16);
      ms += 16;
    }
    expect(fx.sparks, "gone at 700 ms").toHaveLength(0);
  });

  it("thirds the burst on the low quality, and sparks nothing without a count", () => {
    const fx = createPassFx();
    fx.pass(start({ low: true }));
    expect(fx.sparks).toHaveLength(Math.ceil(12 / 3));
    const quiet = createPassFx();
    quiet.pass(start({ sparks: 0 }));
    expect(quiet.sparks).toHaveLength(0);
  });

  it("keeps bursting while the flight passes neuron after neuron", () => {
    const fx = createPassFx();
    fx.pass(start());
    fx.update(16);
    fx.pass(start({ at: [40, 20, 30] }));
    expect(fx.sparks.length).toBe(24);
  });
});

describe("the pass kick and the flare (T:1831-1835)", () => {
  it("kicks the camera on every pass and calms down again", () => {
    const fx = createPassFx();
    fx.pass(start({ flare: 0 }));
    fx.update(16);
    expect(fx.kick).toBeGreaterThan(0.1);
    let ms = 16;
    while (ms < 1200) {
      fx.update(16);
      ms += 16;
    }
    expect(fx.kick).toBeLessThan(0.01);
  });

  it("flares and flashes for a tier with flare, at a tenth of it", () => {
    const fx = createPassFx();
    fx.pass(start({ flare: 0.65 }));
    expect(fx.flare).toBeCloseTo(0.65, 10);
    expect(fx.flash).toBeCloseTo(0.065, 10);
    expect(fx.flashRgb).toBe("61,255,122");
  });

  it("holds the flare to one per 340 ms, but keeps sparking and kicking (failure path)", () => {
    const fx = createPassFx();
    fx.pass(start({ flare: 0.65 }));
    fx.update(16);
    const flareAt = fx.flare;
    fx.pass(start({ flare: 0.65 }));
    // Inside the 340 ms window: no second flare, and the flash only decays — it is not
    // raised again. The kick re-fires all the same.
    expect(fx.flare).toBeCloseTo(flareAt, 10);
    expect(fx.flash).toBeCloseTo(0.065 - 16 / 300, 10);
    for (let ms = 16; ms < 360; ms += 16) fx.update(16);
    fx.pass(start({ flare: 0.3 }));
    expect(fx.flare).toBeCloseTo(0.3, 6);
  });

  it("never flares for a tier without one, and stays calm under reduced motion", () => {
    const calm = createPassFx();
    calm.pass(start({ flare: 0 }));
    expect(calm.flare).toBe(0);
    expect(calm.flash).toBe(0);
    const reduced = createPassFx();
    reduced.pass(start({ flare: 0.65, reduced: true }));
    expect(reduced.kick).toBe(0);
    expect(reduced.flare).toBe(0);
    // The burst still fires under reduced motion (T:1829 runs before the reduceMotion bail).
    expect(reduced.sparks).toHaveLength(12);
  });

  it("decays the flash and the flare over their windows", () => {
    const fx = createPassFx();
    fx.pass(start({ flare: 0.65 }));
    fx.update(10);
    expect(fx.flare).toBeCloseTo(0.65 - 10 / 380, 10);
    expect(fx.flash).toBeCloseTo(0.065 - 10 / 300, 10);
    for (let ms = 10; ms < 420; ms += 16) fx.update(16);
    expect(fx.flare).toBe(0);
    expect(fx.flash).toBe(0);
  });
});

describe("the pass schedule (T:1868-1869)", () => {
  /** Node distances like a real route's: the input at 110, then neurons every so often. */
  const nodeD = [110, 260, 410, 560, 710, 860];

  it("passes each node once the head is within a unit of it", () => {
    expect(newlyPassed(nodeD, 110, 1)).toEqual([]);
    expect(newlyPassed(nodeD, 258, 1)).toEqual([]);
    expect(newlyPassed(nodeD, 259, 1)).toEqual([1]);
    expect(newlyPassed(nodeD, 260, 1)).toEqual([1]);
    expect(newlyPassed(nodeD, 500, 1)).toEqual([1, 2]);
    expect(newlyPassed(nodeD, 860, 1)).toEqual([1, 2, 3, 4, 5]);
  });

  it("continues from where the caller left off, and never repeats a node", () => {
    expect(newlyPassed(nodeD, 500, 1)).toEqual([1, 2]);
    expect(newlyPassed(nodeD, 500, 3)).toEqual([]);
    expect(newlyPassed(nodeD, 700, 3)).toEqual([3]);
  });

  it("stops at the first node not yet reached (failure path)", () => {
    // A head that has skipped ahead still cannot pass a node it has not reached.
    expect(newlyPassed(nodeD, 420, 1)).toEqual([1, 2]);
    expect(newlyPassed(nodeD, 420, 1)).not.toContain(3);
    expect(newlyPassed([], 900, 1)).toEqual([]);
  });
});

describe("the pass spark count (T:619-626)", () => {
  it("reads the tier's own spark count off the setup's numbers", () => {
    const tiers = Object.entries(CHASE_FX);
    expect(tiers.length).toBeGreaterThanOrEqual(5);
    for (const [name, fx] of tiers) {
      const setup = {
        route: {},
        fail: false,
        tube: fx.tube,
        gap: fx.gap,
        rails: fx.rails,
        roll: fx.roll,
        fovPulse: fx.fovPulse,
        stage: 2,
        strong: false,
      } as unknown as Parameters<typeof passSparksOf>[0];
      expect(passSparksOf(setup), name).toBe(fx.sparks);
    }
  });

  it("sparks nothing for a setup that matches no tier (failure path)", () => {
    const setup = {
      tube: 3,
      gap: 99,
      rails: 1,
      roll: 0,
      fovPulse: 0,
      stage: 2,
      strong: false,
    } as unknown as Parameters<typeof passSparksOf>[0];
    expect(passSparksOf(setup)).toBe(0);
  });
});

/**
 * The look-parity draws (D-089): the scanline layer, the answer tag, the end-of-tunnel
 * mascot and the two glow strengths, pinned to docs/demo/hebbel-terminal.html. A recording
 * 2D context stands in for the canvas; every assertion reads what the painter painted.
 */
class RecordingCtx {
  globalAlpha = 1;
  fillStyle: unknown = "";
  strokeStyle: unknown = "";
  lineWidth = 1;
  lineCap = "butt";
  globalCompositeOperation = "source-over";
  font = "";
  textAlign = "start";
  textBaseline = "alphabetic";
  /** Every fillRect with the fill style and alpha it was painted in. */
  rects: {
    x: number;
    y: number;
    w: number;
    h: number;
    fill: unknown;
    alpha: number;
  }[] = [];
  texts: { text: string; x: number; y: number }[] = [];
  rotates: number[] = [];
  translates: number[][] = [];
  gradientStops: [number, string][][] = [];

  save(): void {}
  restore(): void {}
  translate(x: number, y: number): void {
    this.translates.push([x, y]);
  }
  rotate(a: number): void {
    this.rotates.push(a);
  }
  scale(): void {}
  fillRect(x: number, y: number, w: number, h: number): void {
    this.rects.push({
      x,
      y,
      w,
      h,
      fill: this.fillStyle,
      alpha: this.globalAlpha,
    });
  }
  beginPath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  arc(): void {}
  closePath(): void {}
  fill(): void {}
  stroke(): void {}
  fillText(text: string, x: number, y: number): void {
    this.texts.push({ text, x, y });
  }
  measureText(text: string): { width: number } {
    return { width: text.length * 7.8 };
  }
  createRadialGradient(): { addColorStop: (o: number, c: string) => void } {
    const stops: [number, string][] = [];
    this.gradientStops.push(stops);
    return {
      addColorStop: (o: number, c: string) => {
        stops.push([o, c]);
      },
    };
  }
}

/** The page's world frame: the growth axis is X, one layer gap is 135, the mascot at the end. */
function makeSetup(over: Partial<ChaseSetup> = {}): ChaseSetup {
  return {
    route: buildRoute(
      [
        [0, 0, 0],
        [135, 0, 0],
        [270, 0, 0],
        [405, 0, 0],
      ],
      { toMascot: true, mascot: [540, 0, 0] },
    ),
    fail: false,
    tube: 12,
    gap: 21,
    rails: 6,
    roll: 0.06,
    fovPulse: 8,
    stage: 2,
    strong: false,
    ...over,
  };
}

const WIDTH = 412;
const HEIGHT = 812;

/** Draws one frame on a fresh painter and returns what it painted. */
function drawFrame(
  setup: ChaseSetup,
  state: Partial<ChaseFrameState> = {},
  reduced = false,
  height = HEIGHT,
): RecordingCtx {
  const ctx = new RecordingCtx();
  const canvas = { width: 0, height: 0 } as TunnelCanvas;
  const painter = createChasePainter(canvas, ctx as unknown as Ctx2D);
  painter.setBackingSize(WIDTH, height);
  painter.setSetup(setup);
  const route = setup.route;
  const s = state.s ?? route.inputD + (route.length - route.inputD) / 2;
  painter.draw(
    {
      s,
      built: state.built ?? route.endD + 4000,
      headOn: state.headOn ?? true,
      vNorm: state.vNorm ?? 0.6,
      blend: state.blend ?? 1,
      arrive: state.arrive,
    },
    lookFor("fine", { reducedMotion: reduced }),
    16,
    reduced,
    false,
  );
  return ctx;
}

describe("the page palette in the chase scene (D-089 item 1)", () => {
  it("pins the unlit tunnel structure to the page's code (T:1492)", () => {
    // var lit = d <= fly.built, col = lit ? rgb : "120,170,190";
    expect(UNLIT_RGB).toBe("120,170,190");
  });

  it("pins the tunnel density's low-quality values to the page's drawTube (T:1483)", () => {
    // var gap = fx.gap, range = lowFx ? 240 : 380, NS = lowFx ? 10 : 16, K = fx.rails;
    // The high values and the per-tier rails and gap are pinned in tunnel-look.test.ts
    // and chase.test.ts; these are the page's low-quality halves of the same line.
    expect(CHASE.tubeRange).toBe(380);
    expect(CHASE.tubeRangeLow).toBe(240);
    expect(CHASE.ringSegments).toBe(16);
    expect(CHASE.ringSegmentsLow).toBe(10);
  });

  it("pins the two glow strengths to the page's makeGlow calls (T:769-770)", () => {
    // GLOW[k] = makeGlow(rgb, 64, .35); GLOW_SOFT[k] = makeGlow(rgb, 128, .12);
    expect(GLOW_CORE.tight).toBe(0.35);
    expect(GLOW_CORE.soft).toBe(0.12);
  });

  it("draws both glow strengths in one flight frame, each where the page draws it", () => {
    const ctx = drawFrame(makeSetup());
    const cores = ctx.gradientStops.map(
      (stops) => stops.find(([o]) => o > 0 && o < 1)?.[0],
    );
    // The head's big halo, the build front and the mascot glow are GLOW_SOFT; the hot
    // head core, the beads and the node glows are GLOW.
    expect(cores).toContain(GLOW_CORE.soft);
    expect(cores).toContain(GLOW_CORE.tight);
    const tierStops = ctx.gradientStops.filter((stops) =>
      (stops[0]?.[1] ?? "").startsWith("rgba(61,255,122"),
    );
    expect(tierStops.length).toBeGreaterThan(0);
    for (const stops of tierStops) {
      expect(stops[0]).toEqual([0, "rgba(61,255,122,1)"]);
      expect(stops[2]).toEqual([1, "rgba(61,255,122,0)"]);
    }
  });
});

describe("the scanline layer (D-089 item 2)", () => {
  it("pins the layer to the page's .hero::after CSS (T:280)", () => {
    // background:repeating-linear-gradient(0deg,transparent 0 3px,rgba(0,0,0,.25) 3px 4px);
    // opacity:.55
    expect(SCANLINE.period).toBe(4);
    expect(SCANLINE.darkAt).toBe(3);
    expect(SCANLINE.alpha).toBe(0.25);
    expect(SCANLINE.opacity).toBe(0.55);
  });

  it("paints one dark row every 4 px from the 3rd pixel down, at the layer opacity", () => {
    const ctx = drawFrame(makeSetup());
    const rows = ctx.rects.filter(
      (r) => r.fill === `rgba(0,0,0,${SCANLINE.alpha})` && r.h === 1,
    );
    const want =
      Math.floor((HEIGHT - 1 - SCANLINE.darkAt) / SCANLINE.period) + 1;
    expect(rows).toHaveLength(want);
    rows.forEach((r, i) => {
      expect(r.y).toBe(SCANLINE.darkAt + i * SCANLINE.period);
      expect(r.x).toBe(0);
      expect(r.w).toBe(WIDTH);
      expect(r.alpha).toBe(SCANLINE.opacity);
    });
    expect(rows[rows.length - 1]?.y).toBeLessThan(HEIGHT);
  });

  it("keeps the scanlines under reduced motion: the layer is static, not motion", () => {
    const ctx = drawFrame(makeSetup(), {}, true);
    expect(
      ctx.rects.some((r) => r.fill === `rgba(0,0,0,${SCANLINE.alpha})`),
    ).toBe(true);
  });

  it("paints no row past the canvas (failure path)", () => {
    const ctx = drawFrame(makeSetup(), {}, false, 2);
    expect(
      ctx.rects.filter((r) => r.fill === `rgba(0,0,0,${SCANLINE.alpha})`),
    ).toHaveLength(0);
  });
});

describe("the answer tag (D-089 item 3)", () => {
  it("pins the plate to the page's .tag CSS (T:80) and its inherited body font (T:13)", () => {
    // .tag{...background:rgba(10,16,30,.94);border:1px solid #3a4a6a;padding:3px 10px;
    //   font-size:13px;letter-spacing:.12em;text-transform:uppercase;
    //   transform:translate(-50%,-190%) rotate(-3deg);white-space:nowrap...}
    expect(TAG.bg).toBe("rgba(10,16,30,.94)");
    expect(TAG.border).toBe("#3a4a6a");
    expect(TAG.fg).toBe("#d8ffe6");
    expect(TAG.fontPx).toBe(13);
    expect(TAG.tracking).toBe(0.12);
    expect(TAG.padX).toBe(10);
    expect(TAG.padY).toBe(3);
    expect(TAG.tilt).toBeCloseTo((-3 * Math.PI) / 180, 12);
    expect(TAG.lift).toBe(1.9);
    expect(TAG.font).toContain("ui-monospace");
    expect(TAG.font).toContain("monospace");
  });

  it("paints the player's answer, uppercased, on the plate over the signal head", () => {
    const setup = makeSetup({ tagText: "haskell" });
    const ctx = drawFrame(setup, {}, true);
    expect(ctx.texts.map((t) => t.text).join("")).toBe("HASKELL");
    expect(ctx.rects.some((r) => r.fill === TAG.bg)).toBe(true);
    expect(ctx.rects.some((r) => r.fill === TAG.border)).toBe(true);
    expect(ctx.rotates).toContain(TAG.tilt);
    // The plate hangs over the head: the page's translate(-50%,-190%), so the painter's
    // last translate lands on (head x, head y - 1.4 plate heights).
    const route = setup.route;
    const s = route.inputD + (route.length - route.inputD) / 2;
    const cam = chaseCamera(flightPose(route, s, "chase"), WIDTH, HEIGHT, 0);
    const head = projectPoint(cam, routeAt(route, s));
    const hgt = TAG.fontPx + TAG.padY * 2 + 2;
    const last = ctx.translates[ctx.translates.length - 1] ?? [];
    expect(last[0]).toBeCloseTo(head.x, 6);
    expect(last[1]).toBeCloseTo(head.y - hgt * (TAG.lift - 0.5), 6);
  });

  it("draws no tag without a setup text, an empty text, or after the arrival (failure paths)", () => {
    expect(drawFrame(makeSetup()).texts).toHaveLength(0);
    expect(drawFrame(makeSetup({ tagText: "" })).texts).toHaveLength(0);
    const arrived = drawFrame(makeSetup({ tagText: "haskell" }), {
      headOn: false,
    });
    expect(arrived.texts).toHaveLength(0);
  });

  it("draws the plate even when the context cannot draw text (failure path)", () => {
    const ctx = new RecordingCtx();
    ctx.fillText = undefined as unknown as RecordingCtx["fillText"];
    expect(() =>
      drawTag(ctx as unknown as Ctx2D, 10, 20, "haskell"),
    ).not.toThrow();
    expect(ctx.rects).toHaveLength(0);
  });
});

describe("the end-of-tunnel mascot (D-089 item 4)", () => {
  /** The mascot's dark face marks: only the billboard paints the page's ink on the tunnel. */
  const face = (ctx: RecordingCtx) =>
    ctx.rects.filter((r) => r.fill === "#07100b");

  it("paints the mascot at the far end from the start of the flight and mid-flight", () => {
    for (const at of ["start", "mid"] as const) {
      const route = makeSetup().route;
      const s =
        at === "start"
          ? route.inputD
          : route.inputD + (route.length - route.inputD) / 2;
      const ctx = drawFrame(makeSetup(), { s });
      expect(
        face(ctx).length,
        `at the ${at} of the flight`,
      ).toBeGreaterThanOrEqual(3);
      expect(
        ctx.rects.some((r) => r.fill === "#3dff7a"),
        `body at the ${at} of the flight`,
      ).toBe(true);
    }
  });

  it("blinks while the flight runs: the face's marks change height", () => {
    const ctx = new RecordingCtx();
    const canvas = { width: 0, height: 0 } as TunnelCanvas;
    const painter = createChasePainter(canvas, ctx as unknown as Ctx2D);
    painter.setBackingSize(WIDTH, HEIGHT);
    painter.setSetup(makeSetup());
    const seen = new Set<string>();
    for (let f = 0; f < 240; f++) {
      painter.draw(
        {
          s: makeSetup().route.inputD,
          built: makeSetup().route.endD + 4000,
          headOn: true,
          vNorm: 0,
          blend: 1,
        },
        lookFor("fine", { reducedMotion: false }),
        16,
        false,
        false,
      );
      for (const r of face(ctx)) seen.add(String(r.h));
      if (seen.size >= 2) break;
    }
    expect(
      seen.size,
      "open and shut eye marks both painted",
    ).toBeGreaterThanOrEqual(2);
  });

  it("draws no mascot on a dead end (failure path)", () => {
    const route = buildRoute(
      [
        [0, 0, 0],
        [135, 0, 0],
        [270, 0, 0],
      ],
      { toMascot: false, mascot: [540, 0, 0] },
    );
    const ctx = drawFrame(makeSetup({ route, fail: true }));
    expect(face(ctx)).toHaveLength(0);
  });
});

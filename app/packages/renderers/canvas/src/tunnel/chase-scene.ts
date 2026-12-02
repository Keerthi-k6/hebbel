import {
  CHASE,
  type ChaseCamera,
  type ChaseFrame,
  type ChasePose,
  chaseCamera,
  flightPose,
  fogAt as fogOf,
  overviewFraming,
  type Projected,
  projectPoint,
  pullBackFog,
  pullBackPose,
  routeAt,
  routeFrame,
  type Vec3,
  vadd,
  vnorm,
  vsc,
  vsub,
} from "../chase";
import { Blinker, mascotDrawCells, mascotPose } from "../mascot";
import { seeded } from "../rng";
import { ease, lerp } from "../timeline";
import { CHASE_FX } from "../tunnel-look";
import {
  createArrivalFx,
  feedGlowAlpha,
  feedLevel,
  flashAlpha,
  glowLevel,
  RING_K0,
  type Spark,
} from "./arrival-fx";
import type { Ctx2D } from "./canvas-tunnel";
import { FACE_GRID } from "./face-texture";
import type {
  ArrivalMood,
  ChaseFrameState,
  ChaseSetup,
  FaceCell,
  TunnelCanvas,
  TunnelLook,
} from "./types";

/**
 * The Follow the signal scene, ported from the terminal page's chase drawing (D-068):
 * drawTube, drawFront, drawStreaks, drawHead and the mascot billboard at the route end.
 * Plain 2D, like the page: this camera never needs WebGL. The controller hands it the route
 * once per batch and the per-frame state each frame; the maths lives in ../chase.ts.
 * The arrival effects at the billboard are the page's arrival block (D-086 step 2), and the
 * per-neuron flight effects are its onPass (item 12).
 */
export interface ChasePainter {
  readonly canvas: TunnelCanvas;
  setBackingSize(width: number, height: number): void;
  setSetup(setup: ChaseSetup | null): void;
  draw(
    state: ChaseFrameState,
    look: TunnelLook,
    dtMs: number,
    reduced: boolean,
    low: boolean,
  ): void;
  dispose(): void;
}

const TAU = Math.PI * 2;
const NEAR = CHASE.near;
/** The page's unlit tunnel structure (T:1492): pale blue-grey, lit rings take the tier colour. */
export const UNLIT_RGB = "120,170,190";
const MAX_STREAKS = 96;

/**
 * The page's two glow strengths (D-089 item 2), the makeGlow calls of T:769-770: the tight
 * GLOW at core stop .35 and the wide GLOW_SOFT at .12. The painter builds one gradient per
 * colour and strength, and draws each sprite with the strength the page draws it with.
 */
export const GLOW_CORE = { tight: 0.35, soft: 0.12 } as const;
/** The ring lives 800 ms (T:1248, T:1878). */
const RING_LIFE_MS = 800;
/** The feed glow decays over 900 ms from the arrival (T:1683). */
const FEED_MS = 900;

/**
 * The page's scanline layer over the tunnel screen (D-089 item 2), the `.hero::after` CSS
 * (docs/demo/hebbel-terminal.html T:280): a repeating gradient, 3 clear pixels then 1 dark,
 * the dark fill rgba(0,0,0,.25), the whole layer drawn at opacity .55. Static, so reduced
 * motion keeps it, and the page draws it in every state.
 */
export const SCANLINE = {
  /** Pixels from one dark row to the next (the gradient's 4px period). */
  period: 4,
  /** The dark row's offset inside the period (the gradient's 3px clear band). */
  darkAt: 3,
  /** The dark row's alpha (the gradient's rgba(0,0,0,.25)). */
  alpha: 0.25,
  /** The layer opacity the page draws the gradient with. */
  opacity: 0.55,
} as const;

/**
 * The page's tag element (D-089 item 3): the `.tag` CSS (T:80), the body font it inherits
 * (T:13) and the placeTag chase branch (T:1933) that pins it over the signal head. The
 * painter draws the plate with these values and the tests pin them to the page's code.
 */
export const TAG = {
  /** Plate fill (the page's background). */
  bg: "rgba(10,16,30,.94)",
  /** Border colour (the page's 1px solid border). */
  border: "#3a4a6a",
  /** Text colour; the page's tag inherits the body's --fg. */
  fg: "#d8ffe6",
  /** Font size in px (the page's font-size). */
  fontPx: 13,
  /** Letter spacing as a fraction of the font (the page's .12em). */
  tracking: 0.12,
  /** Padding each side, horizontal then vertical (the page's 3px 10px). */
  padX: 10,
  padY: 3,
  /** Tilt in radians (the page's rotate(-3deg)). */
  tilt: (-3 * Math.PI) / 180,
  /** How many plate heights the plate's top sits above the head (the page's -190%). */
  lift: 1.9,
  /** The monospace stack the page's body sets and the tag inherits. */
  font: 'ui-monospace,SFMono-Regular,Menlo,Consolas,"Courier New",monospace',
} as const;

interface Streak {
  d: number;
  ang: number;
  rad: number;
}

/** One batched line: colour, alpha, width and its endpoints. */
interface Line {
  rgb: string;
  a: number;
  w: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A pass spark plus its decay rate: the page's wparts entry (T:1241-1247). */
export interface PassSpark extends Spark {
  decay: number;
}

/**
 * The page's wburst (T:1241-1247): random unit velocities, biased. Like the arrival's port,
 * every spark keeps the nominal decay, so the lifetime tests can pin the burst exactly.
 */
function wburst(
  out: PassSpark[],
  rnd: () => number,
  at: Vec3,
  rgb: string,
  n: number,
  speed: number,
  size: number,
  lifeMs: number,
  bias: Vec3 | null,
): void {
  for (let k = 0; k < n; k++) {
    const v = vnorm([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]) as Vec3;
    const sp = speed * (0.35 + rnd() * 0.9);
    const dir = bias ? vnorm(vadd(v, bias)) : v;
    out.push({
      p: [at[0], at[1], at[2]],
      v: vsc(dir, sp),
      life: 1,
      decay: 1 / lifeMs,
      rgb,
      size: size * (0.6 + rnd() * 0.8),
    });
  }
}

/** What one neuron pass carries into the effects (the page's onPass arguments, T:1824-1836). */
export interface PassStart {
  /** The neuron's world point. */
  at: Vec3;
  /** The tier colour as "r,g,b". */
  rgb: string;
  /** The tier's spark count (the page's FX.sparks). */
  sparks: number;
  /** The tier's look brightness, for the burst speed. */
  bright: number;
  /** The tier's look flare; tiers without one only spark and kick. */
  flare: number;
  low: boolean;
  reduced: boolean;
}

/**
 * The per-neuron flight effects (arrival-compare item 12, the page's onPass, T:1824-1836):
 * a spark burst at each neuron passed, a camera kick, and for tiers with flare a flare and
 * a flash of .1 * flare, at most one flare per 340 ms. Pure of the canvas, so the tests run
 * headless; the painter projects and draws it.
 */
export interface PassFx {
  /** Fires one neuron pass. Anything running keeps running. */
  pass(cfg: PassStart): void;
  /** Advances the state by one frame. */
  update(dtMs: number): void;
  /** Forgets everything: a new batch starts clean. */
  reset(): void;
  /** The live pass sparks. */
  readonly sparks: readonly PassSpark[];
  /** The smoothed camera kick, 0 to 1 (the page's fly.kickS). */
  readonly kick: number;
  /** The full-screen flash value from the passes, 0 when off. */
  readonly flash: number;
  /** The flash colour as "r,g,b". */
  readonly flashRgb: string;
  /** The vanishing-point flare from the passes, 0 when off. */
  readonly flare: number;
}

/** The pass kick decays over 520 ms and smooths over 90 ms, the page's fly.kick (T:1869). */
const PASS_KICK_MS = 520;
const PASS_KICK_SMOOTH_MS = 90;
/** The pass flash decays like the arrival flash (T:1886); the flare over 380 ms (T:1887). */
const PASS_FLASH_MS = 300;
const PASS_FLARE_MS = 380;
/** At most one flare per 340 ms (T:1832). */
const PASS_FLARE_GAP_MS = 340;
/** The pass burst: speed 1.2 + bright * 1.6, size 1.3, life 700 ms (T:1829). */
const PASS_BURST_SPEED_BASE = 1.2;
const PASS_BURST_SIZE = 1.3;
const PASS_BURST_LIFE_MS = 700;

export function createPassFx(seed = 97): PassFx {
  const rnd = seeded(seed);
  let sparks: PassSpark[] = [];
  let kick = 0;
  let kickS = 0;
  let flash = 0;
  let flashRgb = "255,255,255";
  let flare = 0;
  let clock = 0;
  let lastFlareT = Number.NEGATIVE_INFINITY;
  return {
    pass(cfg) {
      const n = cfg.low ? Math.ceil(cfg.sparks / 3) : cfg.sparks;
      if (n > 0)
        wburst(
          sparks,
          rnd,
          cfg.at,
          cfg.rgb,
          n,
          PASS_BURST_SPEED_BASE + cfg.bright * 1.6,
          PASS_BURST_SIZE,
          PASS_BURST_LIFE_MS,
          null,
        );
      if (cfg.reduced) return;
      kick = 1;
      if (cfg.flare > 0 && !cfg.low && clock - lastFlareT > PASS_FLARE_GAP_MS) {
        lastFlareT = clock;
        flare = Math.max(flare, cfg.flare);
        flash = Math.max(flash, 0.1 * cfg.flare);
        flashRgb = cfg.rgb;
      }
    },
    update(dtMs) {
      const dt = Math.max(0, Math.min(100, dtMs));
      clock += dt;
      const k = dt / 16;
      const drag = 0.965 ** k;
      for (const q of sparks) {
        q.p = [q.p[0] + q.v[0] * k, q.p[1] + q.v[1] * k, q.p[2] + q.v[2] * k];
        q.v = vsc(q.v, drag);
        q.life -= dt * q.decay;
      }
      sparks = sparks.filter((q) => q.life > 0);
      kick = Math.max(0, kick - dt / PASS_KICK_MS);
      kickS += (kick - kickS) * (1 - Math.exp(-dt / PASS_KICK_SMOOTH_MS));
      flash = Math.max(0, flash - dt / PASS_FLASH_MS);
      flare = Math.max(0, flare - dt / PASS_FLARE_MS);
    },
    reset() {
      sparks = [];
      kick = 0;
      kickS = 0;
      flash = 0;
      flare = 0;
      clock = 0;
      lastFlareT = Number.NEGATIVE_INFINITY;
    },
    get sparks() {
      return sparks;
    },
    get kick() {
      return kickS;
    },
    get flash() {
      return flash;
    },
    get flashRgb() {
      return flashRgb;
    },
    get flare() {
      return flare;
    },
  };
}

/**
 * The route nodes the head has newly passed at distance `s`: the page's pass loop
 * (T:1868-1869), which counts a node once the head is within 1 unit of it. `from` is the
 * first node still to check; the result is contiguous, so the caller jumps `from` past it.
 */
export function newlyPassed(
  nodeD: readonly number[],
  s: number,
  from: number,
): number[] {
  const out: number[] = [];
  const passS = s + 1;
  for (
    let i = Math.max(0, from);
    i < nodeD.length && (nodeD[i] ?? Number.POSITIVE_INFINITY) <= passS;
    i++
  )
    out.push(i);
  return out;
}

/**
 * The per-tier spark count of the pass burst: the page's FX.sparks (T:619-626, T:1829),
 * the same table the setup's tube, gap and rails come from. The setup does not carry the
 * spark count, so the painter reads it off those numbers; an unknown setup sparks nothing.
 */
export function passSparksOf(setup: ChaseSetup): number {
  for (const fx of Object.values(CHASE_FX)) {
    if (
      fx.tube === setup.tube &&
      fx.gap === setup.gap &&
      fx.rails === setup.rails
    )
      return fx.sparks;
  }
  return 0;
}

/**
 * The page's tag plate (D-089 item 3): the `.tag` CSS (T:80) drawn on the canvas at the
 * signal head's screen position, as the page's placeTag chase branch pins it (T:1933). The
 * text is the player's own input, uppercased as the page's text-transform does. The text
 * calls are feature-detected with a narrowed type: the tunnel's Ctx2D carries the warp's
 * minimum, every real 2D context has the text calls, and a context without them draws the
 * plate only instead of throwing.
 */
export function drawTag(ctx: Ctx2D, x: number, y: number, raw: string): void {
  const g = ctx as Ctx2D & {
    font: string;
    textAlign: string;
    textBaseline: string;
    fillText?: (text: string, x: number, y: number) => void;
    measureText?: (text: string) => { width?: number } | undefined;
  };
  if (typeof g.fillText !== "function") return;
  const text = String(raw).toUpperCase();
  if (!text) return;
  const track = TAG.fontPx * TAG.tracking;
  const adv = (ch: string): number =>
    typeof g.measureText === "function"
      ? (g.measureText(ch)?.width ?? TAG.fontPx * 0.6)
      : TAG.fontPx * 0.6;
  let textW = 0;
  for (const ch of text) textW += adv(ch) + track;
  textW -= track;
  const w = textW + TAG.padX * 2 + 2;
  const hgt = TAG.fontPx + TAG.padY * 2 + 2;
  ctx.save();
  // The page's transform: translate(-50%,-190%) rotate(-3deg) — the plate centred on the
  // head's x, its top lifted 1.9 plate heights above the head, tilted about its centre.
  ctx.translate(x, y - hgt * (TAG.lift - 0.5));
  ctx.rotate(TAG.tilt);
  ctx.fillStyle = TAG.border;
  ctx.fillRect(-w / 2, -hgt / 2, w, hgt);
  ctx.fillStyle = TAG.bg;
  ctx.fillRect(-w / 2 + 1, -hgt / 2 + 1, w - 2, hgt - 2);
  g.font = `${TAG.fontPx}px ${TAG.font}`;
  g.textAlign = "left";
  g.textBaseline = "middle";
  ctx.fillStyle = TAG.fg;
  let cx = -textW / 2;
  for (const ch of text) {
    g.fillText(ch, cx, 0);
    cx += adv(ch) + track;
  }
  ctx.restore();
}

export function createChasePainter(
  canvas: TunnelCanvas,
  ctx: Ctx2D,
): ChasePainter {
  let w = canvas.width;
  let h = canvas.height;
  let setup: ChaseSetup | null = null;
  let clock = 0;
  let tierRgb = "61,255,122";
  let glow: ReturnType<Ctx2D["createRadialGradient"]> | null = null;
  let glowRgb = "";
  let glowR = 0;
  let glowCore: number = GLOW_CORE.tight;
  // The billboard mascot (D-073): the grid it wears, the strong happy flag, and the pose times.
  let bbStage: 0 | 1 | 2 | 3 | 4 = 2;
  let bbStrong = false;
  let bbMood: ArrivalMood | "think" = "think";
  let bbMoodT = 0;
  let bbPopT = -1e9;
  /** The id of the arrival kick already started, so each arrival starts once. */
  let arrivalSeen = -1;
  /** The per-neuron flight effects (the page's onPass, item 12). */
  const pass = createPassFx();
  /** The first route node still to check for a pass; the input (0) is pre-passed (T:2479). */
  let passed = 1;
  const blinker = new Blinker();
  const fx = createArrivalFx();
  const streaks: Streak[] = [];
  const lines: Line[] = [];
  const pose: ChasePose = { pos: [0, 0, 0], target: [0, 0, 0], fov: 0 };
  const cam: ChaseCamera = {
    p: [0, 0, 0],
    r: [0, 0, 0],
    u: [0, 0, 0],
    f: [0, 0, 0],
    F: 0,
    ox: 0,
    oy: 0,
  };
  const frame: ChaseFrame = {
    p: [0, 0, 0],
    t: [0, 0, 0],
    n: [0, 0, 0],
    b: [0, 0, 0],
  };
  const P: Projected = { x: 0, y: 0, z: 0, ok: false };
  const P2: Projected = { x: 0, y: 0, z: 0, ok: false };
  const tmp: [number, number, number] = [0, 0, 0];

  const rgbOf = (look: TunnelLook): string => {
    const f = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
    return `${f(look.color[0])},${f(look.color[1])},${f(look.color[2])}`;
  };

  /**
   * The page's sprite(): a soft glow, from one cached gradient per colour and strength.
   * The core stop is the page's glow strength: the tight GLOW (.35) or the wide GLOW_SOFT
   * (.12), as the page's makeGlow calls set them (T:769-770).
   */
  const sprite = (
    rgb: string,
    x: number,
    y: number,
    s: number,
    a: number,
    core: number = GLOW_CORE.tight,
  ) => {
    if (a <= 0.004 || s < 0.5) return;
    const R = Math.max(2, Math.min(w, h) / 2);
    if (!glow || glowRgb !== rgb || glowR !== R || glowCore !== core) {
      glow = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
      glow.addColorStop(0, `rgba(${rgb},1)`);
      glow.addColorStop(core, `rgba(${rgb},.35)`);
      glow.addColorStop(1, `rgba(${rgb},0)`);
      glowRgb = rgb;
      glowR = R;
      glowCore = core;
    }
    ctx.save();
    ctx.globalAlpha = Math.min(1, a);
    ctx.translate(x, y);
    ctx.scale(s / R, s / R);
    ctx.fillStyle = glow;
    ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.restore();
  };

  /** The page's bAdd(): batch the lines, one stroke per colour, alpha and width. */
  const add = (
    rgb: string,
    a: number,
    lw: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
  ) => {
    if (a <= 0.01) return;
    lines.push({ rgb, a: Math.min(1, a), w: lw, x1, y1, x2, y2 });
  };

  const flush = () => {
    ctx.lineCap = "round";
    for (const l of lines) {
      ctx.strokeStyle = `rgba(${l.rgb},${l.a})`;
      ctx.lineWidth = l.w;
      ctx.beginPath();
      ctx.moveTo(l.x1, l.y1);
      ctx.lineTo(l.x2, l.y2);
      ctx.stroke();
    }
    lines.length = 0;
  };

  const painter: ChasePainter = {
    canvas,
    setBackingSize(nw, nh) {
      if (canvas.width !== nw) canvas.width = nw;
      if (canvas.height !== nh) canvas.height = nh;
      w = nw;
      h = nh;
      glow = null;
    },
    setSetup(next) {
      setup = next;
      streaks.length = 0;
      if (!next) return;
      // A new batch: the billboard goes back to its thinking face and the arrival state clears.
      // The clamp bounds the stage before the cast keeps the grid index honest.
      bbStage = Math.max(0, Math.min(4, Math.round(next.stage))) as
        | 0
        | 1
        | 2
        | 3
        | 4;
      bbStrong = next.strong === true;
      bbMood = "think";
      bbMoodT = 0;
      bbPopT = -1e9;
      arrivalSeen = -1;
      pass.reset();
      passed = 1;
      fx.reset();
    },
    draw(state, look, dtMs, reduced, low) {
      const s = setup;
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgb(2,6,9)";
      ctx.fillRect(0, 0, w, h);
      if (!s) {
        ctx.restore();
        return;
      }
      const dt = Math.max(0, Math.min(100, dtMs));
      clock += dt;
      tierRgb = rgbOf(look);
      const R = s.route;
      // The pull blend (P1-103): 1 rides the arrival pose. Reduced motion and the low
      // quality never leave it, so their pull stays the calm opacity fade with no camera
      // move; the renderer only runs the blend down for them in the first place.
      const blend =
        reduced || low ? 1 : Math.max(0, Math.min(1, state.blend ?? 1));
      // The fog rides the same blend (T:1232): the flight window at 1 — exactly the fog
      // this replaces — and the rest distance plus the page's pads at 0.
      const fogRange = pullBackFog(blend, low);
      const fog = (z: number) => fogOf(z, fogRange.near, fogRange.far);
      // The arrival effects advance even before they start, so the state is always fresh.
      fx.update(dtMs, reduced);
      pass.update(dt);

      // The per-neuron flight effects (item 12): as the head passes each route node, sparks
      // burst there, the camera takes a kick, and a tier with flare lights the vanishing
      // point and flashes. The dead end's last node only marks the neuron (T:1828).
      const hits = newlyPassed(R.nodeD, state.s, passed);
      if (hits.length > 0) {
        passed = (hits.at(-1) ?? passed) + 1;
        for (const i of hits) {
          if (s.fail && i === R.nodes.length - 1) continue;
          const at = R.nodes[i] as Vec3;
          pass.pass({
            at,
            rgb: tierRgb,
            sparks: passSparksOf(s),
            bright: look.brightness,
            flare: look.flare,
            low,
            reduced,
          });
        }
      }

      // The pose, the page's flightPose chase branch, with the shake and roll on top.
      flightPose(R, state.s, "chase", pose);
      let fov = pose.fov;
      let roll = 0;
      if (!reduced) {
        // The page's camera kick (T:1208-1215): the arrival impulse and the per-neuron
        // pass kicks ride with the speed.
        const kick = Math.min(1, fx.kick + pass.kick);
        const A = look.shake * (0.35 * state.vNorm + 1.2 * kick) * 2.2;
        const sx =
          (Math.sin(clock * 0.037) * 0.6 +
            Math.sin(clock * 0.019 + 1.3) * 0.4) *
          A;
        const sy =
          (Math.sin(clock * 0.031 + 0.7) * 0.6 +
            Math.sin(clock * 0.023 + 2.1) * 0.4) *
          A;
        const sz = Math.sin(clock * 0.027 + 2.9) * A * 0.6;
        pose.pos = [pose.pos[0] + sx * 0.3, pose.pos[1] + sy, pose.pos[2] + sz];
        pose.target = [
          pose.target[0],
          pose.target[1] + sy * 0.4,
          pose.target[2] + sx * 0.6,
        ];
        roll =
          s.roll * Math.sin(clock / 1300) +
          s.roll * 1.5 * kick * Math.sin(clock * 0.02);
        fov += s.fovPulse * (0.55 * state.vNorm + 0.7 * kick);
      }
      pose.fov = fov;
      // The pull-back (P1-103, option 2 of D-088): past the arrival the camera blends from
      // the flight pose to the rest framing along the page's updateCamera (T:1220-1233),
      // and the roll fades with the blend (T:1229).
      if (blend < 1) pullBackPose(pose, overviewFraming(R), blend, pose);
      chaseCamera(pose, w, h, roll * blend, cam);

      // The arrival kick (D-086 step 2): started once, on the frame that lands the signal,
      // in the same step as the renderer's mood change and onSignalArrived.
      const kickState = state.arrive;
      if (kickState && kickState.id !== arrivalSeen) {
        arrivalSeen = kickState.id;
        const at: Vec3 = kickState.fail
          ? routeAt(R, state.s)
          : routeAt(R, R.length);
        fx.start({
          fail: kickState.fail,
          rgb: kickState.rgb,
          bright: kickState.bright,
          tierIdx: kickState.tierIdx,
          low,
          reduced,
          at,
          toCam: vnorm(vsub(cam.p, at)),
          t1: R.t1,
        });
        bbMood = kickState.mood;
        bbMoodT = clock - Math.max(0, kickState.moodAgeMs);
        // A dead end never hops: no popT, so the pose stays at rest (T:2548).
        if (!kickState.fail) bbPopT = clock;
      }

      // The tube: rings and spiral rails around the route, lit up to the build front.
      const camS = state.s - CHASE.camLag;
      const gap = Math.max(4, s.gap);
      const range = low ? CHASE.tubeRangeLow : CHASE.tubeRange;
      const NS = low ? CHASE.ringSegmentsLow : CHASE.ringSegments;
      const K = Math.max(0, Math.round(s.rails));
      const bright = look.brightness;
      const white = bright > 0.9;
      const startD = Math.max(camS + 3, R.inputD - 25);
      const endD = Math.min(camS + range, R.endD - (s.fail ? 0 : 14));
      let prevRail: ([number, number] | null)[] | null = null;
      if (bright > 0.005) {
        for (let d = Math.ceil(startD / gap) * gap; d <= endD; d += gap) {
          routeFrame(R, d, frame);
          projectPoint(cam, frame.p, P);
          if (!P.ok || P.z <= NEAR + 3) {
            prevRail = null;
            continue;
          }
          const z = P.z;
          const fg = fog(z) * Math.max(0, Math.min(1, (z - NEAR - 3) / 30));
          const k = cam.F / z;
          const rr = s.tube * (1 + 0.12 * Math.sin(d * 0.045 - clock * 0.006));
          const lit = d <= state.built;
          const col = lit ? tierRgb : UNLIT_RGB;
          const a = bright * fg * 0.5 * (lit ? 1.15 : 0.1);
          if (a < 0.01) {
            prevRail = null;
            continue;
          }
          const lw = Math.max(0.6, Math.min(5, 0.9 * k * (s.tube / 10)));
          // The ring.
          let px = 0;
          let py = 0;
          let ok = false;
          for (let j = 0; j <= NS; j++) {
            const ang = (j / NS) * TAU;
            pointOn(frame, rr, ang, tmp);
            projectPoint(cam, tmp, P2);
            if (!P2.ok) {
              ok = false;
              continue;
            }
            if (ok) {
              add(col, a, lw, px, py, P2.x, P2.y);
              if (white && lit)
                add(
                  "255,255,255",
                  a * 0.3,
                  Math.max(0.5, lw * 0.4),
                  px,
                  py,
                  P2.x,
                  P2.y,
                );
            }
            px = P2.x;
            py = P2.y;
            ok = true;
          }
          // The spiral rails, joined ring to ring.
          const rail: ([number, number] | null)[] = [];
          for (let j = 0; j < K; j++) {
            const ang = (j / K) * TAU + d * 0.012;
            pointOn(frame, rr, ang, tmp);
            projectPoint(cam, tmp, P2);
            if (!P2.ok) {
              rail.push(null);
              continue;
            }
            rail.push([P2.x, P2.y]);
            const prev = prevRail?.[j];
            if (prev) add(col, a * 1.3, lw * 1.2, prev[0], prev[1], P2.x, P2.y);
          }
          prevRail = rail;
        }
        flush();
        // The build front: one bright ring where the route is being laid.
        if (state.built > R.inputD + 1 && state.built < R.endD - 1) {
          routeFrame(R, state.built, frame);
          projectPoint(cam, frame.p, P);
          if (P.ok && P.z > NEAR + 3) {
            const fg = Math.max(0.35, fog(P.z));
            const k = cam.F / P.z;
            const rr = s.tube * CHASE.frontScale;
            const lw = Math.max(1, Math.min(8, 1.6 * k * (s.tube / 10)));
            const a = Math.min(1, bright + 0.2) * fg;
            let px = 0;
            let py = 0;
            let ok = false;
            for (let j = 0; j <= 20; j++) {
              const ang = (j / 20) * TAU;
              pointOn(frame, rr, ang, tmp);
              projectPoint(cam, tmp, P2);
              if (!P2.ok) {
                ok = false;
                continue;
              }
              if (ok) {
                add(
                  tierRgb,
                  0.35 * a,
                  Math.min(30, lw * 3.5),
                  px,
                  py,
                  P2.x,
                  P2.y,
                );
                add("255,255,255", 0.9 * a, lw, px, py, P2.x, P2.y);
              }
              px = P2.x;
              py = P2.y;
              ok = true;
            }
            flush();
            sprite(
              tierRgb,
              P.x,
              P.y,
              Math.min((Math.min(w, h) / 2) * 0.5, rr * 3 * k),
              0.8 * a,
              // The page's drawFront lights the build front with GLOW_SOFT (T:1537).
              GLOW_CORE.soft,
            );
          }
        }
        // Beads of light running along the rails, skipped on the low quality.
        if (!low) {
          const beadSpan = gap * 2;
          const phase = (clock * 0.05 * (1 + bright)) % beadSpan;
          for (
            let d = Math.ceil(startD / beadSpan) * beadSpan + phase;
            d <= Math.min(endD, state.built);
            d += beadSpan
          ) {
            routeFrame(R, d, frame);
            for (let j = 0; j < K; j += 2) {
              const ang = (j / K) * TAU + d * 0.012;
              pointOn(frame, s.tube, ang, tmp);
              projectPoint(cam, tmp, P2);
              if (!P2.ok || P2.z <= NEAR + 4) continue;
              sprite(
                tierRgb,
                P2.x,
                P2.y,
                Math.min(40, (2.2 * cam.F) / P2.z),
                bright *
                  fog(P2.z) *
                  Math.max(0, Math.min(1, (P2.z - NEAR) / 30)) *
                  0.9,
              );
            }
          }
        }
      }

      // The lit neurons on the route: soft glows, bright cores once the route reaches them.
      for (let i = 0; i < R.nodes.length; i++) {
        const nd = R.nodeD[i] ?? 0;
        if (nd > state.built + 1) continue;
        projectPoint(cam, R.nodes[i] as Vec3, P);
        if (!P.ok || P.z <= NEAR + 4) continue;
        const px = cam.F / P.z;
        const fg = Math.max(0.3, fog(P.z));
        sprite(
          tierRgb,
          P.x,
          P.y,
          Math.min(46, 9 * px),
          fg * (0.5 + 0.5 * bright),
        );
        ctx.globalAlpha = Math.min(1, fg * (0.4 + 0.6 * bright));
        ctx.fillStyle = `rgb(${tierRgb})`;
        const sz = Math.max(1.5, Math.min(26, 3.4 * px));
        ctx.fillRect(P.x - sz / 2, P.y - sz / 2, sz, sz);
        ctx.globalAlpha = 1;
      }

      // Streaks of speed past the camera, the page's updateStreaks and drawStreaks.
      if (!reduced) {
        const want = Math.min(MAX_STREAKS, low ? 16 : look.streaks);
        const base = camS;
        while (streaks.length < want)
          streaks.push({
            d: base + 40 + Math.random() * 360,
            ang: Math.random() * TAU,
            rad: s.tube * (0.25 + Math.random() * 1.6),
          });
        streaks.length = want;
        const len = 4 + 22 * state.vNorm * Math.min(1.2, bright);
        for (let i = 0; i < streaks.length; i++) {
          const st = streaks[i];
          if (
            st &&
            (st.d < base - 4 || st.d > base + 440 || st.d > R.length + 30)
          ) {
            st.d = base + 70 + Math.random() * 340;
            st.ang = Math.random() * TAU;
            st.rad = s.tube * (0.25 + Math.random() * 1.6);
            if (st.d > R.length + 30)
              st.d =
                base +
                20 +
                Math.random() * Math.max(10, R.length + 30 - base - 20);
          }
          if (!st) continue;
          routeFrame(R, st.d, frame);
          pointOn(frame, st.rad, st.ang, tmp);
          projectPoint(cam, tmp, P);
          if (!P.ok) continue;
          const tail: Vec3 = [
            tmp[0] - frame.t[0] * len,
            tmp[1] - frame.t[1] * len,
            tmp[2] - frame.t[2] * len,
          ];
          projectPoint(cam, tail, P2);
          if (!P2.ok) continue;
          const fg = fog(P.z) * Math.max(0, Math.min(1, (P2.z - NEAR) / 15));
          const a =
            fg * (0.2 + 0.8 * state.vNorm) * (i % 3 === 0 ? 1 : 0.6) * 0.6;
          add(
            i % 4 === 0 ? "255,255,255" : tierRgb,
            a,
            Math.max(0.6, Math.min(3, 0.9 * (cam.F / P.z) * 0.5)),
            P2.x,
            P2.y,
            P.x,
            P.y,
          );
        }
        flush();
      }

      // The signal head and its trail, the page's drawHead chase branch.
      if (state.headOn) {
        routeAt(R, state.s, tmp);
        projectPoint(cam, tmp, P);
        if (P.ok) {
          const px = cam.F / P.z;
          let prev: [number, number] | null = null;
          const tp: [number, number, number] = [0, 0, 0];
          for (let i = 0; i <= CHASE.headTrail; i++) {
            routeAt(R, state.s - i * CHASE.headTrailStep, tp);
            projectPoint(cam, tp, P2);
            if (!P2.ok) {
              prev = null;
              continue;
            }
            if (prev)
              add(
                tierRgb,
                (1 - i / (CHASE.headTrail + 1)) * 0.85,
                Math.max(
                  0.8,
                  Math.min(26, 3.4 * (1 - i / 14) * (cam.F / P2.z)),
                ),
                prev[0],
                prev[1],
                P2.x,
                P2.y,
              );
            prev = [P2.x, P2.y];
          }
          flush();
          const minD = Math.min(w, h);
          sprite(
            tierRgb,
            P.x,
            P.y,
            Math.min(minD * 0.4, 16 * px * (0.7 + 0.5 * bright)),
            0.9 + look.flare * 0.1,
            // The page's drawHead chase branch: the big halo is GLOW_SOFT, the hot core
            // the tight GLOW (T:1594-1595).
            GLOW_CORE.soft,
          );
          sprite(tierRgb, P.x, P.y, Math.min(minD * 0.2, 7 * px), 1);
          ctx.globalAlpha = 1;
          ctx.fillStyle = "#fff";
          const sz = Math.max(3, Math.min(40, 2.4 * px));
          ctx.fillRect(P.x - sz / 2, P.y - sz / 2, sz, sz);
        }
      }

      // The arrival and pass sparks, the page's drawWorldParts (T:1602-1610): world-space
      // dashes. The pass sparks come from the per-neuron bursts (item 12).
      for (const q of fx.sparks) {
        projectPoint(cam, q.p, P);
        if (!P.ok || P.z <= NEAR + 1) continue;
        const sz = Math.max(1, Math.min(46, q.size * (cam.F / P.z)));
        const a =
          Math.max(0, Math.min(1, q.life)) *
          Math.max(0, Math.min(1, (P.z - NEAR) / 20)) *
          Math.max(0.4, fog(P.z));
        add(q.rgb, a, sz, P.x - sz / 2, P.y, P.x + sz / 2, P.y);
      }
      for (const q of pass.sparks) {
        projectPoint(cam, q.p, P);
        if (!P.ok || P.z <= NEAR + 1) continue;
        const sz = Math.max(1, Math.min(46, q.size * (cam.F / P.z)));
        const a =
          Math.max(0, Math.min(1, q.life)) *
          Math.max(0, Math.min(1, (P.z - NEAR) / 20)) *
          Math.max(0.4, fog(P.z));
        add(q.rgb, a, sz, P.x - sz / 2, P.y, P.x + sz / 2, P.y);
      }
      flush();
      // The tier ring, the page's drawRings (T:1611-1619).
      const ring = fx.ring;
      if (ring) {
        const k = ring.ageMs / RING_LIFE_MS;
        if (k >= 0 && k <= 1) {
          projectPoint(cam, ring.p, P);
          if (P.ok && P.z > NEAR) {
            const sc = Math.max(0.3, Math.min(4, cam.F / P.z / RING_K0));
            ctx.strokeStyle = `rgba(${ring.rgb},${(1 - k) * 0.8})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(P.x, P.y, ring.max * sc * ease(k), 0, TAU);
            ctx.stroke();
          }
        }
      }

      // The scanline layer (D-089 item 2), the page's .hero::after over the tunnel screen
      // (T:280): 3 clear pixels, then 1 dark at .25, the layer at .55. The page's CSS
      // overlay sits above the whole picture; the painter draws it under the billboard,
      // the arrival flash and the tag, so those keep painting last (the D-086 step-2
      // tests pin the frame's final fill) — the differences are imperceptible.
      ctx.globalAlpha = SCANLINE.opacity;
      ctx.fillStyle = `rgba(0,0,0,${SCANLINE.alpha})`;
      for (let y = SCANLINE.darkAt; y < h; y += SCANLINE.period)
        ctx.fillRect(0, y, w, 1);
      ctx.globalAlpha = 1;

      // The mascot at the route end: the live mascot, posed and blinking, never a dark disc
      // behind it. The page's drawMascotGlow and paintMascot (T:1669-1692).
      if (!s.fail) {
        routeAt(R, R.length, tmp);
        projectPoint(cam, tmp, P);
        if (P.ok && P.z > NEAR + 2) {
          const minD = Math.min(w, h);
          const base = (CHASE.mascotCell * cam.F) / P.z;
          if (base * FACE_GRID <= minD * 1.6) {
            const fg = Math.max(0.55, fog(P.z));
            // The feed glow (T:1680-1686): the tier colour while the feed decays over 900 ms.
            // It replaces the old 320 ms flare lift.
            const feed = feedLevel(clock, bbPopT, FEED_MS);
            const lvl = glowLevel(bbStage, bbMood);
            sprite(
              tierRgb,
              P.x,
              P.y,
              Math.min(minD * 1.2, base * 9),
              feedGlowAlpha(lvl, feed, fg),
              // The page's drawMascotGlow lights the mascot with GLOW_SOFT (T:1683).
              GLOW_CORE.soft,
            );
            // The posed mascot (T:1669-1678): the arrival hop, the mood accent and the blink.
            const hop = mascotPose({
              mood: bbMood,
              t: clock,
              moodT: bbMoodT,
              popT: bbPopT,
              reducedMotion: reduced,
            });
            const blink = blinker.look(clock, bbMood, reduced);
            const cells = mascotDrawCells(bbStage, bbMood, {
              blink,
              strong: bbStrong,
            });
            // The D-064 floor holds on the flight; along the pull the mascot recedes with
            // the camera, so the floor gives way to the plain projection as the blend falls.
            const cell = lerp(base, billboardCell(base, cells), blend);
            const x0 = -4.5 * cell;
            const y0 = -8 * cell;
            ctx.save();
            ctx.globalAlpha = fg;
            ctx.translate(P.x + hop.ox * cell, P.y + (hop.oy + 3.5) * cell);
            if (hop.rot) ctx.rotate(hop.rot);
            if (hop.sx !== 1 || hop.sy !== 1) ctx.scale(hop.sx, hop.sy);
            for (const c of cells) {
              ctx.fillStyle = c.fill;
              ctx.fillRect(
                x0 + c.x * cell,
                y0 + c.y * cell,
                Math.max(1, c.w * cell),
                Math.max(1, c.h * cell),
              );
            }
            ctx.restore();
          }
        }
      }
      // The pass flare (item 12), the page's drawPost flare block (T:1792-1797): a glow of
      // the tier colour across the horizon and a white core at the vanishing point. The
      // page draws flat image sprites; the painter has only its radial glow, so the beam
      // becomes two soft glows.
      if (pass.flare > 0.01) {
        const fa = pass.flare;
        const minD = Math.min(w, h);
        sprite(tierRgb, w / 2, cam.oy, minD * 0.7, 0.35 * fa);
        sprite("255,255,255", w / 2, cam.oy, minD * 0.36, 0.5 * fa);
      }
      // The arrival and pass flashes, the page's drawPost (T:1799, T:1886): a full-screen
      // additive fill at half the flash value.
      const flash = Math.max(fx.flash, pass.flash);
      if (flash > 0.01) {
        const rgb = pass.flash > fx.flash ? pass.flashRgb : fx.flashRgb;
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = `rgba(${rgb},${flashAlpha(flash)})`;
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = "source-over";
      }
      // The answer tag (D-089 item 3), the page's tag element on its chase flight: shown
      // from the flight's start (T:2495) to the arrival, where the page hides it again
      // (T:2525), so it rides state.headOn. It sits over the signal head, where the page's
      // placeTag chase branch pins it (T:1933), and above the scanlines (the page's
      // z-index 2 over the ::after layer's 1).
      const tag = typeof s.tagText === "string" ? s.tagText : "";
      if (state.headOn && tag) {
        routeAt(R, state.s, tmp);
        projectPoint(cam, tmp, P);
        if (P.ok && P.z > NEAR) drawTag(ctx, P.x, P.y, tag);
      }
      ctx.restore();
    },
    dispose() {
      glow = null;
      setup = null;
      streaks.length = 0;
      lines.length = 0;
      fx.reset();
      pass.reset();
      passed = 1;
      bbPopT = -1e9;
      bbMood = "think";
      bbMoodT = 0;
      arrivalSeen = -1;
    },
  };
  return painter;
}

/** A point on the ring circle: centre plus the normal plane scaled by cos and sin. */
function pointOn(
  frame: ChaseFrame,
  radius: number,
  ang: number,
  out: [number, number, number],
): void {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  out[0] = frame.p[0] + (frame.n[0] * c + frame.b[0] * s) * radius;
  out[1] = frame.p[1] + (frame.n[1] * c + frame.b[1] * s) * radius;
  out[2] = frame.p[2] + (frame.n[2] * c + frame.b[2] * s) * radius;
}

/**
 * The D-064 floor for the billboard, extended to the hop: the painted bounding box of the
 * lit cells stays at least 56 CSS px wide and tall through the whole hop — at the deepest
 * squash (sy .8 at 140 ms, T:1644) and at the narrowest stretch (sx .9, T:1645). `base` is
 * the projected cell size in CSS px; the cell is scaled, never the grid, as the overview's
 * draw does.
 */
export function billboardCell(
  base: number,
  cells: readonly FaceCell[],
): number {
  let x0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const c of cells) {
    x0 = Math.min(x0, c.x);
    x1 = Math.max(x1, c.x + c.w);
    y0 = Math.min(y0, c.y);
    y1 = Math.max(y1, c.y + c.h);
  }
  const wide = Math.max(1, x1 - x0);
  const high = Math.max(1, y1 - y0);
  return Math.max(base, 56 / (0.8 * high), 56 / (0.9 * wide));
}

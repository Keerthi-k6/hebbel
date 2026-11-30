/**
 * The arrival effects of the chase scene, ported from the terminal page's arrival block
 * (D-086 step 2, T:2524-2531): the full-screen flash, the two world-space spark bursts, the
 * tier ring and the camera kick. One job: it holds the state and advances it; the painter
 * projects and draws it. Pure of the canvas, so the parity tests run headless.
 */
import { type Vec3, vadd, vnorm, vsc } from "../chase";
import { seeded } from "../rng";

/** The page's flash fill: the full-screen alpha is half the flash value (T:1799). */
export function flashAlpha(flash: number): number {
  return flash * 0.5;
}

/** The feed glow's remaining strength after `ms` past the arrival (T:1680-1686). */
export function feedLevel(clock: number, popT: number, ms = 900): number {
  return Math.max(0, Math.min(1, 1 - (clock - popT) / ms));
}

/** The feed glow's alpha behind the mascot: the mood's base level plus the feed, fogged. */
export function feedGlowAlpha(lvl: number, feed: number, fog: number): number {
  return (lvl + 0.8 * feed) * fog;
}

/** The billboard glow's base level, the page's drawMascotGlow (T:1683). */
export function glowLevel(stage: number, mood: string): number {
  return mood === "sad" ? 0.12 : stage >= 3 ? 0.32 : 0.2;
}

/** The page's ring scale: the projected radius in units of the overview camera's (T:1235, T:1615). */
export const RING_K0 = 500 / 600;

export interface ArrivalNumbers {
  /** Burst 1: the tier-coloured sparks at the mascot (T:2528). */
  burst1: number;
  speed1: number;
  size1: number;
  life1: number;
  /** Burst 2: the green sparks (T:2529). */
  burst2: number;
  speed2: number;
  size2: number;
  life2: number;
  /** The full-screen flash value; the fill draws at half of it (T:2527, T:1799). */
  flash: number;
  /** The tier ring, only from the fine tier up (T:2530). */
  ring: boolean;
  /** Ring radius in world units, 60*U, 90*U for frontier. */
  ringRadius: number;
}

/** The page's FX.sparks per tier index (T:619-626): slop 4 to frontier 28. Hall has none. */
const SPARKS: readonly number[] = [0, 4, 8, 12, 18, 28];

/**
 * The arrival numbers for one tier, value for value from the page: the tier index is the
 * reference's (slop 1 to frontier 5), bright the tier's look brightness. The low quality
 * halves the bursts (T:2528-2529).
 */
export function arrivalNumbers(
  tierIdx: number,
  bright: number,
  low: boolean,
): ArrivalNumbers {
  const sparks = SPARKS[tierIdx] ?? 0;
  return {
    burst1: low ? 12 : 18 + sparks,
    speed1: 1.6 + bright * 1.6,
    size1: 2.6,
    life1: 1300,
    burst2: low ? 6 : 12,
    speed2: 1.4,
    size2: 3,
    life2: 1100,
    flash: 0.45 + 0.3 * Math.min(1, bright),
    ring: tierIdx >= 3,
    ringRadius: tierIdx >= 3 ? 60 * (tierIdx === 5 ? 1.5 : 1) : 0,
  };
}

/** The dead end's own numbers, from the page's glitch block (T:2543-2545). */
export function deadEndNumbers(low: boolean): {
  burst1: number;
  speed1: number;
  size1: number;
  life1: number;
  burst2: number;
  speed2: number;
  size2: number;
  life2: number;
  flash: number;
} {
  return {
    burst1: low ? 14 : 36,
    speed1: 2.4,
    size1: 2.2,
    life1: 1300,
    burst2: low ? 4 : 10,
    speed2: 1.8,
    size2: 1.4,
    life2: 800,
    flash: 0.3,
  };
}

/** The dead end's flash colour, the page's TIERS.hall.rgb (T:2543). */
export const DEAD_END_RGB = "255,79,216";
/** Burst 2's green, the page's own constant (T:2529). */
export const GREEN_RGB = "61,255,122";

/** One world-space spark, the page's wparts entry (T:1241-1247). */
export interface Spark {
  p: Vec3;
  v: Vec3;
  /** Remaining life as a fraction, 1 to 0. */
  life: number;
  rgb: string;
  size: number;
}

/** What starts one arrival. The painter fills this in from the kick and its own camera. */
export interface ArrivalStart {
  fail: boolean;
  /** The tier colour as "r,g,b", or the dead end's pink. */
  rgb: string;
  /** The tier's look brightness, 0 to 1.5. */
  bright: number;
  /** The reference's tier index (slop 1 to frontier 5). */
  tierIdx: number;
  low: boolean;
  reduced: boolean;
  /** The mascot point on a success, the head on a dead end, in world units. */
  at: Vec3;
  /** Unit vector from the arrival point to the camera: the bursts' bias. */
  toCam: Vec3;
  /** The route's end tangent: the dead end's burst bias (T:2544). */
  t1: Vec3;
}

/** The ring while it lives, with its age in ms (T:1248, T:1878). */
export interface ArrivalRing {
  p: Vec3;
  rgb: string;
  max: number;
  ageMs: number;
}

const RING_LIFE_MS = 800;

/** The flash, the two bursts, the ring and the kick of one arrival. Created fresh per batch. */
export interface ArrivalFx {
  /** Starts the effects of one arrival. Anything running is replaced. */
  start(cfg: ArrivalStart): void;
  /** Advances the state by one frame. */
  update(dtMs: number, reduced: boolean): void;
  /** Forgets everything: a new batch starts clean. */
  reset(): void;
  /** The full-screen flash value, 0 when off. */
  readonly flash: number;
  /** The flash colour as "r,g,b". */
  readonly flashRgb: string;
  /** The live sparks. */
  readonly sparks: readonly Spark[];
  /** The ring while it lives, null otherwise. */
  readonly ring: ArrivalRing | null;
  /** The smoothed camera kick, 0 to 1 (the page's fly.kickS). */
  readonly kick: number;
}

/** A spark plus its decay rate, the internal shape. */
interface MutableSpark extends Spark {
  decay: number;
}

/** The page's wburst (T:1241-1247): random unit velocities, biased, with a drag. */
function burst(
  out: MutableSpark[],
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
    let v = vnorm([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]) as Vec3;
    const sp = speed * (0.35 + rnd() * 0.9);
    if (bias) v = vnorm(vadd(v, bias));
    // The page lets each spark decay at a random .6 to 1.3 of the nominal rate; the port keeps
    // the nominal life so the lifetime tests can pin it exactly.
    out.push({
      p: [at[0], at[1], at[2]],
      v: vsc(v, sp),
      life: 1,
      decay: 1 / lifeMs,
      rgb,
      size: size * (0.6 + rnd() * 0.8),
    });
  }
}

export function createArrivalFx(seed = 71): ArrivalFx {
  const rnd = seeded(seed);
  let sparks: MutableSpark[] = [];
  let flash = 0;
  let flashRgb = GREEN_RGB;
  /** The internal ring: `t0` on the fx's own clock; the getter hands out the age. */
  let ring: { p: Vec3; t0: number; rgb: string; max: number } | null = null;
  let kick = 0;
  let kickS = 0;
  /** The fx's own ms clock, advanced by update; the ring's age runs on it. */
  let clock = 0;
  const fx: ArrivalFx = {
    start(cfg) {
      sparks = [];
      ring = null;
      kick = 0;
      kickS = 0;
      if (cfg.fail) {
        const n = deadEndNumbers(cfg.low);
        flash = cfg.reduced ? 0.15 : n.flash;
        flashRgb = DEAD_END_RGB;
        burst(
          sparks,
          rnd,
          cfg.at,
          DEAD_END_RGB,
          n.burst1,
          n.speed1,
          n.size1,
          n.life1,
          vsc(cfg.t1, 0.5),
        );
        burst(
          sparks,
          rnd,
          cfg.at,
          "255,255,255",
          n.burst2,
          n.speed2,
          n.size2,
          n.life2,
          null,
        );
        // The kick: the page's fly.kick = 1 (T:2549), the camera kick the overview shake used to do.
        if (!cfg.reduced) kick = 1;
        return;
      }
      const n = arrivalNumbers(cfg.tierIdx, cfg.bright, cfg.low);
      flash = cfg.reduced ? 0.3 : n.flash;
      flashRgb = cfg.rgb;
      burst(
        sparks,
        rnd,
        cfg.at,
        cfg.rgb,
        n.burst1,
        n.speed1,
        n.size1,
        n.life1,
        vsc(cfg.toCam, 0.8),
      );
      burst(
        sparks,
        rnd,
        cfg.at,
        GREEN_RGB,
        n.burst2,
        n.speed2,
        n.size2,
        n.life2,
        vsc(cfg.toCam, 0.5),
      );
      if (!cfg.reduced && n.ring)
        ring = {
          p: [...cfg.at],
          t0: clock,
          rgb: cfg.rgb,
          max: n.ringRadius,
        };
    },
    update(dtMs, reduced) {
      const dt = Math.max(0, dtMs);
      clock += dt;
      flash = Math.max(0, flash - dt / (reduced ? 700 : 300));
      const k = dt / 16;
      const drag = 0.965 ** k;
      for (const q of sparks) {
        q.p = [q.p[0] + q.v[0] * k, q.p[1] + q.v[1] * k, q.p[2] + q.v[2] * k];
        q.v = vsc(q.v, drag);
        q.life -= dt * q.decay;
      }
      sparks = sparks.filter((q) => q.life > 0);
      if (ring && clock - ring.t0 >= RING_LIFE_MS) ring = null;
      kick = Math.max(0, kick - dt / 520);
      kickS += (kick - kickS) * (1 - Math.exp(-dt / 90));
    },
    reset() {
      sparks = [];
      flash = 0;
      ring = null;
      kick = 0;
      kickS = 0;
      clock = 0;
    },
    get flash() {
      return flash;
    },
    get flashRgb() {
      return flashRgb;
    },
    get sparks() {
      return sparks;
    },
    get ring(): ArrivalRing | null {
      return ring
        ? { p: ring.p, rgb: ring.rgb, max: ring.max, ageMs: clock - ring.t0 }
        : null;
    },
    get kick() {
      return kickS;
    },
  };
  return fx;
}

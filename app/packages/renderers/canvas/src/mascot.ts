import type { MascotMood, MascotVisual } from "@hebbel/contracts";
import { seeded } from "./rng";

/** One filled rectangle on the 9 by 9 mascot grid. */
export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}

export const STAGE_NAMES = [
  "init",
  "tiny",
  "small",
  "large",
  "frontier",
] as const;

export type Blink = false | true | "half";

/** Extras that change over time or with the plan tier, all optional. */
export interface MascotLook {
  /** true is eyes shut, "half" is mid-blink. */
  blink?: Blink;
  /** A rare answer: the happy face gets its sparkles. */
  strong?: boolean;
  /** 0 to 1, how big the sparkles are right now. */
  twinkle?: number;
}

/**
 * How many traveller half-sizes the 9 by 9 face grid spans each way in the tunnel, per stage, so
 * every stage's body is about as big as the old square (body width in cells is 2, 3, 5, 7, 7).
 */
export const TRAVELLER_SPAN: readonly number[] = [4.5, 3, 1.8, 1.3, 1.3];

/** Stage 0 is the stage 1 face scaled by this, around the middle of the grid. */
const STAGE0_SCALE = 2 / 3;

/**
 * The pixel mascot as rectangles on a 9 by 9 grid, from the v8 prototype. The eyes and mouth carry
 * the mood; stage 3 and 4 add a sprout and a crown. Two arguments still work.
 */
export function mascotCells(
  stage: MascotVisual["stage"],
  mood: MascotMood,
  look: MascotLook = {},
): Cell[] {
  let G = "#3dff7a";
  let L = "#8dffb4";
  let D = "#1fbf57";
  const K = "#07100b";
  const GOLD = "#ffe9a0";
  const TEAR = "#4de2ff";
  const TONGUE = "#ff7a9a";
  const WHITE = "#eafff2";
  const out: Cell[] = [];
  if (mood === "sleep" || mood === "sad") {
    G = "#2f8f5b";
    L = "#3fae72";
    D = "#226b44";
  }
  if (mood === "dim") {
    G = "#3d5a4b";
    L = "#4f6e5e";
    D = "#2c4237";
  }
  if (mood === "happy" || mood === "smug") {
    G = "#7dffa6";
    L = "#d2ffe0";
    D = "#3dff7a";
  }
  const R = (x: number, y: number, w: number, h: number, fill: string) => {
    out.push({ x, y, w, h, fill });
  };
  if (stage === 0) {
    // D-048: a face at every stage. Stage 0 is the stage 1 face drawn two thirds as big (a 2 by 2 body).
    return mascotCells(1, mood, look).map((c) => ({
      x: 4.5 + (c.x - 4.5) * STAGE0_SCALE,
      y: 4.5 + (c.y - 4.5) * STAGE0_SCALE,
      w: c.w * STAGE0_SCALE,
      h: c.h * STAGE0_SCALE,
      fill: c.fill,
    }));
  }
  let x0: number;
  let y0: number;
  let x1: number;
  let y1: number;
  let skip: (a: number, b: number) => boolean = () => false;
  if (stage === 1) {
    [x0, y0, x1, y1] = [3, 3, 5, 5];
  } else if (stage === 2) {
    [x0, y0, x1, y1] = [2, 2, 6, 6];
    skip = (a, b) => (a === 2 || a === 6) && (b === 2 || b === 6);
  } else {
    [x0, y0, x1, y1] = [1, 1, 7, 7];
    skip = (a, b) => (a === 1 || a === 7) && (b === 1 || b === 7);
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!skip(x, y)) R(x, y, 1, 1, y === y0 ? L : y === y1 ? D : G);
    }
  }
  const big = stage >= 3;
  const tiny = stage === 1;
  const ey = tiny ? 3.25 : 3;
  const eh = big ? 2 : 1;
  const my = tiny ? 4.75 : big ? 5.3 : 4.9;
  const lx = 3;
  const rx = 5;
  const tx = big ? 7.4 : 6.5;
  const half = look.blink === "half";
  const open = !look.blink || half;
  const tw = Math.max(0.2, Math.min(1, look.twinkle ?? 1));
  const eyesHalf = () => {
    R(lx, ey + eh * 0.45, 1, eh * 0.55, K);
    R(rx, ey + eh * 0.45, 1, eh * 0.55, K);
  };
  const eyesOpen = (dy = 0, dx = 0) => {
    if (half) {
      eyesHalf();
      return;
    }
    R(lx + dx, ey + dy, 1, eh, K);
    R(rx + dx, ey + dy, 1, eh, K);
  };
  const eyesShut = () => {
    R(lx, ey + eh * 0.5, 1, 0.35, K);
    R(rx, ey + eh * 0.5, 1, 0.35, K);
  };
  const eyesHappy = () => {
    for (const x of [lx, rx]) {
      R(x - 0.2, ey + 0.5, 0.4, 0.4, K);
      R(x + 0.2, ey + 0.1, 0.6, 0.4, K);
      R(x + 0.8, ey + 0.5, 0.4, 0.4, K);
    }
  };
  const eyesSpiral = () => {
    for (const x of [lx, rx]) {
      R(x - 0.15, ey - 0.15, 1.3, 1.3, K);
      R(x + 0.1, ey + 0.1, 0.8, 0.8, G);
      R(x + 0.3, ey + 0.3, 0.4, 0.4, K);
    }
  };
  /** A four-point sparkle, scaled as a whole around its centre so it never drifts as it twinkles. */
  const sparkle = (x: number, y: number, c: string, s = 1) => {
    const k = tw * s;
    R(x + 0.5 - 0.15 * k, y + 0.5 - 0.5 * k, 0.3 * k, k, c);
    R(x + 0.5 - 0.5 * k, y + 0.5 - 0.15 * k, k, 0.3 * k, c);
  };
  switch (mood) {
    case "listen":
      if (open) eyesOpen(-0.25, 0);
      else eyesShut();
      R(4, my - 0.1, 1, 0.8, K);
      break;
    case "think":
      if (open) eyesOpen(-0.4, 0.3);
      else eyesShut();
      R(4.2, my + 0.2, 1.5, 0.3, K);
      R(tx, 1.1, 0.5, 0.5, L);
      R(tx + 0.8, 0.4, 0.4, 0.4, L);
      break;
    case "happy":
      eyesHappy();
      if (look.strong) {
        // D-061: a rare answer is the excited mood, not just the happy one with a sparkle. A
        // bigger laugh and bigger sparkles keep it clearly apart from the fine-tuned face, as
        // the pairwise grid test demands (more than max(4, a tenth of the lit cells) apart).
        R(2.7, my - 0.4, 3.6, 1.8, K);
        R(3.3, my + 0.5, 2.4, 0.9, TONGUE);
        sparkle(0.2, 1.1, WHITE, 1.4);
        sparkle(7.2, 2.0, GOLD, 1.4);
      } else {
        R(3, my - 0.3, 3, 1.3, K);
        R(3.5, my + 0.4, 2, 0.6, TONGUE);
      }
      break;
    case "smug":
      if (open) eyesHalf();
      else eyesShut();
      R(3.5, my + 0.2, 2, 0.3, K);
      R(5.4, my - 0.1, 0.6, 0.3, K);
      // A second sparkle, so the smug face also clears the pairwise threshold against meh
      // (same half-lidded eyes, so the extras carry the difference).
      sparkle(tx, 0.7, GOLD);
      sparkle(0.3, 1.6, GOLD);
      break;
    case "meh":
      if (open) eyesHalf();
      else eyesShut();
      R(3, my + 0.2, 3, 0.3, K);
      break;
    case "dizzy":
      eyesSpiral();
      R(3, my + 0.2, 0.75, 0.3, K);
      R(3.75, my + 0.5, 0.75, 0.3, K);
      R(4.5, my + 0.2, 0.75, 0.3, K);
      R(5.25, my + 0.5, 0.75, 0.3, K);
      R(tx - 0.2, 2.2, 0.45, 0.8, TEAR);
      break;
    case "sad":
      if (open) eyesOpen();
      else eyesShut();
      R(3, my + 0.45, 1, 0.3, K);
      R(4, my + 0.15, 1, 0.3, K);
      R(5, my + 0.45, 1, 0.3, K);
      R(lx - 0.65, ey + eh, 0.5, 0.8, TEAR);
      break;
    case "dim":
      eyesShut();
      R(3.5, my + 0.3, 2, 0.3, K);
      break;
    case "sleep":
      eyesShut();
      break;
    default:
      if (open) eyesOpen();
      else eyesShut();
      R(3, my, 1, 0.3, K);
      R(4, my + 0.3, 1, 0.3, K);
      R(5, my, 1, 0.3, K);
  }
  if (stage === 3) R(4, 0, 1, 1, G);
  if (stage === 4) {
    R(2, 0, 1, 1, GOLD);
    R(4, 0, 1, 1, GOLD);
    R(6, 0, 1, 1, GOLD);
  }
  return out;
}

/** A damped spring: starts at amp, overshoots and settles. `m` is in seconds. */
export function settle(
  m: number,
  amp: number,
  freq: number,
  damp: number,
): number {
  return m < 0 ? 0 : amp * Math.exp(-damp * m) * Math.sin(m * freq);
}

/** Offsets are in grid cells, rotation in radians, scales around the mascot's base. */
export interface Pose {
  ox: number;
  oy: number;
  rot: number;
  sx: number;
  sy: number;
}

export interface PoseInput {
  mood: MascotMood;
  /** Now, in ms. */
  t: number;
  /** When the mood last changed, in ms. */
  moodT: number;
  /** When the mascot last hopped (stage change, feeding), in ms. */
  popT: number;
  reducedMotion: boolean;
}

export const IDENTITY_POSE: Readonly<Pose> = {
  ox: 0,
  oy: 0,
  rot: 0,
  sx: 1,
  sy: 1,
};

/**
 * The small animations that follow the mood: a hop with squash on arrival, then a springy accent
 * that settles into a slow loop (bounce, sway, nod, droop, wobble). Pure. Reduced motion gives the
 * resting pose.
 */
export function mascotPose(input: PoseInput): Pose {
  if (input.reducedMotion) return { ...IDENTITY_POSE };
  const { mood, t } = input;
  let ox = 0;
  let oy = 0;
  let rot = 0;
  let sx = 1;
  let sy = 1;
  const k = (t - input.popT) / 1000;
  const m = (t - input.moodT) / 1000;
  if (k >= 0 && k < 1.2) {
    if (k < 0.14) {
      const a = Math.sin(((k / 0.14) * Math.PI) / 2);
      sy = 1 - 0.2 * a;
      sx = 1 + 0.14 * a;
      oy += 0.5 * a;
    } else if (k < 0.52) {
      const h = (k - 0.14) / 0.38;
      oy -= 1.7 * Math.sin(h * Math.PI);
      sy = 1 + 0.14 * Math.cos(h * Math.PI);
      sx = 1 - 0.1 * Math.cos(h * Math.PI);
    } else {
      const q = settle(k - 0.52, 0.2, 19, 5.5);
      sy = 1 - q;
      sx = 1 + q * 0.8;
    }
  }
  if (mood === "happy") {
    oy += settle(m, -0.45, 13, 2.6) + Math.sin(t * 0.005) * 0.1;
    rot = settle(m, 0.06, 11, 2.4);
  } else if (mood === "smug") {
    rot = settle(m, 0.16, 8, 2.2) + Math.sin(t * 0.0019) * 0.05;
  } else if (mood === "dizzy") {
    const sw = Math.sin(t * 0.0055);
    const amp = 0.1 + 0.26 * Math.exp(-0.9 * m);
    rot = sw * amp;
    ox = sw * amp * 1.8;
    oy += Math.abs(sw) * amp * 0.6;
  } else if (mood === "meh") {
    oy += settle(m, 0.3, 6, 3) + Math.sin(t * 0.002) * 0.05;
  } else if (mood === "think") {
    rot = settle(m, 0.08, 7, 2.5) + Math.sin(t * 0.0016) * 0.04;
  } else if (mood === "listen") {
    oy += settle(m, -0.25, 10, 3) + Math.sin(t * 0.003) * 0.08;
  } else if (mood === "dim" || mood === "sad") {
    oy += 0.15 + Math.sin(t * 0.0014) * 0.05;
  } else if (mood === "sleep") {
    oy += Math.sin(t * 0.0012) * 0.08;
  } else {
    oy += Math.sin(t * 0.0024) * 0.06;
  }
  return { ox, oy, rot, sx, sy };
}

const NO_BLINK: ReadonlySet<MascotMood> = new Set([
  "happy",
  "dizzy",
  "sleep",
  "dim",
]);

/** Blinks at slightly irregular intervals (sometimes twice), passing through half-closed. */
export class Blinker {
  private rnd: () => number;
  private at = 2400;
  private twice = false;

  constructor(seed = 11) {
    this.rnd = seeded(seed);
  }

  look(t: number, mood: MascotMood, reducedMotion: boolean): Blink {
    if (t > this.at + 520) {
      this.at = t + 1800 + this.rnd() * 3200;
      this.twice = this.rnd() < 0.2;
    }
    if (reducedMotion || NO_BLINK.has(mood)) return false;
    const ph = t - this.at;
    if (ph < 0) return false;
    if (ph < 45 || (ph >= 125 && ph < 170)) return "half";
    if (ph < 125) return true;
    if (this.twice && ph >= 260 && ph < 420)
      return ph < 300 || ph >= 380 ? "half" : true;
    return false;
  }
}

/** Sparkle size over time: a slow twinkle between 0.4 and 1. Still at 1 for reduced motion. */
export function twinkle(t: number, reducedMotion: boolean): number {
  return reducedMotion ? 1 : 0.7 + 0.3 * Math.sin(t / 260);
}

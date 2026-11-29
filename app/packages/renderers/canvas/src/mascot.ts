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

/** The dark ink the faces are drawn with, the page's own. */
const INK = "#07100b";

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
 * How many traveller half-sizes the 9 by 9 face grid spans each way in the tunnel, per stage. The
 * page grids shrink with the stage (D-073), so the span grows with 9 over the body width in cells:
 * the cell is scaled, not the grid, and the traveller stays about one traveller size across at
 * every stage.
 */
export const TRAVELLER_SPAN: readonly number[] = [9, 3, 1.8, 9 / 7, 9 / 7];

/**
 * The pixel mascot as rectangles on a 9 by 9 grid, exactly as the v9 design page draws it
 * (docs/demo/hebbel-v9-design.html, D-073): the page's own grids for every stage, cut corners and
 * the antenna where the page has them, and the page's faces cell by cell. A parity test parses the
 * page's constants and compares them with this output, so any drift fails CI. Two arguments still
 * work; `strong` lifts the happy face to the page's excited one.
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
  // The page's stage grids: a single cell, then a 3 by 3 head, then 5 by 5 and 7 by 7 heads with
  // cut corners. Stage 1 keeps the page's two eye bars and no mouth yet.
  if (stage === 0) {
    R(4, 4, 1, 1, G);
    return out;
  }
  let x0: number;
  let y0: number;
  let x1: number;
  let y1: number;
  let skip: (a: number, b: number) => boolean = () => false;
  if (stage === 1) {
    x0 = 3;
    y0 = 3;
    x1 = 5;
    y1 = 5;
  } else if (stage === 2) {
    x0 = 2;
    y0 = 2;
    x1 = 6;
    y1 = 6;
    skip = (a, b) => (a === 2 || a === 6) && (b === 2 || b === 6);
  } else {
    x0 = 1;
    y0 = 1;
    x1 = 7;
    y1 = 7;
    skip = (a, b) => (a === 1 || a === 7) && (b === 1 || b === 7);
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!skip(x, y)) R(x, y, 1, 1, y === y0 ? L : y === y1 ? D : G);
    }
  }
  if (stage === 1) {
    R(3, 4.4, 1, 0.3, K);
    R(5, 4.4, 1, 0.3, K);
    return out;
  }
  const big = stage >= 3;
  const ey = 3;
  const eh = big ? 2 : 1;
  const my = big ? 5.3 : 4.9;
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
  /**
   * The page's four-point sparkle, scaled as a whole around its middle so it never drifts as it
   * twinkles. At twinkle 1 the rects land exactly on the page's, so parity holds.
   */
  const sparkle = (x: number, y: number, c: string) => {
    R(x + 0.3 + 0.15 * (1 - tw), y + 0.5 * (1 - tw), 0.3 * tw, tw, c);
    R(x + 0.5 * (1 - tw), y + 0.35 + 0.15 * (1 - tw), tw, 0.3 * tw, c);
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
      R(3, my - 0.3, 3, 1.3, K);
      R(3.5, my + 0.4, 2, 0.6, TONGUE);
      if (look.strong) {
        // The page's excited face: the joy mouth plus two sparkles (the emergent mood, D-073).
        sparkle(0.1, 1.2, WHITE);
        sparkle(tx + 0.2, 2.2, GOLD);
      }
      break;
    case "smug":
      if (open) eyesHalf();
      else eyesShut();
      R(3.5, my + 0.2, 2, 0.3, K);
      R(5.4, my - 0.1, 0.6, 0.3, K);
      sparkle(tx, 0.7, GOLD);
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

/**
 * The face marks the play scene paints over the page's tiny grids (D-084). The page's stage 0
 * grid is a single cell and its stage 1 grid has eye bars but no mouth, and the page gets away
 * with it because it draws them small. The play scene draws every stage at the D-064 56 CSS px
 * floor, where a blank square reads as broken, so the draw adds the missing face: two separate
 * dark eyes and a mouth, scaled into the small head. The grids themselves stay the page's,
 * pinned cell by cell by the parity test.
 */
export function tinyFaceCells(
  stage: 0 | 1,
  mood: MascotMood,
  look: MascotLook = {},
): Cell[] {
  const out: Cell[] = [];
  const R = (x: number, y: number, w: number, h: number) =>
    out.push({ x, y, w, h, fill: INK });
  // Eyes shut while blinking, asleep or dim; half-open mid-blink, as the big faces do.
  const shut = look.blink === true || mood === "sleep" || mood === "dim";
  const half = !shut && look.blink === "half";
  if (stage === 0) {
    // Inside the single body cell at (4, 4): two eyes with a clear gap, a mouth below.
    const eh = shut ? 0.08 : half ? 0.14 : 0.26;
    const ey = shut ? 4.36 : half ? 4.3 : 4.22;
    R(4.16, ey, 0.2, eh);
    R(4.64, ey, 0.2, eh);
    R(4.28, 4.66, 0.44, 0.12);
    return out;
  }
  // Stage 1: the page's eye bars already sit at 4.4; add the mouth its grid leaves out.
  R(3.8, 4.82, 1.4, 0.16);
  return out;
}

/**
 * The cells the play scene paints: the page's grid, plus the face the tiny stages need to read
 * at the draw floor (D-084). The page's grids carry a full face from stage 2 on, so there the
 * draw is the grid, and the parity test pins it cell by cell.
 */
export function mascotDrawCells(
  stage: MascotVisual["stage"],
  mood: MascotMood,
  look: MascotLook = {},
): Cell[] {
  const cells = mascotCells(stage, mood, look);
  if (stage === 0 || stage === 1)
    return [...cells, ...tinyFaceCells(stage, mood, look)];
  return cells;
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

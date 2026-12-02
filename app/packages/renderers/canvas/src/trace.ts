import type { TierId } from "@hebbel/contracts";
import { clamp } from "./timeline";

/**
 * The connect-back trace (D-086 step 3): the pure maths of the reverse pulse, ported from
 * docs/demo/hebbel-terminal.html (`TRACE_FX`, `tracePos`, the `TB.t` loop of
 * `revealConnection`, T:2296-2326 and T:2336-2371). One job: the path, the pulse position
 * and the node schedule. No drawing and no hooks — the renderer feeds it screen points and
 * draws, and fires what the schedule says.
 */

/** Per-tier look and speed of the pulse, the page's TRACE_FX (T:2296-2297). */
export interface TraceFx {
  /** Sprite size factor. */
  size: number;
  /** Milliseconds per segment of the path. */
  seg: number;
  /** Sparks per node reached. */
  sparks: number;
  /** Ring radius, in units U. */
  ring: number;
}

export const TRACE_FX: Readonly<Record<TierId, TraceFx>> = {
  slop: { size: 0.3, seg: 280, sparks: 3, ring: 16 },
  baseline: { size: 0.5, seg: 250, sparks: 5, ring: 22 },
  fine: { size: 0.7, seg: 230, sparks: 7, ring: 28 },
  emergent: { size: 0.9, seg: 210, sparks: 10, ring: 34 },
  frontier: { size: 1.1, seg: 200, sparks: 14, ring: 42 },
  hall: { size: 0.6, seg: 320, sparks: 6, ring: 20 },
};

/** Reduced motion runs the pulse at one calm speed (T:2336). */
export const TRACE_CALM_SEG_MS = 220;

/** The pull's blend threshold the reference waits for (T:2335: `while(S.blend > .45)`). */
export const TRACE_BLEND_AT = 0.45;

/**
 * The fraction of the pull at which the blend has eased down to TRACE_BLEND_AT, so the trace
 * may start. The pull eases 1 to 0 with the cubic in-out, so blend = 1 - easeInOut(p), which
 * passes .45 at p = 1 - cbrt(2 * .45) / 2 — about .5173, or about 1086 ms into the 2100 ms
 * pull (arrival-compare item 15).
 */
export const TRACE_START_FRACTION = 1 - Math.cbrt(2 * TRACE_BLEND_AT) / 2;

/** Tail steps that trail the head, and how far behind each sits, in segment units (T:2306-2308). */
export const TRACE_TAIL = 6;
export const TRACE_TAIL_STEP = 0.07;

/** A dead end gives out past 55 percent of its segments (T:2364: `TB.t > 1.1` of 2). */
export const TRACE_FIZZLE_AT = 0.55;

/** The dead-end flicker of the sprite (T:2306, `flickAt(.8, 3)`). */
export const TRACE_FLICKER = 0.8;
export const TRACE_FLICKER_SEED = 3;

/** The fades: the pulse at the fizzle and at the end of a success (T:2364, T:2370). */
export const TRACE_FIZZLE_FADE_MS = 520;
export const TRACE_DONE_FADE_MS = 420;

/** The path's edges draw in as the pulse passes, as multiples of segMs (T:2348). */
export const TRACE_EDGE_P = 1.1;
export const TRACE_EDGE_W = 1.3;
export const TRACE_EDGE_FLASH = 1.8;

/** The finished path's flash floor and fade at the end of a success (T:2369). */
export const TRACE_END_FLASH = 0.45;
export const TRACE_END_FLASH_MS = 900;

/** One point of the reverse path, on screen. `s` is the drawn scale (the projection's). */
export interface TracePoint {
  x: number;
  y: number;
  s: number;
}

/** The reversed path: index 0 is the start (the mascot, or the dead neuron), the last the input. */
export interface TracePath {
  readonly points: readonly TracePoint[];
  /** Segments: points minus one, at least 1. */
  readonly segs: number;
  /** Points on the path, at least 2 — the `count` the trace hooks carry. */
  readonly count: number;
}

export function makeTracePath(points: readonly TracePoint[]): TracePath {
  if (points.length < 2) {
    throw new RangeError("a trace needs at least two points");
  }
  return { points, segs: points.length - 1, count: points.length };
}

/**
 * The pulse's position at segment-units `t`, the page's tracePos (T:2299-2302): a straight
 * walk from point to point. Past either end it rests on the end point.
 */
export function tracePos(path: TracePath, t: number): TracePoint {
  const n = path.points.length;
  const i = Math.max(0, Math.min(n - 2, Math.floor(t)));
  const f = clamp(t - i);
  const a = path.points[i] as TracePoint;
  const b = path.points[i + 1] as TracePoint;
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    s: a.s + (b.s - a.s) * f,
  };
}

/**
 * Milliseconds from the pulse start when node `k` is reached. The pulse position is
 * `easeSine` over `segMs * segs`, so the time solves `segs * easeSine(u) = k`:
 * `acos(1 - 2k/segs) / pi * segMs * segs`. Node 0 sits at 0, node `segs` at the full run.
 */
export function nodeTime(k: number, segs: number, segMs: number): number {
  if (!(segs > 0) || !(k > 0)) return 0;
  const c = clamp(1 - (2 * Math.min(k, segs)) / segs, -1, 1);
  return (Math.acos(c) / Math.PI) * segMs * segs;
}

/**
 * Milliseconds from the pulse start when a dead end fizzles: the moment the eased position
 * passes `TRACE_FIZZLE_AT` of the segments (T:2364).
 */
export function fizzleTime(segs: number, segMs: number): number {
  if (!(segs > 0)) return 0;
  const c = clamp(1 - 2 * TRACE_FIZZLE_AT, -1, 1);
  return (Math.acos(c) / Math.PI) * segMs * segs;
}

/**
 * The dead-end flicker, the page's flickAt (T:532): 1 when calm, dipping to about 1 - fl * .6
 * as two slow sines beat against each other. `clockMs` is the animation clock.
 */
export function flickAt(fl: number, seed: number, clockMs: number): number {
  if (fl <= 0) return 1;
  const beat =
    0.5 +
    0.5 *
      Math.sin(clockMs * 0.019 + seed) *
      Math.sin(clockMs * 0.0071 + seed * 1.7);
  return 1 - fl * 0.6 * beat;
}

/**
 * A point's horizontal screen position as a stereo pan, -1 to 1, the page's rule at T:2325
 * (`clamp(sx / W * 2 - 1)`). Left is -1, right is 1.
 */
export function tracePan(x: number, width: number): number {
  if (!(width > 0)) return 0;
  return clamp((x / width) * 2 - 1, -1, 1);
}

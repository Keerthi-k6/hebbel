/**
 * Speed easing for one flight, as pure functions of the time fraction k (0 to 1).
 *
 * The profile accelerates for `a`, holds, then eases out over `b`. The ease-out
 * has a power `p`: p = 1 is the plain linear brake (a trapezoid), a higher p
 * lingers at a crawl at the end, which reads as a stall.
 */

export interface EaseProfile {
  /** Fraction of the flight spent accelerating. */
  a: number;
  /** Fraction of the flight spent easing out. */
  b: number;
  /** Ease-out power, at least 1. */
  p: number;
}

/** A normal route: accelerate, hold, ease out. */
export const NORMAL_PROFILE: EaseProfile = { a: 0.3, b: 0.3, p: 1 };
/** A hallucination: a longer ease-out that stalls at the dead end. */
export const DEAD_END_PROFILE: EaseProfile = { a: 0.3, b: 0.5, p: 2.4 };

export function profileFor(deadEnd: boolean): EaseProfile {
  return deadEnd ? DEAD_END_PROFILE : NORMAL_PROFILE;
}

function unit(k: number): number {
  return typeof k === "number" && k > 0 ? Math.min(k, 1) : 0;
}

/**
 * Half a cosine: slow at both ends, fast in the middle. The page's easeSine
 * (hebbel-terminal.html T:528), the ease of the connect-back pulse.
 */
export function easeSine(k: number): number {
  const t = unit(k);
  return 0.5 - 0.5 * Math.cos(Math.PI * t);
}

/** Peak speed (position fraction per time fraction) that makes the total distance exactly 1. */
function peak(e: EaseProfile): number {
  return 1 / (1 - e.a / 2 - e.b + e.b / (e.p + 1));
}

/** Position along the route, 0 to 1, for time fraction k. Monotone, 0 at 0 and 1 at 1. */
export function routePosition(
  k: number,
  deadEnd = false,
  e: EaseProfile = profileFor(deadEnd),
): number {
  const t = unit(k);
  const vm = peak(e);
  if (t < e.a) return (vm * t * t) / (2 * e.a);
  if (t <= 1 - e.b) return vm * (e.a / 2 + (t - e.a));
  const q = (1 - t) / e.b;
  return 1 - vm * (e.b / (e.p + 1)) * q ** (e.p + 1);
}

/** Speed as a fraction of the cruise speed, 0 to 1. It is 0 at the start and at the end. */
export function routeSpeed(
  k: number,
  deadEnd = false,
  e: EaseProfile = profileFor(deadEnd),
): number {
  const t = unit(k);
  if (t < e.a) return t / e.a;
  if (t <= 1 - e.b) return 1;
  return ((1 - t) / e.b) ** e.p;
}

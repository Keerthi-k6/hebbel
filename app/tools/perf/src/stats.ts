/**
 * Frame-stat maths for the P1-17 performance pass. Pure functions, so they are tested here and
 * the Playwright harness (`../measure.mjs`) only collects timestamps and sizes.
 */

/** Frame-time summary over one measured span. All times in milliseconds. */
export interface FrameSummary {
  /** How many frames the summary covers (one more timestamp than delta). */
  frames: number;
  /** Wall-clock span from the first to the last timestamp. */
  durationMs: number;
  /** Whole-span rate: frames per second. An estimate, like any headless figure. */
  fps: number;
  p50: number;
  p95: number;
  p99: number;
  /** The slowest single frame. */
  worst: number;
}

/**
 * Linear-interpolated percentile of an ascending-sorted list. p must be in 0..100. This is the
 * same interpolation the lab's own frame readout uses, so the numbers compare directly.
 */
export function percentileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) throw new RangeError("empty list");
  if (!Number.isFinite(p) || p < 0 || p > 100) {
    throw new RangeError("p must be a finite number from 0 to 100");
  }
  if (sorted.length === 1) return sorted[0] as number;
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo] as number;
  const frac = rank - lo;
  return (sorted[lo] as number) * (1 - frac) + (sorted[hi] as number) * frac;
}

/** Turns rAF timestamps into a frame summary. Needs at least two timestamps. */
export function summarizeFrames(timestamps: number[]): FrameSummary {
  return summarizeFrameSegments([timestamps]);
}

/**
 * Summarises several contiguous runs of rAF timestamps as one summary. Deltas are only taken
 * inside a segment, so a pause between segments (the mid-batch canvas capture, which stalls the
 * main thread in headless) does not count as a frame. Needs two timestamps in total.
 */
export function summarizeFrameSegments(segments: number[][]): FrameSummary {
  const deltas: number[] = [];
  let durationMs = 0;
  for (const segment of segments) {
    for (let i = 1; i < segment.length; i++) {
      const d = (segment[i] as number) - (segment[i - 1] as number);
      if (!Number.isFinite(d) || d < 0) {
        throw new RangeError("timestamps must be finite and non-decreasing");
      }
      deltas.push(d);
    }
    if (segment.length >= 2) {
      durationMs +=
        (segment[segment.length - 1] as number) - (segment[0] as number);
    }
  }
  if (deltas.length < 2) {
    throw new RangeError("need at least two frame timestamps");
  }
  deltas.sort((a, b) => a - b);
  return {
    frames: deltas.length,
    durationMs,
    fps: durationMs > 0 ? (deltas.length / durationMs) * 1000 : 0,
    p50: percentileSorted(deltas, 50),
    p95: percentileSorted(deltas, 95),
    p99: percentileSorted(deltas, 99),
    worst: deltas[deltas.length - 1] as number,
  };
}

/**
 * The slow-frame budget (D-044) works on the renderer's own reports: the mean frame time over
 * about a second, reported once a second. This replays that rule over per-second means, so the
 * measured data can be checked against a candidate threshold before it goes into
 * `frame-budget.ts`.
 */
export function budgetTrips(
  perSecondMeans: number[],
  slowMs: number,
  reportsNeeded: number,
): boolean {
  let streak = 0;
  for (const mean of perSecondMeans) {
    streak = mean > slowMs ? streak + 1 : 0;
    if (streak >= reportsNeeded) return true;
  }
  return false;
}

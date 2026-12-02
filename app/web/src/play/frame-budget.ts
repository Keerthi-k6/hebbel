/**
 * Frame budget (D-044). The renderer reports the average frame time once a second. Several slow
 * reports in a row mean the device cannot keep up, so the game drops to low quality once.
 * The numbers come from the P1-17 measurement (ops/perf/P1-17-performance.md): healthy runs
 * stayed at per-second means of 23-33 ms, runs with the CPU slowed four times sat at 100-155 ms.
 */

/** Average frame time above this counts as slow. 40 ms is about 25 frames a second sustained. */
export const SLOW_FRAME_MS = 40;
/** Slow reports in a row before the switch, about three seconds. */
export const SLOW_REPORTS = 3;
/** A longer average means the tab was in the background, not that drawing is slow. */
export const MAX_PLAUSIBLE_FRAME_MS = 1000;

export interface FrameBudgetOptions {
  slowMs?: number;
  reports?: number;
  /** Called at most once. */
  onSlow: () => void;
}

export interface FrameBudget {
  report(frameMs: number): void;
  readonly tripped: boolean;
}

export function createFrameBudget(options: FrameBudgetOptions): FrameBudget {
  const slowMs = options.slowMs ?? SLOW_FRAME_MS;
  const needed = options.reports ?? SLOW_REPORTS;
  let streak = 0;
  let tripped = false;
  return {
    report(frameMs: number): void {
      if (tripped) return;
      if (!Number.isFinite(frameMs) || frameMs > MAX_PLAUSIBLE_FRAME_MS) {
        streak = 0;
        return;
      }
      streak = frameMs > slowMs ? streak + 1 : 0;
      if (streak >= needed) {
        tripped = true;
        options.onSlow();
      }
    },
    get tripped() {
      return tripped;
    },
  };
}

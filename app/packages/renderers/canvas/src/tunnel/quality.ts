import type { FramePercentiles, ScalerConfig } from "./types";
import { bound } from "./types";

export const DEFAULT_SCALER: ScalerConfig = {
  min: 0.5,
  max: 1,
  /** A frame slower than this counts as slow (about under 42 fps). */
  slowMs: 24,
  /** A frame faster than this counts as fast (about over 52 fps). */
  fastMs: 19,
  /** Slow frames in a row, in ms, before the scale drops. */
  dropAfterMs: 400,
  /** Fast frames in a row, in ms, before the scale recovers. Slow on purpose. */
  recoverAfterMs: 3000,
  dropStep: 0.1,
  recoverStep: 0.05,
};

/** Frames longer than this are a hidden tab or a debugger pause, not load. */
const IGNORE_ABOVE_MS = 250;

/**
 * Shader resolution scale between `min` and `max`. It drops quickly when frames
 * stay slow and recovers slowly when they stay fast. No allocation per update.
 */
export class ResolutionScaler {
  private cfg: ScalerConfig;
  private value: number;
  private slowFor = 0;
  private fastFor = 0;

  constructor(config: Partial<ScalerConfig> = {}) {
    const d = DEFAULT_SCALER;
    const min = bound(config.min, 0.25, 1, d.min);
    const max = bound(config.max, min, 1, d.max);
    this.cfg = {
      min,
      max,
      slowMs: bound(config.slowMs, 1, 1000, d.slowMs),
      fastMs: bound(config.fastMs, 1, 1000, d.fastMs),
      dropAfterMs: bound(config.dropAfterMs, 1, 60000, d.dropAfterMs),
      recoverAfterMs: bound(config.recoverAfterMs, 1, 600000, d.recoverAfterMs),
      dropStep: bound(config.dropStep, 0.01, 0.5, d.dropStep),
      recoverStep: bound(config.recoverStep, 0.01, 0.5, d.recoverStep),
    };
    this.value = this.cfg.max;
  }

  get scale(): number {
    return this.value;
  }

  /** Feed one frame time in ms. Returns true when the scale changed. */
  update(frameMs: number): boolean {
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > IGNORE_ABOVE_MS)
      return false;
    const c = this.cfg;
    if (frameMs > c.slowMs) {
      this.slowFor += frameMs;
      this.fastFor = 0;
      if (this.slowFor >= c.dropAfterMs && this.value > c.min) {
        this.slowFor = 0;
        this.value = Math.max(c.min, round2(this.value - c.dropStep));
        return true;
      }
    } else if (frameMs < c.fastMs) {
      this.fastFor += frameMs;
      this.slowFor = 0;
      if (this.fastFor >= c.recoverAfterMs && this.value < c.max) {
        this.fastFor = 0;
        this.value = Math.min(c.max, round2(this.value + c.recoverStep));
        return true;
      }
    } else {
      this.slowFor = 0;
      this.fastFor = 0;
    }
    return false;
  }
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export const FRAME_WINDOW = 300;

/** Frame times over the last 300 frames, in a ring. Reading allocates; recording does not. */
export class FrameTimes {
  private ring = new Float32Array(FRAME_WINDOW);
  private n = 0;
  private head = 0;

  record(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    this.ring[this.head] = ms;
    this.head = (this.head + 1) % FRAME_WINDOW;
    if (this.n < FRAME_WINDOW) this.n++;
  }

  percentiles(scale: number): FramePercentiles {
    if (this.n === 0) return { p50: 0, p95: 0, p99: 0, frames: 0, scale };
    const copy = Array.from(this.ring.subarray(0, this.n)).sort(
      (a, b) => a - b,
    );
    const at = (p: number) =>
      copy[Math.min(copy.length - 1, Math.ceil(p * copy.length) - 1)] ?? 0;
    return {
      p50: at(0.5),
      p95: at(0.95),
      p99: at(0.99),
      frames: this.n,
      scale,
    };
  }
}

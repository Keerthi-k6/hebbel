export type Ease = (k: number) => number;

export const ease: Ease = (k) => 1 - (1 - k) ** 3;
export const easeInOut: Ease = (k) =>
  k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
export const linear: Ease = (k) => k;
export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * t;
export const clamp = (x: number, a = 0, b = 1): number =>
  Math.max(a, Math.min(b, x));

interface Job {
  elapsed: number;
  ms: number;
  step: (k: number) => void;
  done: () => void;
}

/**
 * Promise-based tweens and waits driven by a scaled delta. Speed lives outside:
 * the owner passes dt already multiplied by the speed.
 */
export class Timeline {
  private jobs: Job[] = [];

  tween(
    from: number,
    to: number,
    ms: number,
    easing: Ease,
    apply: (v: number) => void,
  ): Promise<void> {
    return new Promise((resolve) => {
      this.jobs.push({
        elapsed: 0,
        ms: Math.max(1, ms),
        step: (k) => apply(lerp(from, to, easing(k))),
        done: resolve,
      });
    });
  }

  wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.jobs.push({
        elapsed: 0,
        ms: Math.max(1, ms),
        step: () => {},
        done: resolve,
      });
    });
  }

  update(dt: number): void {
    const current = this.jobs;
    this.jobs = [];
    const finished: Job[] = [];
    for (const job of current) {
      job.elapsed += dt;
      const k = Math.min(1, job.elapsed / job.ms);
      job.step(k);
      if (k >= 1) finished.push(job);
      else this.jobs.push(job);
    }
    // New jobs pushed by resolved promises land after this tick, so they never run in it.
    for (const job of finished) job.done();
  }

  get pending(): number {
    return this.jobs.length;
  }

  /** Resolve everything now. Awaiting code must check its own run token afterwards. */
  clear(): void {
    const current = this.jobs;
    this.jobs = [];
    for (const job of current) job.done();
  }
}

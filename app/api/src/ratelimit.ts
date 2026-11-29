export type LimitResult = { ok: true } | { ok: false; retryAfterSec: number };

/**
 * Fixed-window counter held in memory only (ADR-012: IPs are never stored).
 * The window is per Worker isolate; that is a known limit of the Phase 1 design.
 */
export class FixedWindowLimiter {
  private windowStart = 0;
  private hits = new Map<string, number>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number,
  ) {}

  hit(key: string): LimitResult {
    const t = this.now();
    if (t - this.windowStart >= this.windowMs) {
      this.windowStart = t - (t % this.windowMs);
      this.hits = new Map();
    }
    const n = (this.hits.get(key) ?? 0) + 1;
    this.hits.set(key, n);
    if (n <= this.limit) return { ok: true };
    const retryMs = this.windowStart + this.windowMs - t;
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil(retryMs / 1000)) };
  }
}

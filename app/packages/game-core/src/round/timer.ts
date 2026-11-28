/** Prompt timer driven by an injected clock. It never schedules anything; callers poll. */

export const PROMPT_SECONDS = 25;

export type Clock = () => number;

export class PromptTimer {
  private elapsed = 0;
  private runningSince: number | null = null;

  constructor(
    private readonly clock: Clock,
    readonly durationMs: number = PROMPT_SECONDS * 1000,
  ) {
    if (!(durationMs > 0)) throw new RangeError("durationMs must be positive");
  }

  /** Starts from the full duration. */
  start(): void {
    this.elapsed = 0;
    this.runningSince = this.clock();
  }

  pause(): void {
    if (this.runningSince === null) return;
    this.elapsed += this.clock() - this.runningSince;
    this.runningSince = null;
  }

  resume(): void {
    if (this.runningSince === null) this.runningSince = this.clock();
  }

  get running(): boolean {
    return this.runningSince !== null;
  }

  remainingMs(): number {
    const live =
      this.runningSince === null ? 0 : this.clock() - this.runningSince;
    return Math.max(0, this.durationMs - this.elapsed - live);
  }

  expired(): boolean {
    return this.remainingMs() <= 0;
  }
}

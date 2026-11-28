import type { SceneRenderer, TierId } from "@hebbel/contracts";
import { fakePlan } from "./fixtures";
import { type HookName, orderProblem } from "./variants";

export interface LogLine {
  ms: number;
  text: string;
}

export interface BatchOptions {
  tier: TierId;
  deadEnd: boolean;
  reduced: boolean;
}

export interface ControllerDeps {
  now: () => number;
  /** Resolves after the given milliseconds. Injected so tests run without waiting. */
  sleep: (ms: number) => Promise<void>;
  onLog: (lines: readonly LogLine[]) => void;
  onStatus: (text: string) => void;
  onPlaying: (playing: boolean) => void;
}

export const BATCHES_PER_DAY = 7;
export const PAUSE_MS = 1200;
export const WATCHDOG_MS = 5000;

/** The line under the stage while a batch runs. */
export function batchStatus(n: number, reduced: boolean): string {
  const base = `batch ${n} of ${BATCHES_PER_DAY}: route, then signal, then backward.`;
  return reduced
    ? `${base} Reduced motion is on: same steps, faster, no sparks or shake.`
    : base;
}

/**
 * Runs demo batches on a renderer and records the hook calls. It sees only the
 * SceneRenderer contract. Starting anything new makes older runs stale: a stale run
 * stops quietly and writes nothing.
 */
export class BatchController {
  private gen = 0;
  private position = 0;
  private lines: LogLine[] = [];
  private opts: BatchOptions = {
    tier: "baseline",
    deadEnd: false,
    reduced: false,
  };

  constructor(
    private readonly renderer: Pick<SceneRenderer, "playBatch">,
    private readonly deps: ControllerDeps,
  ) {}

  setOptions(opts: BatchOptions): void {
    this.opts = opts;
  }

  /** Loops batches until paused, disposed or one fails. */
  async startLoop(): Promise<void> {
    const gen = ++this.gen;
    while (gen === this.gen) {
      const outcome = await this.run(gen);
      if (outcome !== "done" || gen !== this.gen) return;
      await this.deps.sleep(PAUSE_MS);
    }
  }

  /** Stops the loop. A batch already on screen is left to finish. */
  pause(): void {
    this.gen++;
    this.deps.onPlaying(false);
    this.deps.onStatus("Paused. Play batch runs one batch.");
  }

  /** Stops the loop and runs a single batch. */
  async playOnce(): Promise<void> {
    const gen = ++this.gen;
    await this.run(gen);
  }

  dispose(): void {
    this.gen++;
  }

  private push(gen: number, line: LogLine): void {
    if (gen !== this.gen) return;
    this.lines = [...this.lines, line];
    this.deps.onLog(this.lines);
  }

  private async run(gen: number): Promise<"done" | "stale" | "failed"> {
    this.position = (this.position % BATCHES_PER_DAY) + 1;
    const { tier, deadEnd, reduced } = this.opts;
    const { now, onStatus, onPlaying } = this.deps;
    const t0 = now();
    const calls: HookName[] = [];
    const note = (name: HookName) => () => {
      calls.push(name);
      this.push(gen, { ms: Math.round(now() - t0), text: name });
    };
    this.lines = [];
    this.deps.onLog(this.lines);
    onPlaying(true);
    onStatus(batchStatus(this.position, reduced));
    // The timeline runs on animation frames. If none arrive, say so instead of sitting silent.
    void this.deps.sleep(WATCHDOG_MS).then(() => {
      if (gen === this.gen && calls.length === 0)
        onStatus(
          "No hook calls after 5 seconds. The frame loop may be paused, for example in a background tab.",
        );
    });
    try {
      await this.renderer.playBatch(fakePlan(tier, deadEnd, this.position), {
        onRouteLaid: note("onRouteLaid"),
        onSignalArrived: note("onSignalArrived"),
        onBackwardDone: note("onBackwardDone"),
      });
      if (gen !== this.gen) return "stale";
      const problem = orderProblem(calls);
      const missing = calls.length < 3 && !problem;
      const text = problem
        ? `order problem: ${problem}`
        : missing
          ? `only ${calls.length} of 3 hooks fired`
          : "playBatch resolved, order ok";
      this.push(gen, { ms: Math.round(now() - t0), text });
      onPlaying(false);
      return "done";
    } catch (err) {
      if (gen !== this.gen) return "stale";
      const msg = err instanceof Error ? err.message : String(err);
      this.push(gen, {
        ms: Math.round(now() - t0),
        text: `playBatch failed: ${msg}`,
      });
      onStatus(`playBatch failed: ${msg}`);
      onPlaying(false);
      return "failed";
    }
  }
}

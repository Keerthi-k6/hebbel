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
  /**
   * Resolves after the given milliseconds, or at once when the signal aborts (the timer
   * must be cleared). Injected so tests run without waiting.
   */
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  onLog: (lines: readonly LogLine[]) => void;
  onStatus: (text: string) => void;
  onPlaying: (playing: boolean) => void;
  /** The loop ended because a batch failed. The page uses it to enable Resume loop. */
  onLoopStopped: () => void;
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
  private loopGen = 0; // bumped to end the loop
  private runGen = 0; // bumped when a newer run or dispose makes older output stale
  private position = 0;
  private lines: LogLine[] = [];
  private loopAc = new AbortController();
  private runAc: AbortController | null = null;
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

  private endLoop(): number {
    this.loopAc.abort();
    this.loopAc = new AbortController();
    return ++this.loopGen;
  }

  /** Loops batches until paused, disposed or one fails. */
  async startLoop(): Promise<void> {
    const loop = this.endLoop();
    while (loop === this.loopGen) {
      const outcome = await this.run();
      if (loop !== this.loopGen) return;
      if (outcome === "failed") {
        this.deps.onLoopStopped();
        return;
      }
      if (outcome !== "done") return;
      await this.deps.sleep(PAUSE_MS, this.loopAc.signal);
    }
  }

  /** Ends the loop. A batch on screen finishes and keeps logging. */
  pause(): void {
    this.endLoop();
    this.deps.onStatus("Paused. Play batch runs one batch.");
  }

  /** Ends the loop and runs one batch. A batch still on screen is replaced quietly. */
  async playOnce(): Promise<void> {
    this.endLoop();
    await this.run();
  }

  dispose(): void {
    this.endLoop();
    this.runGen++;
    this.runAc?.abort();
  }

  private async run(): Promise<"done" | "stale" | "failed"> {
    const gen = ++this.runGen;
    this.runAc?.abort();
    const ac = new AbortController();
    this.runAc = ac;
    const current = () => gen === this.runGen;
    const push = (line: LogLine) => {
      if (!current()) return;
      this.lines = [...this.lines, line];
      this.deps.onLog(this.lines);
    };
    this.position = (this.position % BATCHES_PER_DAY) + 1;
    const { tier, deadEnd, reduced } = this.opts;
    const { now, onStatus, onPlaying } = this.deps;
    const t0 = now();
    const calls: HookName[] = [];
    const note = (name: HookName) => () => {
      calls.push(name);
      push({ ms: Math.round(now() - t0), text: name });
    };
    this.lines = [];
    this.deps.onLog(this.lines);
    onPlaying(true);
    onStatus(batchStatus(this.position, reduced));
    // The timeline runs on animation frames. If none arrive, say so instead of sitting silent.
    // The timer is cleared once the batch settles, so it cannot overwrite a result.
    void this.deps.sleep(WATCHDOG_MS, ac.signal).then(() => {
      if (!ac.signal.aborted && current() && calls.length === 0)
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
      if (!current()) return "stale";
      const problem = orderProblem(calls);
      const missing = calls.length < 3 && !problem;
      push({
        ms: Math.round(now() - t0),
        text: problem
          ? `order problem: ${problem}`
          : missing
            ? `only ${calls.length} of 3 hooks fired`
            : "playBatch resolved, order ok",
      });
      return "done";
    } catch (err) {
      if (!current()) return "stale";
      const msg = err instanceof Error ? err.message : String(err);
      push({ ms: Math.round(now() - t0), text: `playBatch failed: ${msg}` });
      onStatus(`playBatch failed: ${msg}`);
      return "failed";
    } finally {
      ac.abort(); // settled: stop the watchdog
      if (current()) onPlaying(false);
    }
  }
}

import type {
  BatchHooks,
  BatchPlan,
  EpochSummary,
  MascotMood,
  MascotVisual,
  NetworkVisualState,
  TierId,
} from "@hebbel/contracts";
import { stageFor } from "@hebbel/game-core";
import { FAST_SPEED } from "../play/director";
import {
  BATCHES,
  LAB_MODEL_B,
  type LabBatch,
  labBatch,
  labNetwork,
  type TierChoice,
  tierFor,
} from "./fixtures";
import { HOOK_ORDER, type HookName, orderProblem } from "./hookLog";

export type CameraChoice = "first-person" | "chase";
export type StageChoice = "model" | 0 | 1 | 2 | 3 | 4;
export type MoodChoice = "auto" | MascotMood;

export const MOODS: readonly MascotMood[] = [
  "awake",
  "meh",
  "sad",
  "sleep",
  "happy",
  "listen",
  "think",
  "smug",
  "dizzy",
  "dim",
];

/** Skip plays the rest of a batch this much faster. */
export const SKIP_SPEED = 12;

/** The mood after a batch, as the game picks it. */
export const TIER_MOOD: Record<TierId, MascotMood> = {
  hall: "dizzy",
  slop: "meh",
  baseline: "meh",
  fine: "happy",
  emergent: "happy",
  frontier: "smug",
};

export interface LabOptions {
  tier: TierChoice;
  deadEnd: boolean;
  camera: CameraChoice;
  stage: StageChoice;
  mood: MoodChoice;
  fast: boolean;
  reduceEffects: boolean;
}

export const DEFAULT_OPTIONS: LabOptions = {
  tier: "scripted",
  deadEnd: false,
  camera: "first-person",
  stage: "model",
  mood: "auto",
  fast: false,
  reduceEffects: false,
};

/** The part of the renderer the lab drives. The dev-only methods are optional. */
export interface LabRenderer {
  setNetwork(state: NetworkVisualState): void;
  setMascot(mascot: MascotVisual): void;
  playBatch(plan: BatchPlan, hooks?: BatchHooks): Promise<void>;
  playEpochEnd(summary: EpochSummary): Promise<void>;
  setSpeed(multiplier: number): void;
  setQuality(quality: "high" | "low"): void;
  setCamera?(camera: CameraChoice): void;
  devShowExpressions?(on?: boolean): void;
}

export interface HookLine {
  n: number;
  ms: number;
  text: string;
}

export interface LabSnapshot {
  options: LabOptions;
  /** The prompt that plays next, 1 to 7. */
  position: number;
  playing: boolean;
  log: readonly HookLine[];
  last: LabBatch | null;
  sheetOn: boolean;
  error: string | null;
}

export interface LabDeps {
  now: () => number;
}

const stageOf = (o: LabOptions): MascotVisual["stage"] =>
  o.stage === "model" ? stageFor(LAB_MODEL_B) : o.stage;

/**
 * Drives one renderer from fixtures. It sees only the lab renderer shape, so a fake stands in
 * for tests. Starting a new run makes older output stale: a stale run writes nothing.
 */
export class LabController {
  private opts: LabOptions = { ...DEFAULT_OPTIONS };
  private position = 1;
  private playing = false;
  private lines: HookLine[] = [];
  private last: LabBatch | null = null;
  private sheetOn = false;
  private error: string | null = null;
  private gen = 0;
  private snap: LabSnapshot;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly renderer: LabRenderer,
    private readonly deps: LabDeps,
  ) {
    this.snap = this.build();
    this.reset();
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): LabSnapshot => this.snap;

  private build(): LabSnapshot {
    return {
      options: this.opts,
      position: this.position,
      playing: this.playing,
      log: this.lines,
      last: this.last,
      sheetOn: this.sheetOn,
      error: this.error,
    };
  }

  private publish(): void {
    this.snap = this.build();
    for (const fn of [...this.listeners]) fn();
  }

  private guard(fn: () => void): void {
    try {
      fn();
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
    }
  }

  private mascot(mood: MascotMood): void {
    this.guard(() =>
      this.renderer.setMascot({ stage: stageOf(this.opts), mood }),
    );
  }

  /** Pushes every option to the renderer. */
  private apply(): void {
    const o = this.opts;
    this.guard(() => this.renderer.setSpeed(o.fast ? FAST_SPEED : 1));
    this.guard(() =>
      this.renderer.setQuality(o.reduceEffects ? "low" : "high"),
    );
    this.guard(() => this.renderer.setCamera?.(o.camera));
    if (!this.playing) this.mascot(o.mood === "auto" ? "awake" : o.mood);
  }

  setOptions(patch: Partial<LabOptions>): void {
    this.opts = { ...this.opts, ...patch };
    this.error = null;
    this.apply();
    this.publish();
  }

  setSheet(on: boolean): void {
    this.sheetOn = on;
    this.guard(() => this.renderer.devShowExpressions?.(on));
    this.publish();
  }

  /** Back to the first prompt with the network as it starts the day. */
  reset(): void {
    this.gen++;
    this.position = 1;
    this.playing = false;
    this.lines = [];
    this.last = null;
    this.error = null;
    this.guard(() => this.renderer.setNetwork(labNetwork(1)));
    this.apply();
    this.publish();
  }

  /** Plays the batch at the current position. Returns null when one is already playing or it fails. */
  playBatch(): Promise<LabBatch | null> {
    if (this.playing) return Promise.resolve(null);
    return this.run(
      labBatch(
        this.position,
        tierFor(this.position, this.opts.tier, this.opts.deadEnd),
      ),
      true,
    );
  }

  /** Plays the last batch again without moving on. Null when there is none or one is playing. */
  replay(): Promise<LabBatch | null> {
    if (this.playing || !this.last) return Promise.resolve(null);
    return this.run(this.last, false);
  }

  private async run(
    batch: LabBatch,
    advance: boolean,
  ): Promise<LabBatch | null> {
    const gen = ++this.gen;
    const t0 = this.deps.now();
    const calls: HookName[] = [];
    const note = (name: HookName) => () => {
      if (gen !== this.gen) return;
      calls.push(name);
      this.lines = [
        ...this.lines,
        {
          n: this.lines.length + 1,
          ms: Math.round(this.deps.now() - t0),
          text: name,
        },
      ];
      this.publish();
    };
    this.playing = true;
    this.lines = [];
    this.error = null;
    this.apply();
    this.guard(() => this.renderer.setNetwork(batch.before));
    this.mascot("think");
    this.publish();
    try {
      await this.renderer.playBatch(batch.plan, {
        onRouteLaid: note("onRouteLaid"),
        onSignalArrived: note("onSignalArrived"),
        onBackwardDone: note("onBackwardDone"),
      });
      if (gen !== this.gen) return null;
      const problem = orderProblem(calls);
      const missing = calls.length < HOOK_ORDER.length && !problem;
      this.lines = [
        ...this.lines,
        {
          n: this.lines.length + 1,
          ms: Math.round(this.deps.now() - t0),
          text: problem
            ? `order problem: ${problem}`
            : missing
              ? `only ${calls.length} of ${HOOK_ORDER.length} hooks fired`
              : "playBatch resolved, order ok",
        },
      ];
      this.guard(() => this.renderer.setNetwork(batch.after));
      this.mascot(
        this.opts.mood === "auto" ? TIER_MOOD[batch.tier] : this.opts.mood,
      );
      this.last = batch;
      if (advance) this.position = (this.position % BATCHES) + 1;
      this.playing = false;
      this.restoreSpeed();
      this.publish();
      return batch;
    } catch (err) {
      if (gen !== this.gen) return null;
      const msg = err instanceof Error ? err.message : String(err);
      this.lines = [
        ...this.lines,
        {
          n: this.lines.length + 1,
          ms: Math.round(this.deps.now() - t0),
          text: `playBatch failed: ${msg}`,
        },
      ];
      this.error = `playBatch failed: ${msg}`;
      this.playing = false;
      this.mascot("awake");
      this.publish();
      return null;
    }
  }

  /** Puts speed back after a skip. */
  private restoreSpeed(): void {
    this.guard(() => this.renderer.setSpeed(this.opts.fast ? FAST_SPEED : 1));
  }

  /** Plays the rest of the running batch much faster. Does nothing when nothing is playing. */
  skip(): void {
    if (!this.playing) return;
    this.guard(() => this.renderer.setSpeed(SKIP_SPEED));
    this.publish();
  }

  /** The end-of-day summary. Call it after prompt 7 (the position has wrapped to 1). */
  async playEpochEnd(summary: EpochSummary): Promise<void> {
    if (this.playing) return;
    const gen = ++this.gen;
    this.playing = true;
    this.publish();
    try {
      await this.renderer.playEpochEnd(summary);
    } catch (err) {
      this.error = `playEpochEnd failed: ${err instanceof Error ? err.message : String(err)}`;
    }
    if (gen !== this.gen) return;
    this.playing = false;
    this.reset();
  }

  dispose(): void {
    this.gen++;
    this.listeners.clear();
  }
}

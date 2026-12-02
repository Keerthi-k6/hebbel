import {
  type BatchHooks,
  type BatchPlan,
  BatchPlanSchema,
  type MascotMood,
  type MascotVisual,
  type NetworkVisualState,
  type SceneRenderer,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import { stageFor } from "@hebbel/game-core";
import type {
  ScoredSnapshot,
  SessionController,
  SessionSnapshot,
} from "../game/session";
import {
  type DirectorAudio,
  isStrongTier,
  neuronPan,
  routeGaps,
  THINK_BLOOP_MS,
  VOICE_DELAY_S,
  whooshMs,
} from "./audio-cues";
import { createFrameBudget, type FrameBudget } from "./frame-budget";
import { type SavedTotals, sumPoints } from "./saved";

/**
 * The director sits between the session controller and the scene renderer (D-032b). It holds the
 * order of calls, so the interface stays a plain function of what it publishes.
 *
 * It knows the renderer only through the SceneRenderer contract, and it never looks at answers:
 * it passes on the tier, the plan and the two network states the controller computed.
 *
 * Rules it keeps:
 * - A scored answer plays as setNetwork(before), playBatch(plan), then, only after the pull-out
 *   ended, animationDone. The card snapshot carries `after`, and only then is setNetwork(after)
 *   called. The card is published after that call.
 * - Renderer plays never overlap: each one waits for the one before it.
 * - Calls are keyed, so the controller's timer ticks and settings changes never repeat a
 *   setNetwork (which would cancel a play in progress).
 * - Nothing here disposes the renderer from inside a hook.
 */

type Stage = MascotVisual["stage"];

export const FAST_SPEED = 2;
/** Pause before a card moves on by itself when "wait for me" is off (estimate). */
export const AUTO_CONTINUE_MS = 4000;
/** How long the first-run caption stays when the card has not opened yet (estimate). */
export const FIRST_RUN_CAPTION_MS = 2400;

export const TIER_MOOD: Record<TierId, MascotMood> = {
  hall: "dizzy",
  slop: "meh",
  baseline: "meh",
  fine: "happy",
  emergent: "happy",
  frontier: "smug",
};

const MOODS: readonly MascotMood[] = [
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

export const TEXT_MODE_NOTE =
  "The scene couldn't start, so you're playing with text and cards.";
export const LOW_QUALITY_NOTE =
  "This device is struggling, so the scene switched to low quality.";

export type SceneMode = "pending" | "canvas" | "text";

export interface DirectorView {
  /** The snapshot, published after the renderer calls for it were made. */
  snapshot: SessionSnapshot;
  scene: SceneMode;
  /**
   * The mascot stage: the saved total plus today's points so far (D-048), so it can grow during
   * the day. The last answer's growth waits for the epoch end.
   */
  stage: Stage;
  /** Billions saved before today's epoch. */
  baseB: number;
  loss: number;
  epoch: number;
  /** Quiet one-liners: text mode, low quality. */
  notes: string[];
  /** True while a replay hides the card. */
  replaying: boolean;
  /** The player's last typed answer, kept for a card whose answer has no display name. */
  lastAnswer: string;
  /** Reduce effects: the setting, or the system reduced-motion preference. */
  reduceEffects: boolean;
  /**
   * True while the first-run caption (D-085) should show: once, on the first arrival of
   * a first run. The copy lives in the interface; the director only says when.
   */
  arrivalCaption: boolean;
}

export interface DirectorDeps {
  controller: SessionController;
  readTotals: () => SavedTotals;
  /** The system "reduce motion" preference. */
  reducedMotion?: boolean;
  /** Runs `fn` after `ms`; returns the cancel function. Defaults to setTimeout. */
  timer?: (fn: () => void, ms: number) => () => void;
  autoContinueMs?: number;
  /**
   * Sound, behind its interface (P1-58). Optional: without it the game plays in silence,
   * and a failing call never takes the page down.
   */
  audio?: DirectorAudio;
}

const defaultTimer = (fn: () => void, ms: number) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

export function validPlan(
  plan: BatchPlan,
  before: NetworkVisualState,
): boolean {
  if (!BatchPlanSchema.safeParse(plan).success) return false;
  // The schema allows any non-negative index. The renderer needs ones that exist.
  const layers = before.topology.layers;
  const neuron = (n: { layer: number; index: number }) =>
    n.layer < layers.length && n.index < (layers[n.layer] ?? 0);
  const edge = (e: { layer: number; from: number; to: number }) =>
    e.layer < layers.length &&
    e.from < (layers[e.layer - 1] ?? 0) &&
    e.to < (layers[e.layer] ?? 0);
  return (
    plan.path.every(neuron) &&
    plan.activeEdges.every(edge) &&
    plan.weightDeltas.every((d) => edge(d.edge)) &&
    (plan.deadNeuron === null || neuron(plan.deadNeuron))
  );
}

function mascotOk(m: MascotVisual): boolean {
  return (
    Number.isInteger(m.stage) &&
    m.stage >= 0 &&
    m.stage <= 4 &&
    MOODS.includes(m.mood)
  );
}

export class PlayDirector {
  private readonly c: SessionController;
  private readonly timer: NonNullable<DirectorDeps["timer"]>;
  private readonly autoMs: number;
  private readonly audio: DirectorAudio | null;
  private readonly listeners = new Set<() => void>();
  private readonly budget: FrameBudget;
  private renderer: SceneRenderer | null = null;
  private unsubscribe: (() => void) | null = null;
  private disposed = false;
  private view: DirectorView;
  private autoLow = false;
  private lastSettingsKey = "";
  private mascotKey = "";
  private netKey = "";
  private batchKey = "";
  private epochKey = "";
  private autoKey = "";
  private cutKey = "";
  /** The last phase seen, so a cue fires when a phase is entered, not on every tick. */
  private lastPhase: SessionSnapshot["phase"] | "" = "";
  /** The last value the sound switch was applied as, so it is sent once. */
  private soundOn: boolean | null = null;
  private cancelAuto: (() => void) | null = null;
  private runToken = 0;
  private playing: Promise<void> | null = null;
  /** The thinking bloops' next blip, or null while they are quiet (item 20). */
  private cancelBloop: (() => void) | null = null;
  private sawRound = false;
  private lastBatch: { snap: ScoredSnapshot } | null = null;
  private baseKnown = false;
  private wanted: { key: string; state: NetworkVisualState } | null = null;
  /** Captured at the intro: the stored state showed a first run (no results yet). */
  private firstRun = false;
  private captionShown = false;
  private cancelCaption: (() => void) | null = null;

  constructor(private readonly deps: DirectorDeps) {
    this.c = deps.controller;
    this.timer = deps.timer ?? defaultTimer;
    this.autoMs = deps.autoContinueMs ?? AUTO_CONTINUE_MS;
    this.audio = deps.audio ?? null;
    this.budget = createFrameBudget({ onSlow: () => this.switchToLow() });
    this.view = {
      snapshot: this.c.getSnapshot(),
      scene: "pending",
      stage: 0,
      baseB: 0,
      loss: Number.NaN,
      epoch: 1,
      notes: [],
      replaying: false,
      lastAnswer: "",
      reduceEffects: deps.reducedMotion === true,
      arrivalCaption: false,
    };
  }

  // ---- store for the interface ----

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getView = (): DirectorView => this.view;

  private publish(patch: Partial<DirectorView>): void {
    if (this.disposed) return;
    this.view = { ...this.view, ...patch };
    for (const l of [...this.listeners]) l();
  }

  // ---- life cycle ----

  /** Starts listening to the controller. Call before `controller.start()`. */
  attach(): void {
    if (this.unsubscribe || this.disposed) return;
    this.unsubscribe = this.c.subscribe(() =>
      this.handle(this.c.getSnapshot()),
    );
    this.handle(this.c.getSnapshot());
  }

  /** The scene is ready. Draws the current state with no animation. */
  setRenderer(renderer: SceneRenderer): void {
    if (this.disposed || this.renderer) return;
    this.renderer = renderer;
    this.mascotKey = "";
    this.netKey = "";
    this.lastSettingsKey = "";
    try {
      renderer.onFrameStats?.((s) => this.budget.report(s.frameMs));
    } catch {
      // A renderer without stats still draws.
    }
    this.publish({ scene: "canvas" });
    if (this.wanted) this.setNetwork(this.wanted.key, this.wanted.state);
    this.handle(this.c.getSnapshot());
  }

  /** The scene could not start. The game goes on as text and cards. */
  setSceneFailed(): void {
    if (this.disposed || this.renderer) return;
    this.publish({ scene: "text", notes: this.notesWith(TEXT_MODE_NOTE) });
  }

  /** Stops listening. It does not dispose the renderer: the page owns that. */
  dispose(): void {
    this.disposed = true;
    this.runToken++;
    this.cancelAuto?.();
    this.cancelAuto = null;
    this.cancelCaption?.();
    this.cancelCaption = null;
    this.stopBloops();
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.listeners.clear();
    this.renderer = null;
  }

  // ---- actions from the interface ----

  submit(text: string): Promise<void> {
    this.view = { ...this.view, lastAnswer: text.trim() };
    return this.c.submit(text);
  }

  /** A picture of the network. Rejects when there is no renderer. */
  snapshot(): Promise<Blob> {
    const r = this.renderer;
    if (!r || this.disposed) return Promise.reject(new Error("no scene"));
    try {
      return Promise.resolve(r.snapshot());
    } catch (e) {
      return Promise.reject(e);
    }
  }

  /**
   * Replays what is on screen: the last batch on a card, or, from the voided panel
   * (P1-54), the same prompt with a fresh timer. The interface has one replay action;
   * the phase decides what it means.
   */
  replay(): void {
    if (this.c.getSnapshot().phase === "voided") {
      this.c.replay();
      return;
    }
    const r = this.renderer;
    const last = this.lastBatch;
    const now = this.c.getSnapshot();
    // Only from a shown card with the renderer idle: never over a play that the game waits for.
    if (!r || !last || this.disposed || this.view.replaying || this.playing)
      return;
    if (now.phase !== "scored" || now.step !== "card") return;
    const { snap } = last;
    if (!snap.after || !validPlan(snap.plan, snap.before)) return;
    const after = snap.after;
    const run = ++this.runToken;
    this.cancelAuto?.();
    this.cancelAuto = null;
    this.autoKey = "";
    this.publish({ replaying: true });
    const flow = async () => {
      try {
        r.setNetwork(snap.before);
        this.setTag(r);
        await r.playBatch(snap.plan, this.batchAudio(snap, false));
      } catch {
        // The picture failed; the card comes back all the same.
      }
      this.stopBloops();
      if (run !== this.runToken) return;
      this.safe(() => r.setNetwork(after));
      this.setMascot({
        stage: this.view.stage,
        mood: TIER_MOOD[snap.plan.tier],
      });
      this.publish({ replaying: false });
      // Starts the auto-continue pause again, if it is on.
      this.handle(this.c.getSnapshot());
    };
    this.playing = flow().finally(() => {
      this.playing = null;
    });
  }

  // ---- reacting to snapshots ----

  private safe(fn: () => void): void {
    try {
      fn();
    } catch {
      // A bad value or a failed renderer must not take the page down.
    }
  }

  /** One sound call, guarded: a failing cue means silence, never an error (P1-58). */
  private withAudio(fn: (a: DirectorAudio) => void): void {
    if (!this.audio) return;
    try {
      fn(this.audio);
    } catch {
      // The game plays on in silence.
    }
  }

  /**
   * The thinking bloops (item 20): a soft think blip every 420 ms while the tunnel plays,
   * the reference's cadence (T:1873). They start with the batch and stop when the route is
   * laid (the whoosh takes over), when the play ends, or when the director is disposed.
   */
  private startBloops(): void {
    this.stopBloops();
    this.bloopLoop();
  }

  private bloopLoop(): void {
    if (this.disposed) return;
    this.cancelBloop = this.timer(() => {
      this.cancelBloop = null;
      if (this.disposed) return;
      this.withAudio((a) => a.voice("think"));
      this.bloopLoop();
    }, THINK_BLOOP_MS);
  }

  private stopBloops(): void {
    this.cancelBloop?.();
    this.cancelBloop = null;
  }

  private setMascot(m: MascotVisual): void {
    const r = this.renderer;
    if (!r || !mascotOk(m)) return;
    const key = `${m.stage}:${m.mood}:${m.evolving === true}`;
    if (key === this.mascotKey) return;
    this.mascotKey = key;
    this.safe(() => r.setMascot(m));
  }

  private setNetwork(key: string, state: NetworkVisualState): void {
    // Remembered, so a scene that starts late draws the overview as it stands.
    this.wanted = { key, state };
    const r = this.renderer;
    if (!r || key === this.netKey) return;
    this.netKey = key;
    this.safe(() => r.setNetwork(state));
  }

  private notesWith(note: string): string[] {
    return this.view.notes.includes(note)
      ? this.view.notes
      : [...this.view.notes, note];
  }

  /**
   * The brief's first-run caption (D-085): one short line on the first arrival of a first
   * run, never later. It clears by itself after a fixed time (estimate) and when the card
   * opens. It is a flag for the interface: it blocks nothing and carries no state.
   */
  private showFirstRunCaption(): void {
    if (this.captionShown || !this.firstRun || this.disposed) return;
    this.captionShown = true;
    this.publish({ arrivalCaption: true });
    this.cancelCaption?.();
    this.cancelCaption = this.timer(() => {
      this.cancelCaption = null;
      if (!this.disposed) this.closeCaption();
    }, FIRST_RUN_CAPTION_MS);
  }

  private closeCaption(): void {
    this.cancelCaption?.();
    this.cancelCaption = null;
    if (this.view.arrivalCaption) this.publish({ arrivalCaption: false });
  }

  private applySettings(s: SessionSnapshot): void {
    if (!("settings" in s)) return;
    const reduce = s.settings.reduceEffects || this.deps.reducedMotion === true;
    if (reduce !== this.view.reduceEffects)
      this.view = { ...this.view, reduceEffects: reduce };
    // The sound switch follows the setting; reduce effects is a separate switch (P1-58).
    if (this.audio && s.settings.sound !== this.soundOn) {
      this.soundOn = s.settings.sound;
      this.withAudio((a) => a.setEnabled(this.soundOn === true));
    }
    const r = this.renderer;
    if (!r) return;
    const key = `${s.settings.fastMode}:${s.settings.reduceEffects}:${this.autoLow}`;
    if (key === this.lastSettingsKey) return;
    this.lastSettingsKey = key;
    this.safe(() => r.setSpeed(s.settings.fastMode ? FAST_SPEED : 1));
    this.safe(() =>
      r.setQuality(s.settings.reduceEffects || this.autoLow ? "low" : "high"),
    );
  }

  private switchToLow(): void {
    if (this.autoLow || this.disposed) return;
    this.autoLow = true;
    this.lastSettingsKey = "";
    this.applySettings(this.view.snapshot);
    this.publish({ notes: this.notesWith(LOW_QUALITY_NOTE) });
  }

  private scheduleAuto(key: string, on: boolean): void {
    if (!on) {
      this.cancelAuto?.();
      this.cancelAuto = null;
      this.autoKey = "";
      return;
    }
    if (key === this.autoKey) return;
    this.cancelAuto?.();
    this.autoKey = key;
    this.cancelAuto = this.timer(() => {
      this.cancelAuto = null;
      if (!this.disposed) this.c.continue();
    }, this.autoMs);
  }

  private handle(s: SessionSnapshot): void {
    if (this.disposed) return;
    this.applySettings(s);
    // Cues fire when a phase is entered; ticks and settings changes never repeat one (P1-58).
    const entered = s.phase !== this.lastPhase;
    this.lastPhase = s.phase;
    const patch: Partial<DirectorView> = { snapshot: s };
    const day = "dayId" in s ? s.dayId : "";
    let auto: { key: string; on: boolean } = { key: "", on: false };
    switch (s.phase) {
      case "loading":
      case "error":
        break;
      case "intro": {
        const totals = this.deps.readTotals();
        this.sawRound = false;
        this.baseKnown = true;
        // The first-run caption (D-085) is decided here, before any answer is saved: by
        // the first arrival the state may already hold the round's result.
        this.firstRun = totals.firstRun;
        // A reload mid-day: the saved total does not hold today's answers yet, the strip does.
        const stage = this.stageSoFar(
          totals.stage,
          totals.pointsAllTime,
          s.strip,
          s.position,
        );
        Object.assign(patch, {
          stage,
          baseB: totals.pointsAllTime,
          loss: s.network.loss,
          epoch: s.network.epoch,
        });
        this.setNetwork(`intro:${day}`, s.network);
        this.setMascot({ stage, mood: "awake" });
        break;
      }
      case "prompt":
      case "no_signal":
        this.sawRound = true;
        this.setMascot({ stage: this.view.stage, mood: "listen" });
        // The prompt appears: the listen voice. A no-signal reply stays quiet (P1-58).
        if (entered && s.phase === "prompt")
          this.withAudio((a) => a.voice("listen"));
        break;
      case "judging":
        this.sawRound = true;
        this.setMascot({ stage: this.view.stage, mood: "think" });
        if (entered) this.withAudio((a) => a.voice("think"));
        break;
      case "scored":
        this.sawRound = true;
        if (s.step === "animating") {
          this.startBatch(s);
          patch.loss = s.before.loss;
          patch.epoch = s.before.epoch;
        } else if (s.after) {
          const key = `${day}:${s.position}`;
          this.lastBatch = { snap: s };
          // The card opens: the first-run caption goes at once, timer or not (D-085).
          this.closeCaption();
          // The pull-out is over (or skipped). Only now does the renderer get `after`.
          this.setNetwork(`after:${key}`, s.after);
          if (s.skipped && this.cutKey !== key) {
            // A skip cuts the whoosh and any queued cue (P1-58), and stops the bloops.
            this.cutKey = key;
            this.stopBloops();
            this.withAudio((a) => a.cut());
          }
          // D-048: a threshold crossed on this answer grows the mascot now, once, after the pull-out.
          const grown = this.growthAt(s);
          this.setMascot({
            stage: grown ?? this.view.stage,
            mood: TIER_MOOD[s.card.tier],
            ...(grown === null ? {} : { evolving: true }),
          });
          if (grown !== null) patch.stage = grown;
          patch.loss = s.after.loss;
          patch.epoch = s.after.epoch;
          auto = { key: `card:${key}`, on: s.autoContinue };
        }
        break;
      case "timeout":
        this.sawRound = true;
        if (entered) this.withAudio((a) => a.cue("lost"));
        this.setNetwork(`timeout:${day}:${s.position}`, s.network);
        this.setMascot({ stage: this.view.stage, mood: "sad" });
        patch.loss = s.network.loss;
        patch.epoch = s.network.epoch;
        auto = { key: `timeout:${day}:${s.position}`, on: s.autoContinue };
        break;
      case "voided":
        // Nothing was recorded and nothing trained: the mascot just dims (P1-54).
        this.sawRound = true;
        this.setMascot({ stage: this.view.stage, mood: "dim" });
        break;
      case "epoch_end":
        this.endOfEpoch(s, patch);
        break;
    }
    this.scheduleAuto(auto.key, auto.on);
    this.publish(patch);
  }

  /** The stage that the saved total, plus the answers already in today's strip, gives. */
  private stageSoFar(
    savedStage: Stage,
    base: number,
    strip: readonly (TierId | "timeout" | null)[],
    position: number,
  ): Stage {
    // The last prompt's growth belongs to the epoch end, so a reload there keeps the earlier stage.
    const done =
      position >= strip.length ? strip.slice(0, position - 1) : strip;
    const today = sumPoints(done, (t) => TIERS[t].points);
    const derived = stageFor(base + today);
    return derived > savedStage ? derived : savedStage;
  }

  /**
   * The stage this card grows the mascot to, or null. Only a scored answer that crossed a
   * threshold grows it; a hallucination never does, and the last answer waits for the epoch end.
   */
  private growthAt(s: ScoredSnapshot): Stage | null {
    if (s.card.tier === "hall" || s.position >= s.strip.length) return null;
    const today = sumPoints(s.strip, (t) => TIERS[t].points);
    const next = stageFor(this.view.baseB + today);
    return next > this.view.stage ? next : null;
  }

  /** The overview is already right from the last card; the epoch end only adds the celebration. */
  private endOfEpoch(
    s: Extract<SessionSnapshot, { phase: "epoch_end" }>,
    patch: Partial<DirectorView>,
  ): void {
    const day = s.dayId;
    const key = `${day}:end`;
    patch.loss = s.summary.lossEnd;
    patch.epoch = s.summary.epoch;
    if (!this.baseKnown) {
      // A finished day opens straight here: the saved total already holds today's points.
      this.baseKnown = true;
      patch.baseB = Math.max(
        0,
        this.deps.readTotals().pointsAllTime - s.summary.points,
      );
    }
    if (this.epochKey === key) return;
    this.epochKey = key;
    const { stageAfter } = s.summary;
    // Growths already shown during the day are not celebrated again (D-048).
    const stageBefore = Math.min(
      stageAfter,
      Math.max(s.summary.stageBefore, this.view.stage),
    ) as Stage;
    const summary = { ...s.summary, stageBefore };
    const r = this.renderer;
    if (!this.sawRound) {
      // Reload on a finished day: no animation.
      patch.stage = stageAfter;
      this.setNetwork(`end:${key}`, s.network);
      this.setMascot({ stage: stageAfter, mood: "awake" });
      return;
    }
    patch.stage = stageBefore;
    this.setMascot({ stage: stageBefore, mood: "awake" });
    if (!r) {
      patch.stage = stageAfter;
      return;
    }
    const run = ++this.runToken;
    const flow = async () => {
      await this.playing;
      if (run !== this.runToken) return;
      try {
        await r.playEpochEnd(summary);
      } catch {
        // The celebration is optional.
      }
      if (run !== this.runToken) return;
      const grew = stageAfter > stageBefore;
      this.setMascot({
        stage: stageAfter,
        mood: grew ? "happy" : "awake",
      });
      // A growth at the epoch end: the frontier chord with the happy voice (P1-58).
      if (grew)
        this.withAudio((a) => {
          a.cue("chord", { tier: "frontier" });
          a.voice("happy", { strong: true });
        });
      this.publish({ stage: stageAfter });
    };
    this.playing = flow().finally(() => {
      this.playing = null;
    });
  }

  /**
   * The sound for one batch, from the renderer's hooks (P1-58): the whoosh as the tunnel
   * rushes, one neuron note per lit layer on the way (P1-59) with the top of the ladder
   * when the route is laid (item 11), then at arrival the boing and the mood voice a beat
   * later. The connect-back plays from the trace hooks (contract change 5): one note per
   * point the reverse pulse reaches, the dead-end cue at the fizzle, and the tier chord when
   * the pulse finishes (the reference's placement, T:2368). The chord and the dead-end cue
   * stay away from the arrival so they never duck the mascot's own voice (D-086,
   * arrival-compare items 6, 7, 16, 21). A renderer that never calls the trace hooks still
   * plays its chord or dead-end cue at onBackwardDone, once per batch — the fallback
   * placement P1-99 put in. `live` is true only for the play the game waits for: a replay
   * never fires the first-run caption (D-085), which belongs to the first arrival alone.
   */
  private batchAudio(s: ScoredSnapshot, live: boolean): BatchHooks {
    // Once per batch: the reveal cue (chord or dead-end) plays exactly once, from the trace
    // hook when the renderer calls it, or at onBackwardDone when it does not. The guard
    // lives in this closure, so a replay of the batch, which builds fresh hooks, plays it
    // again as it should.
    let revealCued = false;
    const reveal = (fn: (a: DirectorAudio) => void): void =>
      this.withAudio((a) => {
        if (revealCued) return;
        revealCued = true;
        fn(a);
      });
    // The forward notes (item 11): the reference plays i=0 before layer 1 and i=L per layer
    // up to its mascot link (T:2503-2509), so a success carries six notes and a dead end
    // three. The hook carries one note per layer with edges, so the director remembers how
    // many lit and plays the missing top of the ladder when the route is laid.
    let litSteps = 0;
    let sawLayer = false;
    const note = (index: number, pan: number): void =>
      this.withAudio((a) => {
        // The audio queue keeps at least 70 ms between notes, so the calls may arrive
        // together without merging. A hallucination passes tier hall, and the engine steps
        // down its muffled falling ladder.
        a.cue("neuron", { index, tier: s.plan.tier, pan });
      });
    // The thinking bloops (item 20) run from here — the tunnel's first frame — until the
    // route is laid or the play ends.
    this.startBloops();
    return {
      onBackwardDone: () =>
        reveal((a) => {
          // The fallback (contract change 5): a renderer that never called the trace hooks
          // still plays its reveal cue here, late. When the trace played it, this is quiet.
          if (s.plan.reachesOutput) a.cue("chord", { tier: s.plan.tier });
          else a.cue("deadend");
        }),
      onTraceNode: (index, _count, pan) =>
        this.withAudio((a) => {
          // One note per point of the reverse path (contract change 5), panned from the
          // point's screen position. A hallucination passes tier hall, and the engine
          // steps down its muffled falling ladder. The audio queue keeps at least 70 ms
          // between notes, so the calls may arrive together without merging.
          a.cue("neuron", { index, tier: s.plan.tier, pan });
        }),
      onTraceFizzle: () => {
        if (s.plan.reachesOutput) return;
        reveal((a) => a.cue("deadend"));
      },
      onTraceDone: () => {
        if (!s.plan.reachesOutput) return;
        reveal((a) => a.cue("chord", { tier: s.plan.tier }));
      },
      onLayerLit: (step) => {
        sawLayer = true;
        litSteps = Math.max(litSteps, step + 1);
        note(step, neuronPan(step));
      },
      onRouteLaid: () => {
        // The bloops stop here: the whoosh takes over, as the reference's tunnel phase
        // ends at the signal (T:1873, T:2514).
        this.stopBloops();
        // The top of the ladder (item 11): the layers with edges stop short of the
        // reference's mascot link, so the missing notes play here, where the route reaches
        // the mascot — two more on a success, one on a dead end.
        if (sawLayer) {
          const top = s.plan.reachesOutput ? litSteps + 1 : litSteps;
          for (let i = litSteps; i <= top; i++) note(i, neuronPan(i));
        }
        this.withAudio((a) => {
          a.setWhooshActive(true);
          a.cue("whoosh", {
            duration: whooshMs(
              s.plan.tier,
              s.settings.fastMode,
              s.settings.reduceEffects || this.deps.reducedMotion === true,
              routeGaps(
                s.plan.reachesOutput,
                s.before.topology.layers.length,
                s.plan.deadNeuron?.layer ?? null,
              ),
            ),
          });
        });
      },
      onSignalArrived: () => {
        if (live) this.showFirstRunCaption();
        this.withAudio((a) => {
          a.setWhooshActive(false);
          // The boing rides the arrival hop on a success only. A dead end gets the dizzy
          // voice at once, unpaired and undelayed, as the reference does (T:2548).
          if (s.plan.reachesOutput) a.cue("boing");
          a.voice(TIER_MOOD[s.plan.tier], {
            delay: s.plan.reachesOutput ? VOICE_DELAY_S : 0,
            paired: s.plan.reachesOutput,
            strong: isStrongTier(s.plan.tier),
          });
        });
      },
    };
  }

  /**
   * The tunnel's answer tag (D-089 item 3): the player's own typed answer rides the signal
   * as the page's tag element does. It is text the player already typed on this device; no
   * accepted answer is involved. The knob lives on the concrete renderer, not on the
   * SceneRenderer contract, so the call is feature-detected and a renderer without it
   * simply draws no tag. Blank clears it.
   */
  private setTag(r: SceneRenderer): void {
    (
      r as SceneRenderer & { setBatchTag?: (text: string | null) => void }
    ).setBatchTag?.(this.view.lastAnswer.trim() || null);
  }

  private startBatch(s: ScoredSnapshot): void {
    const key = `${s.dayId}:${s.position}`;
    if (key === this.batchKey) return;
    this.batchKey = key;
    const run = ++this.runToken;
    const r = this.renderer;
    if (!r || !validPlan(s.plan, s.before)) {
      // No scene, or a plan the scene cannot draw: treat the hooks as done at once.
      this.finishSoon(run);
      return;
    }
    const flow = async () => {
      await this.playing;
      if (run !== this.runToken) return;
      try {
        r.setNetwork(s.before);
        this.netKey = `before:${key}`;
        this.setTag(r);
        await r.playBatch(s.plan, this.batchAudio(s, true));
      } catch {
        // A failed play is the same as a finished one for the game.
      }
      this.stopBloops();
      if (run !== this.runToken) return;
      // The pull-out has ended (or the play was cut short): now the card may come.
      this.c.animationDone();
    };
    this.playing = flow().finally(() => {
      this.playing = null;
    });
  }

  /** Calls `animationDone` after the current snapshot has been handled. */
  private finishSoon(run: number): void {
    queueMicrotask(() => {
      if (!this.disposed && run === this.runToken) this.c.animationDone();
    });
  }
}

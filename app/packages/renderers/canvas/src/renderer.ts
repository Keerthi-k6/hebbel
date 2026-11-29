import type {
  BatchHooks,
  BatchPlan,
  EdgeRef,
  EpochSummary,
  MascotMood,
  MascotVisual,
  NetworkTopology,
  NetworkVisualState,
  NeuronRef,
  RendererOptions,
  SceneRenderer,
  TierId,
} from "@hebbel/contracts";
import {
  checkTopology,
  clampInsets,
  computeFrame,
  edgeCount,
  type Frame,
  type Insets,
  isPortrait,
  layerRadius,
  layerU,
  limitView,
  mascotCellSize,
  mascotHalfExtent,
  mascotU,
  neuronAngle,
  neuronCount,
  parseInset,
  project,
  worldPos,
} from "./layout";
import {
  type Blink,
  Blinker,
  mascotCells,
  mascotPose,
  type Pose,
  twinkle,
} from "./mascot";
import { seeded } from "./rng";
import { NEUTRAL_RGB, TIER_IDS_LOCAL, TIER_STYLE } from "./tiers";
import { clamp, ease, easeInOut, lerp, linear, Timeline } from "./timeline";
import { makeSprite, StageBlend, WorldArt, worldParams } from "./world";

export interface CanvasRendererDeps {
  raf?: (callback: (time: number) => void) => number;
  caf?: (id: number) => void;
}

export type BatchPhase = "idle" | "route" | "signal" | "backward";

interface Neuron {
  layer: number;
  index: number;
  ang: number;
  u: number;
  l1: number;
  l2: number;
  act: number; // transient glow, decays
  level: number; // 0..1 learned
  tint: TierId | null;
  dead: boolean;
  lit: number; // input core visibility
  inputTier: TierId | null;
  phase: number;
  sx: number;
  sy: number;
  ss: number;
}

interface Edge {
  layer: number;
  from: number;
  to: number;
  a: Neuron;
  b: Neuron;
  w: number;
  p: number; // route progress 0..1
  bright: number;
  flash: number;
  tier: TierId | null; // tint of the lesson that last used it
  curTier: TierId;
  curFail: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  life: number;
  rgb: string;
  size: number;
}

interface Ring {
  x: number;
  y: number;
  t0: number;
  rgb: string;
  max: number;
}

interface Pulse {
  edge: Edge;
  tier: TierId;
  t0: number;
  dur: number;
}

interface Signal {
  on: boolean;
  prog: number;
  tier: TierId;
  fail: boolean;
  nodes: Neuron[];
  toMascot: boolean;
  x: number;
  y: number;
  lastNear: Neuron | null;
}

interface TrailDot {
  x: number;
  y: number;
  t: number;
  rgb: string;
}

/** The host publishes these (pixels) so the picture stays clear of a status bar and a dock. */
export const INSET_TOP_VAR = "--hb-inset-top";
export const INSET_BOTTOM_VAR = "--hb-inset-bottom";
export const VIEWPORT_H_VAR = "--hb-vh";

const MOOD_LIST: readonly MascotMood[] = [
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
const INSET_POLL_MS = 500;
const WORLD_FADE_MS = 2600;
const WORLD_FADE_REDUCED_MS = 700;
const DRAG_YAW_PER_PX = 0.008;
const DRAG_PITCH_PER_PX = 0.004;
const ABORT = Symbol("aborted");
const TAU = 6.2832;
const MAX_DPR = 2;
const REDUCED_SPEEDUP = 4;
const MAX_SPEED = 1_000_000;

export class CanvasRenderer implements SceneRenderer {
  readonly id = "canvas" as const;

  private readonly raf: NonNullable<CanvasRendererDeps["raf"]>;
  private readonly caf: NonNullable<CanvasRendererDeps["caf"]>;
  private readonly timeline = new Timeline();

  private host: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private world: WorldArt | null = null;
  private readonly blend = new StageBlend();
  private glows = new Map<string, HTMLCanvasElement>();
  private options: RendererOptions = {
    quality: "high",
    reducedMotion: false,
    orientation: "auto",
    devicePixelRatioCap: 2,
  };
  private mounted = false;
  private disposed = false;
  private rafId: number | null = null;

  private width = 300;
  private height = 300;
  private dpr = 1;
  private portrait = false;
  private unit = 1;
  private view: Frame = {
    cx: 150,
    cy: 150,
    along: 100,
    across: 80,
    depth: 40,
    focal: 400,
    portrait: false,
  };
  private insets: Insets = { top: 0, bottom: 0 };
  private insetPollAt = 0;
  private mascotCell = 5;
  private lowFx = false;
  private speed = 1;

  private topology: NetworkTopology = { layers: [7, 10, 10, 6, 3] };
  private layers: Neuron[][] = [];
  private neurons: Neuron[] = [];
  private edges: Edge[] = [];
  private layerOffset: number[] = [];

  private mascot: MascotVisual = { stage: 2, mood: "awake" };
  private mascotPopT = -9999;
  private mascotSet = false;
  private flashT = -9999;
  private moodT = 0;
  private evolveT = -9999;
  private mascotX = 0;
  private mascotY = 0;
  private strongHappy = false;
  private feedKey = "mascot";
  private feedT = -9999;
  private readonly blinker = new Blinker();

  // View turn from a finger or mouse drag. It eases back to rest after release.
  private dragYaw = 0;
  private dragPitch = 0;
  private dragging = false;
  private dragX = 0;
  private dragY = 0;
  private dragId: number | null = null;
  private yawNow = 0;
  private pitchNow = 0;
  private listening = false;

  // Dev-only review sheet that shows every expression at once.
  private sheetOn = false;
  private sheetT0 = 0;
  private sheetDrawn: MascotMood[] = [];
  private readonly sheetBlinkers = MOOD_LIST.map((_, i) => new Blinker(30 + i));

  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private pulses: Pulse[] = [];
  private trail: TrailDot[] = [];
  private signal: Signal = {
    on: false,
    prog: 0,
    tier: "slop",
    fail: false,
    nodes: [],
    toMascot: false,
    x: 0,
    y: 0,
    lastNear: null,
  };
  private shakeUntil = 0;
  private bootProgress = 1;
  private rnd = seeded(2024);

  private runId = 0;
  private phase: BatchPhase = "idle";

  private t = 0;
  private lastT = 0;
  private statStart = -1;
  private statFrames = 0;
  private statsCallback:
    | ((s: { fps: number; frameMs: number }) => void)
    | null = null;

  constructor(deps: CanvasRendererDeps = {}) {
    this.raf =
      deps.raf ??
      ((cb) => {
        if (typeof requestAnimationFrame !== "function") {
          throw new Error("requestAnimationFrame is not available");
        }
        return requestAnimationFrame(cb);
      });
    this.caf =
      deps.caf ??
      ((id) => {
        if (typeof cancelAnimationFrame === "function")
          cancelAnimationFrame(id);
      });
    this.buildNetwork(this.topology);
  }

  /** Test aid: which part of the forward and backward pass is on screen. */
  getPhase(): BatchPhase {
    return this.phase;
  }

  /** Test aid: the weight currently drawn for an edge. */
  getEdgeWeight(ref: EdgeRef): number | undefined {
    return this.edgeAt(ref)?.w;
  }

  /** Test aid: layout used by the last resize. */
  getLayoutInfo(): {
    portrait: boolean;
    dpr: number;
    width: number;
    height: number;
    insets: Insets;
  } {
    return {
      portrait: this.portrait,
      dpr: this.dpr,
      width: this.width,
      height: this.height,
      insets: { ...this.insets },
    };
  }

  /** Test aid: where a neuron is drawn at rest (no sway, no drag). */
  getNeuronAt(ref: NeuronRef): { x: number; y: number } | undefined {
    const n = this.neuronAt(ref);
    if (!n) return undefined;
    const p = project(worldPos(n.u, n.l1, n.l2, this.view), this.view, 0, 0);
    return { x: p.x, y: p.y };
  }

  /** Test aid: where the mascot is drawn at rest. */
  getMascotAt(): { x: number; y: number; cell: number } {
    const p = project(
      worldPos(mascotU(this.topology.layers.length), 0, 0, this.view),
      this.view,
      0,
      0,
    );
    return { x: p.x, y: p.y, cell: this.mascotCell };
  }

  /** Test aid: the stage the world is showing right now (0 to 4, between stages while it fades). */
  getWorldStage(): number {
    return this.blend.value(this.t);
  }

  /** Test aid: the mascot as the renderer holds it. */
  getMascot(): MascotVisual {
    return { ...this.mascot };
  }

  /** Test aid: the speed multiplier in force. */
  getSpeed(): number {
    return this.speed;
  }

  /** Test aid: the current view turn from sway and drag. */
  getView(): { yaw: number; pitch: number } {
    return { yaw: this.yawNow, pitch: this.pitchNow };
  }

  /** Test aid: moods drawn by the last frame of the dev sheet. */
  getSheetMoods(): readonly MascotMood[] {
    return this.sheetDrawn;
  }

  /**
   * Dev only: lays every expression out on one sheet over the scene, each with its own animation,
   * at the current mascot stage. For reviewing faces; the game never calls it.
   */
  devShowExpressions(on = true): void {
    this.sheetOn = on;
    this.sheetT0 = this.t;
    if (!on) this.sheetDrawn = [];
  }

  // ---------------------------------------------------------------- lifecycle

  async mount(host: HTMLElement, options: RendererOptions): Promise<void> {
    if (this.disposed) throw new Error("renderer is disposed");
    if (this.mounted) throw new Error("renderer is already mounted");
    const doc = host.ownerDocument;
    const canvas = doc.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas is not available");
    this.options = { ...options };
    this.lowFx = options.quality === "low";
    this.host = host;
    this.canvas = canvas;
    this.ctx = ctx;
    // pan-y: a vertical swipe still scrolls the page; a horizontal drag turns the picture.
    canvas.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:pan-y;user-select:none";
    host.appendChild(canvas);
    this.buildGlows();
    this.world = new WorldArt(doc);
    this.attachDrag(canvas);
    this.mounted = true;
    this.applySize(host.clientWidth || 300, host.clientHeight || 300, 1);
    this.bootProgress = 1;
    this.lastT = 0;
    this.rafId = this.raf(this.frame);
  }

  resize(width: number, height: number, dpr: number): void {
    if (!this.mounted) return;
    this.applySize(width, height, dpr);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.runId++;
    this.timeline.clear();
    if (this.rafId !== null) this.caf(this.rafId);
    this.rafId = null;
    this.detachDrag();
    this.canvas?.remove();
    this.canvas = null;
    this.ctx = null;
    this.world = null;
    this.glows.clear();
    this.sheetOn = false;
    this.host = null;
    this.statsCallback = null;
    this.particles = [];
    this.rings = [];
    this.pulses = [];
    this.trail = [];
    this.mounted = false;
  }

  // ---------------------------------------------------------------- state in

  setNetwork(state: NetworkVisualState): void {
    checkTopology(state.topology);
    if (
      state.edgeWeights.length !== edgeCount(state.topology) ||
      state.neuronLevels.length !== neuronCount(state.topology)
    ) {
      throw new RangeError("network state does not match its topology");
    }
    this.cancelRun();
    const same =
      state.topology.layers.length === this.topology.layers.length &&
      state.topology.layers.every((n, i) => n === this.topology.layers[i]);
    if (!same) this.buildNetwork(state.topology);
    this.resetTransient();
    let k = 0;
    for (const n of this.neurons) {
      n.level = clamp(state.neuronLevels[k] ?? 0);
      n.tint = state.neuronTint[k] ?? null;
      n.dead = false;
      n.act = 0;
      n.inputTier = null;
      n.lit = 0;
      k++;
    }
    for (const ref of state.deadToday) {
      const n = this.neuronAt(ref);
      if (n) n.dead = true;
    }
    const inputLayer = this.layers[0] ?? [];
    state.inputs.forEach((tier, i) => {
      const n = inputLayer[i];
      if (n && tier) {
        n.inputTier = tier;
        n.lit = 1;
      }
    });
    let e = 0;
    for (const edge of this.edges) {
      edge.w = clamp(state.edgeWeights[e] ?? 0);
      edge.tier = edge.b.tint;
      e++;
    }
  }

  setMascot(mascot: MascotVisual): void {
    if (
      !Number.isInteger(mascot.stage) ||
      mascot.stage < 0 ||
      mascot.stage > 4 ||
      !MOOD_LIST.includes(mascot.mood)
    ) {
      throw new RangeError(
        "mascot stage must be 0 to 4 and the mood a known one",
      );
    }
    const evolving = mascot.evolving === true && this.mascot.evolving !== true;
    const stageChanged = mascot.stage !== this.mascot.stage;
    if (mascot.mood !== this.mascot.mood) this.moodT = this.t;
    // A rise shows as a brief cyan flash over the cross-fade, as in the prototype. Never on the first call.
    if (this.mascotSet && mascot.stage > this.mascot.stage)
      this.flashT = this.t;
    this.mascotSet = true;
    this.mascot = { ...mascot };
    this.blend.set(
      mascot.stage,
      this.t,
      this.options.reducedMotion ? WORLD_FADE_REDUCED_MS : WORLD_FADE_MS,
    );
    if (stageChanged) this.mascotPopT = this.t;
    if (evolving) this.startEvolution();
  }

  setSpeed(multiplier: number): void {
    if (!Number.isFinite(multiplier) || multiplier <= 0) {
      throw new RangeError("speed must be a positive number");
    }
    this.speed = Math.min(MAX_SPEED, multiplier);
  }

  setQuality(quality: "high" | "low"): void {
    this.options = { ...this.options, quality };
    this.lowFx = quality === "low";
    if (this.lowFx) this.pulses = [];
  }

  onFrameStats(
    callback: (stats: { fps: number; frameMs: number }) => void,
  ): void {
    this.statsCallback = callback;
  }

  // ---------------------------------------------------------------- animation

  async playBatch(plan: BatchPlan, hooks?: BatchHooks): Promise<void> {
    if (!this.mounted) throw new Error("renderer is not mounted");
    const resolved = this.resolvePlan(plan);
    const run = this.beginRun();
    try {
      await this.runBatch(plan, resolved, hooks ?? {}, run);
    } catch (err) {
      if (err !== ABORT) throw err;
    } finally {
      if (run === this.runId) this.phase = "idle";
      this.signal.on = false;
    }
  }

  async playEpochEnd(summary: EpochSummary): Promise<void> {
    if (!this.mounted) throw new Error("renderer is not mounted");
    const run = this.beginRun();
    try {
      const grew = summary.stageAfter > summary.stageBefore;
      // A wave of light sweeps from the input layer to the mascot.
      for (let l = 1; l < this.layers.length; l++) {
        for (const e of this.edges) if (e.layer === l) e.flash = 1;
        for (const n of this.layers[l] ?? []) n.act = 1;
        await this.step(
          this.timeline.tween(1, 0, 260, ease, (v) => {
            for (const e of this.edges) if (e.layer === l) e.flash = v;
          }),
          run,
        );
      }
      this.mascotPopT = this.t;
      this.burst(
        this.mascotX,
        this.mascotY,
        TIER_STYLE.frontier.rgb,
        grew ? 36 : 16,
        2.2,
        0,
      );
      if (grew) this.startEvolution();
      await this.step(this.timeline.wait(grew ? 1400 : 500), run);
    } catch (err) {
      if (err !== ABORT) throw err;
    }
  }

  async snapshot(): Promise<Blob> {
    const canvas = this.canvas;
    if (!canvas || !this.ctx) throw new Error("renderer is not mounted");
    this.draw(this.t);
    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("could not export the picture"));
      }, "image/png");
    });
  }

  // ---------------------------------------------------------------- batch

  private resolvePlan(plan: BatchPlan): {
    edges: { edge: Edge; ref: EdgeRef }[];
    path: Neuron[];
    dead: Neuron | null;
    deltas: { edge: Edge; from: number; to: number }[];
  } {
    const edges: { edge: Edge; ref: EdgeRef }[] = [];
    for (const ref of plan.activeEdges) {
      const edge = this.edgeAt(ref);
      if (!edge)
        throw new RangeError(
          `plan edge ${ref.layer}:${ref.from}:${ref.to} is not in the network`,
        );
      edges.push({ edge, ref });
    }
    const path: Neuron[] = [];
    for (const ref of plan.path) {
      const n = this.neuronAt(ref);
      if (!n)
        throw new RangeError(
          `plan neuron ${ref.layer}:${ref.index} is not in the network`,
        );
      path.push(n);
    }
    let dead: Neuron | null = null;
    if (plan.deadNeuron) {
      dead = this.neuronAt(plan.deadNeuron) ?? null;
      if (!dead) throw new RangeError("plan dead neuron is not in the network");
    }
    const deltas: { edge: Edge; from: number; to: number }[] = [];
    for (const d of plan.weightDeltas) {
      const edge = this.edgeAt(d.edge);
      if (!edge)
        throw new RangeError("plan weight delta edge is not in the network");
      deltas.push({ edge, from: d.from, to: d.to });
    }
    return { edges, path, dead, deltas };
  }

  private async runBatch(
    plan: BatchPlan,
    r: ReturnType<CanvasRenderer["resolvePlan"]>,
    hooks: BatchHooks,
    run: number,
  ): Promise<void> {
    const style = TIER_STYLE[plan.tier];
    const fail = !plan.reachesOutput;
    this.strongHappy = style.weight >= 0.7;
    const input = this.layers[0]?.[plan.position - 1];
    this.resetTransient();

    // The answer enters at its input neuron.
    if (input) {
      input.inputTier = plan.tier;
      input.act = 1;
      await this.step(
        this.timeline.tween(
          input.lit,
          1,
          250,
          easeInOut,
          (v) => (input.lit = v),
        ),
        run,
      );
    }

    // Forward pass, step 1: the route lights up through the layers. No signal yet.
    this.phase = "route";
    const byLayer = new Map<number, Edge[]>();
    for (const { edge } of r.edges) {
      edge.p = 0;
      edge.bright = 1;
      edge.curTier = plan.tier;
      edge.curFail = fail;
      const list = byLayer.get(edge.layer) ?? [];
      list.push(edge);
      byLayer.set(edge.layer, list);
    }
    const layerOrder = [...byLayer.keys()].sort((a, b) => a - b);
    for (const l of layerOrder) {
      const list = byLayer.get(l) ?? [];
      await this.step(
        this.timeline.tween(0, 1, 340, ease, (v) => {
          for (const e of list) e.p = v;
        }),
        run,
      );
    }
    hooks.onRouteLaid?.();
    await this.step(this.timeline.wait(280), run);

    // Forward pass, step 2: only now does the signal travel.
    this.phase = "signal";
    const nodes = r.path;
    const sig = this.signal;
    sig.tier = plan.tier;
    sig.fail = fail;
    sig.nodes = nodes;
    sig.toMascot = !fail;
    sig.prog = 0;
    sig.lastNear = null;
    sig.on = nodes.length > 0;
    if (sig.on) {
      const end = fail ? nodes.length - 1 : nodes.length;
      const ms = (style.signalMs * Math.max(1, end)) / 2;
      await this.step(
        this.timeline.tween(
          0,
          Math.max(0, end),
          ms,
          fail ? linear : easeInOut,
          (v) => (sig.prog = v),
        ),
        run,
      );
    }
    sig.on = false;
    if (fail) {
      const dead = r.dead ?? nodes[nodes.length - 1] ?? null;
      if (dead) {
        dead.dead = true;
        this.burst(dead.sx, dead.sy, TIER_STYLE.hall.rgb, 34, 2.4, 0.08);
        this.ringAt(dead.sx, dead.sy, TIER_STYLE.hall.rgb, 46 * this.unit);
      }
      if (!this.options.reducedMotion) this.shakeUntil = this.t + 400;
    } else {
      const strong = TIER_STYLE[plan.tier].weight >= 0.7;
      this.burst(
        this.mascotX,
        this.mascotY,
        style.rgb,
        strong ? 28 : 14,
        strong ? 2.6 : 1.6,
        0,
      );
      this.mascotPopT = this.t;
      this.feedKey = plan.tier;
      this.feedT = this.t;
      if (strong)
        this.ringAt(this.mascotX, this.mascotY, style.rgb, 70 * this.unit);
    }
    hooks.onSignalArrived?.();
    await this.step(this.timeline.wait(fail ? 500 : 300), run);

    // Backward pass: weights change on screen, layer by layer from the output.
    this.phase = "backward";
    const deltaLayers = new Set<number>([
      ...byLayer.keys(),
      ...r.deltas.map((d) => d.edge.layer),
    ]);
    const backOrder = [...deltaLayers].sort((a, b) => b - a);
    for (const l of backOrder) {
      const active = byLayer.get(l) ?? [];
      const deltas = r.deltas.filter((d) => d.edge.layer === l);
      for (const e of active) {
        e.flash = 1;
        if (!fail) e.tier = plan.tier;
      }
      if (!fail) {
        const touched = new Set<Neuron>();
        for (const e of active) {
          touched.add(e.a);
          touched.add(e.b);
        }
        for (const n of touched) {
          n.act = 1;
          n.tint = plan.tier;
          n.level = Math.min(1, n.level + style.weight * 0.4);
        }
      }
      await this.step(
        this.timeline.tween(0, 1, 450, ease, (v) => {
          for (const d of deltas) d.edge.w = clamp(lerp(d.from, d.to, v));
          for (const e of active) e.flash = 1 - v;
        }),
        run,
      );
    }
    hooks.onBackwardDone?.();
    await this.step(
      this.timeline.tween(1, 0, 700, easeInOut, (v) => {
        for (const { edge } of r.edges) edge.bright = v;
      }),
      run,
    );
    for (const { edge } of r.edges) edge.p = 0;
  }

  private beginRun(): number {
    this.cancelRun();
    return this.runId;
  }

  /** Stop whatever is playing. The old promise resolves without calling its remaining hooks. */
  private cancelRun(): void {
    this.runId++;
    this.timeline.clear();
    this.phase = "idle";
    this.signal.on = false;
  }

  private async step(job: Promise<void>, run: number): Promise<void> {
    await job;
    if (run !== this.runId) throw ABORT;
  }

  private resetTransient(): void {
    for (const e of this.edges) {
      e.p = 0;
      e.bright = 0;
      e.flash = 0;
    }
    for (const n of this.neurons) n.act = 0;
    this.signal.on = false;
    this.trail = [];
  }

  private startEvolution(): void {
    this.evolveT = this.t;
    this.mascotPopT = this.t;
    this.feedKey = "frontier";
    this.feedT = this.t;
    if (this.options.reducedMotion) return;
    this.burst(this.mascotX, this.mascotY, TIER_STYLE.frontier.rgb, 40, 2.8, 0);
    this.ringAt(
      this.mascotX,
      this.mascotY,
      TIER_STYLE.emergent.rgb,
      90 * this.unit,
    );
  }

  // ---------------------------------------------------------------- model

  private buildNetwork(topology: NetworkTopology): void {
    const rnd = seeded(4242);
    this.topology = { layers: [...topology.layers] };
    this.layers = [];
    this.neurons = [];
    this.edges = [];
    this.layerOffset = [0];
    const count = topology.layers.length;
    topology.layers.forEach((size, layer) => {
      const row: Neuron[] = [];
      for (let index = 0; index < size; index++) {
        const ang = neuronAngle(layer, index, size);
        const radius = layerRadius(size);
        const n: Neuron = {
          layer,
          index,
          ang,
          u: layerU(count, layer),
          l1: Math.cos(ang) * radius,
          l2: Math.sin(ang) * radius,
          act: 0,
          level: 0,
          tint: null,
          dead: false,
          lit: 0,
          inputTier: null,
          phase: rnd() * 6.28,
          sx: 0,
          sy: 0,
          ss: 1,
        };
        row.push(n);
        this.neurons.push(n);
      }
      this.layers.push(row);
    });
    for (let layer = 1; layer < count; layer++) {
      this.layerOffset[layer] = this.edges.length;
      const from = this.layers[layer - 1] ?? [];
      const to = this.layers[layer] ?? [];
      for (const a of from) {
        for (const b of to) {
          this.edges.push({
            layer,
            from: a.index,
            to: b.index,
            a,
            b,
            w: 0.04 + rnd() * 0.06,
            p: 0,
            bright: 0,
            flash: 0,
            tier: null,
            curTier: "baseline",
            curFail: false,
          });
        }
      }
    }
  }

  private neuronAt(ref: NeuronRef): Neuron | undefined {
    return this.layers[ref.layer]?.[ref.index];
  }

  private edgeAt(ref: EdgeRef): Edge | undefined {
    const offset = this.layerOffset[ref.layer];
    const prev = this.topology.layers[ref.layer - 1];
    const size = this.topology.layers[ref.layer];
    if (offset === undefined || prev === undefined || size === undefined)
      return undefined;
    if (ref.from >= prev || ref.to >= size) return undefined;
    return this.edges[offset + ref.from * size + ref.to];
  }

  // ---------------------------------------------------------------- size and art

  private applySize(width: number, height: number, dpr: number): void {
    const canvas = this.canvas;
    if (!canvas) return;
    this.width = Math.max(160, width);
    this.height = Math.max(200, height);
    const cap = Math.min(
      MAX_DPR,
      Math.max(1, this.options.devicePixelRatioCap || MAX_DPR),
    );
    this.dpr = Math.min(Math.max(1, dpr || 1), cap);
    canvas.width = Math.round(this.width * this.dpr);
    canvas.height = Math.round(this.height * this.dpr);
    this.portrait = isPortrait(
      this.options.orientation,
      this.width,
      this.height,
    );
    this.insets = this.readInsets();
    this.refit();
  }

  /** The host's clear zones, from the optional CSS custom properties. Bad values count as zero. */
  private readInsets(): Insets {
    const host = this.host;
    if (!host) return { top: 0, bottom: 0 };
    const read = (name: string): number => {
      let raw = "";
      try {
        const view = host.ownerDocument?.defaultView;
        raw = view?.getComputedStyle?.(host)?.getPropertyValue(name) ?? "";
        if (!raw.trim()) raw = host.style?.getPropertyValue?.(name) ?? "";
      } catch {
        raw = "";
      }
      return parseInset(raw);
    };
    // The interface also publishes the visual viewport height. When a keyboard covers the bottom
    // of the host, the dock rides above it, so the clear zone grows by the covered height.
    const vh = read(VIEWPORT_H_VAR);
    const covered = vh > 0 && vh < this.height ? this.height - vh : 0;
    const own = clampInsets(
      read(INSET_TOP_VAR),
      read(INSET_BOTTOM_VAR),
      this.height - covered,
    );
    return { top: own.top, bottom: own.bottom + covered };
  }

  /** Sizes the picture to the free area between the insets. Runs on resize and when the insets move. */
  private refit(): void {
    const cell = mascotCellSize(this.width, this.height, this.insets);
    this.mascotCell = cell;
    this.view = computeFrame({
      width: this.width,
      height: this.height,
      insets: this.insets,
      portrait: this.portrait,
      mascotHalf: mascotHalfExtent(cell),
      nodeMargin: 12,
    });
    // Nodes, lines and glow grow with the picture, so a phone's tall screen is used.
    this.unit = clamp(this.view.across / 110, 1, 2);
  }

  private buildGlows(): void {
    const doc = this.host?.ownerDocument;
    if (!doc) return;
    const make = (rgb: string) => makeSprite(doc, rgb, 64, 0.35);
    for (const tier of TIER_IDS_LOCAL) {
      const c = make(TIER_STYLE[tier].rgb);
      if (c) this.glows.set(tier, c);
    }
    const n = make(NEUTRAL_RGB);
    if (n) this.glows.set("neutral", n);
    const m = makeSprite(doc, "61,255,122", 128, 0.12);
    if (m) this.glows.set("mascot", m);
  }

  // ---------------------------------------------------------------- frame loop

  private readonly frame = (time: number): void => {
    if (this.disposed) return;
    this.rafId = this.raf(this.frame);
    const raw = this.lastT ? time - this.lastT : 16;
    const dt = Math.max(0, Math.min(50, raw));
    this.lastT = time;
    this.t = time;
    this.reportStats(time);
    if (time - this.insetPollAt >= INSET_POLL_MS) {
      this.insetPollAt = time;
      this.pollInsets();
    }
    const scale =
      this.speed * (this.options.reducedMotion ? REDUCED_SPEEDUP : 1);
    this.timeline.update(dt * scale);
    this.updateView(time, dt);
    this.updateProjection();
    this.updateEffects(time, dt * scale);
    this.draw(time);
  };

  /** About once a second: frames per second and the mean frame time over that window. */
  private reportStats(time: number): void {
    if (this.statStart < 0) this.statStart = time;
    const span = time - this.statStart;
    if (span < 1000 || this.statFrames < 1) {
      this.statFrames++;
      return;
    }
    const cb = this.statsCallback;
    if (cb) {
      const frameMs = Math.max(0.1, span / this.statFrames);
      cb({ fps: 1000 / frameMs, frameMs });
    }
    this.statStart = time;
    this.statFrames = 1;
  }

  /** The host moves its panels (dock, keyboard) without calling resize, so look again now and then. */
  private pollInsets(): void {
    const next = this.readInsets();
    if (next.top === this.insets.top && next.bottom === this.insets.bottom)
      return;
    this.insets = next;
    this.refit();
  }

  /** Idle sway plus the finger turn. The turn eases back to rest after release. */
  private updateView(t: number, dt: number): void {
    if (!this.dragging) {
      const k = Math.exp(-dt / 900);
      this.dragYaw *= k;
      this.dragPitch *= k;
    }
    const reduced = this.options.reducedMotion;
    const sway = reduced ? 0 : 0.3 * Math.sin(t / 3500);
    const nod = reduced ? 0 : 0.1 * Math.sin(t / 5200);
    const v = limitView(sway + this.dragYaw, nod + this.dragPitch);
    this.yawNow = v.yaw;
    this.pitchNow = v.pitch;
  }

  // ---------------------------------------------------------------- finger drag

  private readonly onDown = (e: PointerEvent): void => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    this.dragging = true;
    this.dragId = e.pointerId;
    this.dragX = Number.isFinite(e.clientX) ? e.clientX : 0;
    this.dragY = Number.isFinite(e.clientY) ? e.clientY : 0;
    try {
      if (typeof this.canvas?.setPointerCapture === "function")
        this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone cannot be captured. The drag still works without it.
    }
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (!this.dragging || e.pointerId !== this.dragId) return;
    const dx = e.clientX - this.dragX;
    const dy = e.clientY - this.dragY;
    // A broken pointer report must not poison the view with NaN.
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.dragX = e.clientX;
    this.dragY = e.clientY;
    const v = limitView(
      this.dragYaw + dx * DRAG_YAW_PER_PX,
      this.dragPitch - dy * DRAG_PITCH_PER_PX,
    );
    this.dragYaw = v.yaw;
    this.dragPitch = v.pitch;
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.dragId) return;
    this.dragging = false;
    this.dragId = null;
  };

  private attachDrag(canvas: HTMLCanvasElement): void {
    if (typeof canvas.addEventListener !== "function") return;
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointercancel", this.onUp);
    this.listening = true;
  }

  private detachDrag(): void {
    const canvas = this.canvas;
    if (canvas && this.listening) {
      canvas.removeEventListener("pointerdown", this.onDown);
      canvas.removeEventListener("pointermove", this.onMove);
      canvas.removeEventListener("pointerup", this.onUp);
      canvas.removeEventListener("pointercancel", this.onUp);
    }
    this.listening = false;
    this.dragging = false;
    this.dragId = null;
    this.dragYaw = 0;
    this.dragPitch = 0;
  }

  private updateProjection(): void {
    const yaw = this.yawNow;
    const pitch = this.pitchNow;
    const f = this.view;
    for (const n of this.neurons) {
      const p = project(worldPos(n.u, n.l1, n.l2, f), f, yaw, pitch);
      n.sx = p.x;
      n.sy = p.y;
      n.ss = p.s;
    }
    const m = project(
      worldPos(mascotU(this.topology.layers.length), 0, 0, f),
      f,
      yaw,
      pitch,
    );
    this.mascotX = m.x;
    this.mascotY = m.y;
    this.mascotScale = m.s;
  }

  private mascotScale = 1;

  private updateEffects(t: number, dt: number): void {
    for (const n of this.neurons) {
      if (n.act > 0) n.act = Math.max(0, n.act - dt / 900);
    }
    const sig = this.signal;
    if (sig.on && sig.nodes.length > 0) {
      const pts: [number, number][] = sig.nodes.map((n) => [n.sx, n.sy]);
      if (sig.toMascot) pts.push([this.mascotX, this.mascotY]);
      if (pts.length >= 2) {
        const s = Math.max(0, Math.min(Math.floor(sig.prog), pts.length - 2));
        const f = clamp(sig.prog - s);
        const a = pts[s];
        const b = pts[s + 1];
        if (a && b) {
          sig.x = lerp(a[0], b[0], f);
          sig.y = lerp(a[1], b[1], f);
        }
      } else if (pts[0]) {
        sig.x = pts[0][0];
        sig.y = pts[0][1];
      }
      if (!this.options.reducedMotion) {
        this.trail.push({
          x: sig.x,
          y: sig.y,
          t,
          rgb: sig.fail ? TIER_STYLE.hall.rgb : TIER_STYLE[sig.tier].rgb,
        });
      }
      const near = sig.nodes[Math.round(sig.prog)];
      if (
        near &&
        sig.lastNear !== near &&
        Math.abs(sig.prog - Math.round(sig.prog)) < 0.18
      ) {
        sig.lastNear = near;
        near.act = 1;
      }
    }
    this.trail = this.trail.filter((q) => t - q.t < 420);
    for (const p of this.particles) {
      p.x += (p.vx * dt) / 16;
      p.y += (p.vy * dt) / 16;
      p.vy += (p.g * dt) / 16;
      p.life -= dt / 800;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    this.rings = this.rings.filter((r) => t - r.t0 < 800);
    const maxPulses = this.lowFx ? 0 : this.options.reducedMotion ? 0 : 36;
    if (this.pulses.length < maxPulses && this.edges.length > 0) {
      for (let i = 0; i < 3; i++) {
        const e = this.edges[Math.floor(this.rnd() * this.edges.length)];
        if (e && this.rnd() < ((0.08 + e.w * 1.4) * dt) / 90) {
          this.pulses.push({
            edge: e,
            tier: e.tier ?? "baseline",
            t0: t,
            dur: 700 + this.rnd() * 500,
          });
        }
      }
    }
    this.pulses = this.pulses.filter((q) => t - q.t0 < q.dur);
  }

  private burst(
    x: number,
    y: number,
    rgb: string,
    n: number,
    speed: number,
    gravity: number,
  ): void {
    if (this.options.reducedMotion) return;
    const count = this.lowFx ? Math.ceil(n / 2) : n;
    for (let k = 0; k < count; k++) {
      const a = this.rnd() * TAU;
      const sp = speed * (0.4 + this.rnd() * 0.8);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        g: gravity,
        life: 1,
        rgb,
        size: (2 + this.rnd() * 3) * this.unit,
      });
    }
  }

  private ringAt(x: number, y: number, rgb: string, max: number): void {
    if (this.options.reducedMotion) return;
    this.rings.push({ x, y, t0: this.t, rgb, max });
  }

  // ---------------------------------------------------------------- drawing

  private glow(
    key: string,
    x: number,
    y: number,
    size: number,
    alpha: number,
  ): void {
    const ctx = this.ctx;
    const img = this.glows.get(key);
    if (this.lowFx || !ctx || !img) return;
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, x - size, y - size, size * 2, size * 2);
    ctx.globalAlpha = 1;
  }

  private core(
    tier: TierId,
    x: number,
    y: number,
    r: number,
    alpha: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const rgb = TIER_STYLE[tier].rgb;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = `rgb(${rgb})`;
    ctx.strokeStyle = `rgb(${rgb})`;
    if (tier === "hall") {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - r, y - r);
      ctx.lineTo(x + r, y + r);
      ctx.moveTo(x + r, y - r);
      ctx.lineTo(x - r, y + r);
      ctx.stroke();
    } else if (tier === "slop") {
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    } else if (tier === "baseline") {
      ctx.lineWidth = Math.max(1.5, r * 0.4);
      ctx.strokeRect(x - r + 1, y - r + 1, r * 2 - 2, r * 2 - 2);
    } else if (tier === "fine") {
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
      ctx.fillStyle = "#05080a";
      ctx.fillRect(x - r, y - r * 0.45, r * 2, Math.max(1, r * 0.25));
      ctx.fillRect(x - r, y + r * 0.2, r * 2, Math.max(1, r * 0.25));
    } else if (tier === "emergent") {
      const d = r * 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y - d);
      ctx.lineTo(x + d, y);
      ctx.lineTo(x, y + d);
      ctx.lineTo(x - d, y);
      ctx.closePath();
      ctx.fill();
    } else {
      const a = r * 0.7;
      ctx.fillRect(x - a / 2, y - r * 1.2, a, r * 2.4);
      ctx.fillRect(x - r * 1.2, y - a / 2, r * 2.4, a);
      ctx.fillStyle = "#fff";
      ctx.fillRect(x - a / 2, y - a / 2, a, a);
    }
    ctx.globalAlpha = 1;
  }

  private layerReveal(layer: number): number {
    return clamp(this.bootProgress * 5 - layer);
  }

  private draw(t: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { width: W, height: H, unit: U } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const stage = this.blend.value(t);
    const wp = worldParams(stage, this.lowFx);
    this.world?.draw(
      ctx,
      W,
      H,
      this.options.reducedMotion ? 0 : t,
      this.yawNow * 0.5,
      this.pitchNow * 0.5,
      wp,
      U,
    );
    ctx.save();
    if (!this.options.reducedMotion && t < this.shakeUntil) {
      const sa = (4 * (this.shakeUntil - t)) / 400;
      ctx.translate((this.rnd() - 0.5) * 2 * sa, (this.rnd() - 0.5) * 2 * sa);
    }
    ctx.globalCompositeOperation = "lighter";
    // Weights: every connection, brighter and thicker as it learns.
    for (const e of this.edges) {
      const rv = Math.min(
        this.layerReveal(e.layer - 1),
        this.layerReveal(e.layer),
      );
      if (rv <= 0) continue;
      const s = (e.a.ss + e.b.ss) / 2;
      const rgb = e.tier ? TIER_STYLE[e.tier].rgb : NEUTRAL_RGB;
      // Calm at rest: learned connections read, idle ones almost vanish (D-038, D-039).
      ctx.strokeStyle = `rgba(${rgb},${(0.03 + 0.5 * e.w) * rv})`;
      ctx.lineWidth = Math.min(9, (0.7 + 2.6 * e.w) * U * s);
      ctx.beginPath();
      ctx.moveTo(e.a.sx, e.a.sy);
      ctx.lineTo(e.b.sx, e.b.sy);
      ctx.stroke();
      if (e.p > 0 && e.bright > 0) {
        const cur = TIER_STYLE[e.curFail ? "hall" : e.curTier];
        // From the prototype's v7-brightness fix (D-039): wide, heavy routes overlap a lot, so the
        // strongest tier is dimmed to keep its colour, and a soft halo carries the glow.
        const heavy = e.curFail ? 0.3 : Math.max(0.3, cur.weight);
        const rb = (0.86 + 0.03 * stage) * (0.92 - 0.32 * heavy);
        const lw = Math.min(12, (1.6 + 2.6 * heavy) * U * s);
        if (!e.curFail && !this.lowFx) {
          ctx.strokeStyle = `rgba(${cur.rgb},${0.08 * rb * e.bright})`;
          ctx.lineWidth = Math.min(30, lw * 2.6);
          ctx.beginPath();
          ctx.moveTo(e.a.sx, e.a.sy);
          ctx.lineTo(
            e.a.sx + (e.b.sx - e.a.sx) * e.p,
            e.a.sy + (e.b.sy - e.a.sy) * e.p,
          );
          ctx.stroke();
        }
        ctx.strokeStyle = `rgba(${cur.rgb},${(e.curFail ? 0.95 : 0.82 * rb) * e.bright})`;
        ctx.lineWidth = lw;
        if (e.curFail) ctx.setLineDash([5 * U, 5 * U]);
        const px = e.a.sx + (e.b.sx - e.a.sx) * e.p;
        const py = e.a.sy + (e.b.sy - e.a.sy) * e.p;
        ctx.beginPath();
        ctx.moveTo(e.a.sx, e.a.sy);
        ctx.lineTo(px, py);
        ctx.stroke();
        ctx.setLineDash([]);
        if (e.p < 1)
          this.glow(e.curFail ? "hall" : e.curTier, px, py, 9 * U * s, 0.9);
      }
      if (e.flash > 0) {
        ctx.strokeStyle = `rgba(255,255,255,${0.9 * e.flash})`;
        ctx.lineWidth = (1.2 + 3 * e.flash) * U * s;
        ctx.beginPath();
        ctx.moveTo(e.a.sx, e.a.sy);
        ctx.lineTo(e.b.sx, e.b.sy);
        ctx.stroke();
      }
    }
    if (!this.lowFx) {
      for (const n of this.neurons) {
        const rv = this.layerReveal(n.layer);
        if (rv <= 0) continue;
        const pul = 0.75 + 0.25 * Math.sin(t / 500 + n.phase);
        const lvl = Math.max(n.act, n.level * 0.85);
        const r = (n.layer === 0 ? 6 : 4.2) * U * n.ss * (1 + 0.6 * n.act);
        const gs = r * (2.6 + 3.4 * lvl);
        const key = n.tint ?? "neutral";
        const img = this.glows.get(key);
        if (!img) continue;
        ctx.globalAlpha =
          rv * clamp(0.16 + 0.75 * lvl * pul + 0.15 * (1 - lvl) * pul);
        ctx.drawImage(img, n.sx - gs, n.sy - gs, gs * 2, gs * 2);
      }
      ctx.globalAlpha = 1;
    }
    for (const q of this.pulses) {
      const p = clamp((t - q.t0) / q.dur);
      this.glow(
        q.tier,
        lerp(q.edge.a.sx, q.edge.b.sx, p),
        lerp(q.edge.a.sy, q.edge.b.sy, p),
        7 * U * q.edge.a.ss,
        Math.sin(p * Math.PI) * 0.75,
      );
    }
    for (const q of this.trail) {
      const age = (t - q.t) / 420;
      if (age >= 1) continue;
      const sz = 5 * U * (1 - age * 0.6);
      ctx.fillStyle = `rgba(${q.rgb},${0.7 * (1 - age)})`;
      ctx.fillRect(q.x - sz / 2, q.y - sz / 2, sz, sz);
    }
    const sig = this.signal;
    if (sig.on) {
      this.glow(sig.fail ? "hall" : sig.tier, sig.x, sig.y, 22 * U, 1);
      ctx.fillStyle = "#fff";
      const ps = 7 * U;
      ctx.fillRect(sig.x - ps / 2, sig.y - ps / 2, ps, ps);
    }
    for (const p of this.particles) {
      ctx.fillStyle = `rgba(${p.rgb},${clamp(p.life)})`;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    for (const r of this.rings) {
      const k = (t - r.t0) / 800;
      if (k < 0 || k > 1) continue;
      ctx.strokeStyle = `rgba(${r.rgb},${(1 - k) * 0.8})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.max * ease(k), 0, TAU);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
    for (const n of this.neurons) {
      const rv = this.layerReveal(n.layer);
      if (rv <= 0) continue;
      const lvl = Math.max(n.act, n.level);
      const r = (n.layer === 0 ? 6 : 3.6) * U * n.ss * (1 + 0.5 * n.act);
      if (n.layer === 0 && n.inputTier && n.lit > 0) {
        this.core(
          n.inputTier,
          n.sx,
          n.sy,
          r * 1.25,
          n.lit * rv * (n.dead ? 0.7 : 1),
        );
      } else if (n.dead) {
        this.core(
          "hall",
          n.sx,
          n.sy,
          r * 1.3,
          rv * (this.rnd() < 0.2 ? 0.3 : 0.9),
        );
      } else {
        const rgb = n.tint ? TIER_STYLE[n.tint].rgb : NEUTRAL_RGB;
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, r, 0, TAU);
        ctx.fillStyle = `rgba(${rgb},${rv * (0.35 + 0.65 * lvl)})`;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(216,255,230,${rv * (0.25 + 0.4 * lvl)})`;
        ctx.stroke();
      }
    }
    this.drawMascot(t, wp.mascotScale);
    ctx.restore();
    const fk = (t - this.flashT) / 700;
    if (fk >= 0 && fk < 1 && !this.options.reducedMotion) {
      ctx.fillStyle = `rgba(77,226,255,${0.16 * (1 - fk)})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (this.sheetOn) this.drawSheet(t);
  }

  /** How the mascot looks right now: blink, sparkle and whether a rare answer put it in a strong mood. */
  private lookFor(
    blinker: Blinker,
    t: number,
    mood: MascotMood,
  ): { blink: Blink; strong: boolean; twinkle: number } {
    const reduced = this.options.reducedMotion;
    return {
      blink: blinker.look(t, mood, reduced),
      strong: this.strongHappy,
      twinkle: twinkle(t, reduced),
    };
  }

  /** Draws the mascot on whole pixels. Tilts and squashes pivot on its base, so it stays planted. */
  private paintMascot(
    x: number,
    y: number,
    cell: number,
    stage: MascotVisual["stage"],
    mood: MascotMood,
    pose: Pose,
    look: { blink: Blink; strong: boolean; twinkle: number },
    alpha: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const x0 = -4.5 * cell;
    const y0 = -8 * cell;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(
      Math.round(x + pose.ox * cell),
      Math.round(y + (pose.oy + 3.5) * cell),
    );
    if (pose.rot) ctx.rotate(pose.rot);
    if (pose.sx !== 1 || pose.sy !== 1) ctx.scale(pose.sx, pose.sy);
    for (const c of mascotCells(stage, mood, look)) {
      const l = Math.round(x0 + c.x * cell);
      const tp = Math.round(y0 + c.y * cell);
      const r = Math.round(x0 + (c.x + c.w) * cell);
      const b = Math.round(y0 + (c.y + c.h) * cell);
      ctx.fillStyle = c.fill;
      ctx.fillRect(l, tp, Math.max(1, r - l), Math.max(1, b - tp));
    }
    ctx.restore();
  }

  private drawMascot(t: number, stageScale: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { stage, mood } = this.mascot;
    const reduced = this.options.reducedMotion;
    const cell = this.mascotCell * this.mascotScale * stageScale;
    if (!this.lowFx) {
      const feed = clamp(1 - (t - this.feedT) / 900);
      const lvl = mood === "sad" ? 0.12 : stage >= 3 ? 0.32 : 0.2;
      const img =
        this.glows.get(feed > 0 ? this.feedKey : "mascot") ??
        this.glows.get("mascot");
      if (img) {
        const r = cell * 9;
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = clamp(lvl + 0.8 * feed);
        ctx.drawImage(img, this.mascotX - r, this.mascotY - r, r * 2, r * 2);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      }
    }
    const pose = mascotPose({
      mood,
      t,
      moodT: this.moodT,
      popT: this.mascotPopT,
      reducedMotion: reduced,
    });
    // The evolution hop swells the whole mascot for a moment.
    const ek = (t - this.evolveT) / 1500;
    if (ek >= 0 && ek < 1 && !reduced) {
      const swell = 1 + 0.25 * Math.sin(ek * Math.PI * 3) * (1 - ek);
      pose.sx *= swell;
      pose.sy *= swell;
    }
    this.paintMascot(
      this.mascotX,
      this.mascotY,
      cell,
      stage,
      mood,
      pose,
      this.lookFor(this.blinker, t, mood),
      1,
    );
    if (mood === "sleep" && stage > 0) {
      const bob = reduced ? 0 : Math.sin(t / 700) * cell * 0.3;
      ctx.fillStyle = "rgba(157,184,166,.7)";
      ctx.font = `${Math.round(cell * 2)}px ui-monospace,Menlo,monospace`;
      ctx.textAlign = "center";
      ctx.fillText(
        "z",
        this.mascotX + 4.5 * cell,
        this.mascotY - 4.2 * cell + bob,
      );
    }
  }

  /** Dev sheet: all ten expressions in a grid, each animating on its own. */
  private drawSheet(t: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { width: W, height: H } = this;
    const area = {
      y0: this.insets.top,
      h: Math.max(120, H - this.insets.top - this.insets.bottom),
    };
    const cols = W < 520 ? 2 : 5;
    const rows = Math.ceil(MOOD_LIST.length / cols);
    const cw = W / cols;
    const ch = area.h / rows;
    const cell = Math.max(2, Math.min(cw / 11, ch / 13));
    ctx.fillStyle = "rgba(2,7,10,.88)";
    ctx.fillRect(0, area.y0, W, area.h);
    ctx.textAlign = "center";
    ctx.font = `${Math.max(10, Math.round(cell * 1.6))}px ui-monospace,Menlo,monospace`;
    this.sheetDrawn = [];
    MOOD_LIST.forEach((mood, i) => {
      const x = (i % cols) * cw + cw / 2;
      const y = area.y0 + Math.floor(i / cols) * ch + ch * 0.46;
      const blinker = this.sheetBlinkers[i] ?? this.blinker;
      const pose = mascotPose({
        mood,
        t,
        moodT: this.sheetT0,
        popT: -9999,
        reducedMotion: this.options.reducedMotion,
      });
      this.paintMascot(
        x,
        y,
        cell,
        this.mascot.stage,
        mood,
        pose,
        { ...this.lookFor(blinker, t, mood), strong: i % 2 === 0 },
        1,
      );
      ctx.fillStyle = "#9db8a6";
      ctx.fillText(mood, x, y + cell * 5.4);
      this.sheetDrawn.push(mood);
    });
  }
}

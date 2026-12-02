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
  buildRoute,
  type ChaseRoute,
  type MutableVec3,
  type Vec3,
} from "./chase";
import {
  checkTopology,
  clampInsets,
  computeFrame,
  easeInsets,
  edgeCount,
  type Frame,
  type FreeArea,
  freeArea,
  IDLE_PITCH,
  IDLE_YAW,
  INSET_EASE_MS,
  type Insets,
  isPortrait,
  layerRadius,
  layerU,
  limitView,
  MASCOT_GAP_U,
  mascotBoost,
  mascotCellCap,
  mascotCellSize,
  mascotHalfExtent,
  mascotRestExtent,
  mascotU,
  neuronAngle,
  neuronCount,
  nodeRadius,
  parseInset,
  project,
  worldPos,
} from "./layout";
import {
  type Blink,
  Blinker,
  drawStage,
  mascotCells,
  mascotDrawCells,
  mascotPose,
  type Pose,
  STAGE_NAMES,
  TRAVELLER_SPAN,
} from "./mascot";
import { seeded } from "./rng";
import {
  NEUTRAL_RGB,
  SHINE,
  SHINE_CAPS,
  TIER_IDS_LOCAL,
  TIER_STYLE,
  V7_LOOK,
} from "./tiers";
import { clamp, ease, easeInOut, lerp, linear, Timeline } from "./timeline";
import {
  flickAt,
  makeTracePath,
  TRACE_CALM_SEG_MS,
  TRACE_DONE_FADE_MS,
  TRACE_EDGE_FLASH,
  TRACE_EDGE_P,
  TRACE_EDGE_W,
  TRACE_END_FLASH,
  TRACE_END_FLASH_MS,
  TRACE_FIZZLE_AT,
  TRACE_FIZZLE_FADE_MS,
  TRACE_FLICKER,
  TRACE_FLICKER_SEED,
  TRACE_FX,
  TRACE_START_FRACTION,
  TRACE_TAIL,
  TRACE_TAIL_STEP,
  type TracePoint,
  tracePan,
  tracePos,
} from "./trace";
import type { ArrivalMood, ChaseArrival } from "./tunnel";
import {
  createTunnel,
  routePosition,
  routeSpeed,
  type Tunnel,
  type TunnelCanvas,
  type TunnelOptions,
  type TunnelState,
} from "./tunnel";
import { easeSine } from "./tunnel/easing";
import {
  arrivalMood,
  type CameraMode,
  CHASE_FX,
  lookFor,
  TIER_FX,
} from "./tunnel-look";
import { makeSprite, StageBlend, WorldArt, worldParams } from "./world";

export interface CanvasRendererDeps {
  raf?: (callback: (time: number) => void) => number;
  caf?: (id: number) => void;
  /** The fly-through camera. Follow the signal (chase) is the default; First person is the warp. */
  camera?: CameraMode;
  /** Dev only: expose the tunnel frame-time percentiles through `getTunnelDebug`. */
  debug?: boolean;
  /** Test seam: builds the tunnel. Defaults to the real one. */
  createTunnel?: (canvas: TunnelCanvas, options: TunnelOptions) => Tunnel;
}

export type { CameraMode } from "./tunnel-look";

export type BatchPhase =
  | "idle"
  | "enter"
  | "route"
  | "signal"
  | "pullout"
  | "backward";

/** Fixed step times at speed 1, in ms. */
// Timings follow the v8 prototype (promptStep, revealConnection) where it sets them.
const ENTER_MS = 450; // the tunnel brightens from black
const ENTER_HOLD_MS = 380;
const ROUTE_HOLD_MS = 260;
const ARRIVE_FLARE_MS = 320;
const ARRIVE_HOLD_MS = 900;
const ARRIVE_HOLD_FAIL_MS = 1000;
const PULL_MS = 2100;
const PULL_REDUCED_MS = 1500;
/**
 * The pull's hand-over (P1-103, option 2 of D-088): the tunnel canvas holds full opacity
 * while the camera blend is in the first two thirds of its run — above 1/3 — and then fades
 * in step with the blend, reaching 0 exactly as the camera arrives at the rest framing.
 */
const PULL_HANDOVER = 3;
const BACK_SETTLE_MS = 450;
const SETTLE_MS = 500;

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
  // The connect-back draws the route backwards (mascot to input), so p grows from b to a.
  rev: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  life: number;
  /** Milliseconds the particle lives; life runs 1 to 0 over it. */
  lifeMs: number;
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

/** One batch's Follow the signal flight (D-068): the route, where the head is, what is lit. */
interface ChaseBatch {
  route: ChaseRoute;
  /** Distance travelled along the route, in world units. */
  s: number;
  sStart: number;
  sEnd: number;
  /** How far the route is lit: the build front, in world units. */
  built: number;
  headOn: boolean;
  /** Speed as a fraction of cruise, 0 to 1. */
  vNorm: number;
  fail: boolean;
  /**
   * The arrival kick (D-086 step 2): set in the arrival block at t = 0, cleared at the
   * pull-out. The chase painter starts the arrival effects once per id.
   */
  arrive?: ChaseArrival;
  /**
   * The pull-out blend (P1-103): 1 on the arrival pose, 0 on the pull-back's rest framing.
   * The pull tween runs it down; the chase painter blends its camera along it.
   */
  blend: number;
}

/**
 * The connect-back pulse (D-086 step 3): one eased run along the reversed path, from the
 * mascot (a success) or the dead neuron (a dead end) back to the input. The nodes hold the
 * renderer's own neurons, so the path follows the picture as it sways; null is the mascot
 * point, which has no neuron of its own.
 */
interface TraceState {
  nodes: (Neuron | null)[];
  tier: TierId;
  fail: boolean;
  /** Position along the path, in segment units, eased. */
  t: number;
  alpha: number;
  /** Next node index to announce. */
  next: number;
  fizzled: boolean;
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
const INSET_POLL_MS = 100;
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
  private readonly makeTunnel: NonNullable<CanvasRendererDeps["createTunnel"]>;
  private camera: CameraMode;
  private readonly debugOn: boolean;

  // The tunnel lives on its own canvas above the overview. It shows only during a batch.
  private tunnel: Tunnel | null = null;
  private tunnelCanvas: HTMLCanvasElement | null = null;
  private tunnelShown = false;
  private tunnelOpacity = 0;
  private tunnelClock = 0;
  private tunnelWasShown = false;
  private readonly tunnelState: TunnelState = {
    progress: 0,
    litDepth: 0,
    deadEnd: false,
    layers: 5,
  };
  private busy = false;
  // The mascot's reaction to a scored answer. It never changes the held MascotVisual and ends on the next setMascot.
  private reaction: MascotMood | null = null;
  /**
   * The player's own answer text for the batch's tag plate (D-089 item 3), set by the game
   * layer through setBatchTag. It rides until replaced, so a replay of the same batch shows
   * the same tag; a batch whose caller set no text draws none.
   */
  private batchTag: string | null = null;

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
    stretch: 1,
  };
  /** What the host asks for. The picture follows it with an ease (`fitInsets`). */
  private insets: Insets = { top: 0, bottom: 0 };
  private fitInsets: Insets = { top: 0, bottom: 0 };
  private insetAnim: { from: Insets; t0: number } | null = null;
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
  private sheetPage = 0;
  private sheetStages: number[] = [];
  private downX = 0;
  private downY = 0;
  private sheetT0 = 0;
  private sheetDrawn: MascotMood[] = [];
  private readonly sheetBlinkers = MOOD_LIST.map((_, i) => new Blinker(30 + i));

  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private pulses: Pulse[] = [];
  private trail: TrailDot[] = [];
  /** The connect-back pulse of the batch that is playing, null when none runs. */
  private trace: TraceState | null = null;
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
  /** The Follow the signal flight for the batch that is playing, null in First person. */
  private chase: ChaseBatch | null = null;
  /** Rises once per arrival, so the chase painter starts each arrival exactly once. */
  private arrivalSeq = 0;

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
    this.makeTunnel = deps.createTunnel ?? createTunnel;
    // Follow the signal is the default fly-through (D-068); First person stays one option away.
    this.camera = deps.camera === "first-person" ? "first-person" : "chase";
    this.debugOn = deps.debug === true;
    this.buildNetwork(this.topology);
  }

  /** Switch the camera for the next batch. Not part of SceneRenderer. */
  setCamera(camera: CameraMode): void {
    if (camera !== "first-person" && camera !== "chase") {
      throw new RangeError('camera must be "first-person" or "chase"');
    }
    this.camera = camera;
  }

  /**
   * The player's own answer text for the tunnel's tag plate (D-089 item 3). Not part of
   * SceneRenderer: like setCamera, it is a knob on the concrete renderer. The game layer
   * calls it with the text it already holds on the device before each playBatch (replays
   * included); null clears it. Nothing new flows in: the painter only draws what it is
   * given, and no accepted answer is involved.
   */
  setBatchTag(text: string | null): void {
    this.batchTag =
      typeof text === "string" && text.trim() ? text.trim() : null;
  }

  /** Dev only: the tunnel frame-time percentiles, when `debug` was set. */
  getTunnelDebug(): ReturnType<NonNullable<Tunnel["debug"]>> | undefined {
    return this.tunnel?.debug?.();
  }

  /** Test aid: what the tunnel is showing. */
  getTunnelInfo(): {
    shown: boolean;
    opacity: number;
    kind: Tunnel["kind"] | null;
    camera: CameraMode;
  } {
    return {
      shown: this.tunnelShown,
      opacity: this.tunnelOpacity,
      kind: this.tunnel?.kind ?? null,
      camera: this.camera,
    };
  }

  /** Test aid: what is drawn on a neuron. */
  getNeuron(ref: NeuronRef):
    | {
        level: number;
        tint: TierId | null;
        dead: boolean;
        act: number;
        lit: number;
        inputTier: TierId | null;
      }
    | undefined {
    const n = this.neuronAt(ref);
    return n
      ? {
          level: n.level,
          tint: n.tint,
          dead: n.dead,
          act: n.act,
          lit: n.lit,
          inputTier: n.inputTier,
        }
      : undefined;
  }

  /** Test aid: the tint an edge is drawn with. */
  getEdgeTier(ref: EdgeRef): TierId | null | undefined {
    return this.edgeAt(ref)?.tier;
  }

  /** Test aid: how many particles and rings are alive. */
  getEffectCounts(): { particles: number; rings: number } {
    return { particles: this.particles.length, rings: this.rings.length };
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
    fitInsets: Insets;
    frame: Frame;
    unit: number;
  } {
    return {
      portrait: this.portrait,
      dpr: this.dpr,
      width: this.width,
      height: this.height,
      insets: { ...this.insets },
      fitInsets: { ...this.fitInsets },
      frame: { ...this.view },
      unit: this.unit,
    };
  }

  /** Test aid: where a neuron is drawn at rest (no sway, no drag). */
  getNeuronAt(ref: NeuronRef): { x: number; y: number; r: number } | undefined {
    const n = this.neuronAt(ref);
    if (!n) return undefined;
    const p = project(worldPos(n.u, n.l1, n.l2, this.view), this.view, 0, 0);
    return { x: p.x, y: p.y, r: nodeRadius(n.layer, this.unit, p.s) };
  }

  /** Test aid: where the mascot is drawn at rest. */
  getMascotAt(): { x: number; y: number; cell: number; drawn: number } {
    const p = project(
      worldPos(mascotU(this.topology.layers.length), 0, 0, this.view),
      this.view,
      0,
      0,
    );
    // `cell` is the base size; `drawn` is what the overview paints at rest, boost and stage included.
    const drawn =
      this.mascotCell *
      p.s *
      worldParams(this.mascot.stage, this.lowFx).mascotScale *
      mascotBoost(this.portrait);
    return { x: p.x, y: p.y, cell: this.mascotCell, drawn };
  }

  /**
   * Dev aid (P1-56): the layout numbers the geometry checks use, at rest. The free area between the
   * insets, the bounding box of every neuron and the mascot, the smallest node radius on screen and
   * the mascot's spot. `window.__hebbelPlay` exposes it in the dev build for Playwright.
   */
  getGeometry(): {
    width: number;
    height: number;
    insets: Insets;
    free: FreeArea;
    box: FreeArea;
    minNodeRadius: number;
    mascot: { x: number; y: number; cell: number };
    stretch: number;
  } {
    const free = freeArea({
      width: this.width,
      height: this.height,
      insets: this.insets,
      portrait: this.portrait,
      mascotHalf: 0,
      nodeMargin: 0,
    });
    const box = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
    let minNodeRadius = Number.POSITIVE_INFINITY;
    for (const n of this.neurons) {
      const p = project(worldPos(n.u, n.l1, n.l2, this.view), this.view, 0, 0);
      const r = nodeRadius(n.layer, this.unit, p.s);
      box.x0 = Math.min(box.x0, p.x - r);
      box.x1 = Math.max(box.x1, p.x + r);
      box.y0 = Math.min(box.y0, p.y - r);
      box.y1 = Math.max(box.y1, p.y + r);
      minNodeRadius = Math.min(minNodeRadius, r);
    }
    const m = this.getMascotAt();
    const half = 4.5 * m.drawn;
    box.x0 = Math.min(box.x0, m.x - half);
    box.x1 = Math.max(box.x1, m.x + half);
    box.y0 = Math.min(box.y0, m.y - half);
    box.y1 = Math.max(box.y1, m.y + half);
    return {
      width: this.width,
      height: this.height,
      insets: { ...this.insets },
      free,
      box,
      minNodeRadius: Number.isFinite(minNodeRadius) ? minNodeRadius : 0,
      mascot: { x: m.x, y: m.y, cell: m.cell },
      stretch: this.view.stretch,
    };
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

  /** Test aid: the stage of each face drawn by the last frame of the dev sheet, in the same order. */
  getSheetStages(): readonly number[] {
    return this.sheetStages;
  }

  /** Dev only: the stage the phone-sized sheet shows. A tap on the sheet turns the page too. */
  devSheetPage(page: number): void {
    if (Number.isInteger(page)) this.sheetPage = ((page % 5) + 5) % 5;
  }

  /**
   * Dev only: lays every expression out on one sheet over the scene, each with its own animation,
   * at the current mascot stage. For reviewing faces; the game never calls it.
   */
  devShowExpressions(on = true): void {
    this.sheetOn = on;
    this.sheetT0 = this.t;
    this.sheetPage = 0;
    if (!on) {
      this.sheetDrawn = [];
      this.sheetStages = [];
    }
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
    this.mountTunnel(host, doc);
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

  /**
   * The tunnel gets its own canvas and its own context request (WebGL first, 2D as the fallback).
   * It sits above the overview, hidden, and the module sets only the backing size, so CSS sizes it.
   */
  private mountTunnel(host: HTMLElement, doc: Document): void {
    try {
      const tc = doc.createElement("canvas");
      tc.style.cssText =
        "position:absolute;inset:0;width:100%;height:100%;display:none;opacity:0;pointer-events:none";
      host.appendChild(tc);
      this.tunnelCanvas = tc;
      this.tunnel = this.makeTunnel(tc as unknown as TunnelCanvas, {
        quality: this.lowFx ? "low" : "normal",
        reducedMotion: this.options.reducedMotion,
        now: () => this.tunnelClock,
        debug: this.debugOn,
      });
    } catch {
      // No tunnel: the batch still plays its steps and hooks, with the overview as the only picture.
      this.tunnel = null;
    }
  }

  private showTunnel(on: boolean): void {
    this.tunnelShown = on;
    if (!on) this.tunnelOpacity = 0;
    this.paintTunnelBox();
  }

  private paintTunnelBox(): void {
    const c = this.tunnel?.canvas as unknown as
      | { style?: { display: string; opacity?: string } }
      | undefined;
    if (!c?.style) return;
    const display = this.tunnelShown ? "block" : "none";
    if (c.style.display !== display) c.style.display = display;
    const op = String(Math.round(this.tunnelOpacity * 1000) / 1000);
    if (c.style.opacity !== op) c.style.opacity = op;
  }

  private drawTunnel(raw: number): void {
    const tunnel = this.tunnel;
    if (!tunnel) return;
    if (!this.tunnelShown) {
      this.tunnelWasShown = false;
      return;
    }
    // The tunnel measures its own frame times, so give it a clock that skips idle gaps.
    this.tunnelClock += this.tunnelWasShown ? raw : 16;
    this.tunnelWasShown = true;
    this.paintTunnelBox();
    this.syncFace(tunnel);
    tunnel.draw(this.tunnelState);
  }

  private faceKey = "";

  /** The traveller wears the mascot's face: thinking while the signal flies, then the arrival mood. */
  private syncFace(tunnel: Tunnel): void {
    const mood = this.tunnelState.progress < 1 ? "think" : this.shownMood();
    // The traveller wears the held mascot's grid (D-073), tiny grids included: it is the
    // signal in flight, not one of D-090's surfaces (play screen, cards, title, recap). The
    // mascot itself, at the tunnel's end, draws the stage 3 head through mascotDrawCells.
    const stage = this.mascot.stage;
    const key = `${stage}:${mood}`;
    if (key === this.faceKey) return;
    this.faceKey = key;
    tunnel.setFace(
      mascotCells(stage, mood, { strong: this.strongHappy }),
      TRAVELLER_SPAN[stage],
    );
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.runId++;
    this.busy = false;
    this.timeline.clear();
    if (this.rafId !== null) this.caf(this.rafId);
    this.rafId = null;
    this.detachDrag();
    this.tunnelShown = false;
    this.tunnel?.dispose();
    this.tunnel = null;
    (
      this.tunnelCanvas as unknown as { remove?: () => void } | null
    )?.remove?.();
    this.tunnelCanvas = null;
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
    this.trace = null;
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
    const shown = this.shownMood();
    this.reaction = null;
    if (mascot.mood !== shown) this.moodT = this.t;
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
    this.tunnel?.setQuality(this.lowFx ? "low" : "normal");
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
    if (this.busy) throw new Error("a batch or epoch end is already playing");
    const resolved = this.resolvePlan(plan);
    const run = this.beginRun();
    this.busy = true;
    try {
      await this.runBatch(plan, resolved, hooks ?? {}, run);
    } catch (err) {
      if (err !== ABORT) throw err;
    } finally {
      if (run === this.runId) this.finishRun();
    }
  }

  async playEpochEnd(summary: EpochSummary): Promise<void> {
    if (!this.mounted) throw new Error("renderer is not mounted");
    if (this.busy) throw new Error("a batch or epoch end is already playing");
    const run = this.beginRun();
    this.busy = true;
    try {
      const grew = summary.stageAfter > summary.stageBefore;
      if (grew) {
        // The celebration: a wave of light sweeps from the input layer to the mascot, then it evolves.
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
        this.linkFlash = 1;
        this.mascotPopT = this.t;
        this.burst(
          this.mascotX,
          this.mascotY,
          TIER_STYLE.frontier.rgb,
          36,
          2.2,
          0,
        );
        this.startEvolution();
        await this.step(this.timeline.wait(1400), run);
      } else {
        // A short settle: one soft pop on the mascot and a breath.
        this.mascotPopT = this.t;
        this.burst(
          this.mascotX,
          this.mascotY,
          TIER_STYLE.frontier.rgb,
          10,
          1.6,
          0,
        );
        await this.step(this.timeline.wait(SETTLE_MS), run);
      }
    } catch (err) {
      if (err !== ABORT) throw err;
    } finally {
      if (run === this.runId) this.finishRun();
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
    if (path.length === 0 || path[0]?.layer !== 0)
      throw new RangeError("plan path must start at an input neuron");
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

  /**
   * One scored answer, in the order the owner confirmed (D-032b): straight into the tunnel, the
   * route lights ahead layer by layer, then the signal rushes down it, then the mascot is fed, and
   * only then the view pulls out and the new connection draws itself in.
   */
  private async runBatch(
    plan: BatchPlan,
    r: ReturnType<CanvasRenderer["resolvePlan"]>,
    hooks: BatchHooks,
    run: number,
  ): Promise<void> {
    const style = TIER_STYLE[plan.tier];
    const fx = TIER_FX[plan.tier];
    const fail = !plan.reachesOutput;
    const reduced = this.options.reducedMotion;
    const tun = this.tunnelState;
    this.strongHappy = style.weight >= 0.7;
    this.resetTransient();
    const look = lookFor(plan.tier, { reducedMotion: reduced });
    // Follow the signal (D-068): the default camera flies its own spline through the plan's
    // neurons. First person keeps the warp tunnel; a path too short to spline falls back to it.
    this.chase = this.camera === "chase" ? this.buildChase(r.path, fail) : null;
    tun.chase = this.chase ?? undefined;
    if (this.chase) {
      const c = CHASE_FX[plan.tier];
      this.tunnel?.setChase?.({
        route: this.chase.route,
        fail,
        tube: c.tube,
        gap: c.gap,
        rails: c.rails,
        roll: c.roll,
        fovPulse: c.fovPulse,
        // The billboard wears the held mascot's grid until the next setMascot (D-073),
        // always the stage 3 head or the stage 4 crown (D-090).
        stage: drawStage(this.mascot.stage),
        strong: this.strongHappy,
        // The answer tag follows the signal (D-089 item 3): the text the game layer set
        // for this batch, or no tag when it set none.
        tagText: this.batchTag ?? undefined,
      });
    } else {
      this.tunnel?.setChase?.(null);
    }
    // Brighter tiers light each layer a little faster, as in the prototype.
    const layerMs = reduced
      ? 320
      : Math.round(400 - Math.min(1.2, look.brightness) * 110);

    // The edges grouped by layer. The overview does not touch them until the pull-out.
    const byLayer = new Map<number, Edge[]>();
    for (const { edge } of r.edges) {
      const list = byLayer.get(edge.layer) ?? [];
      list.push(edge);
      byLayer.set(edge.layer, list);
    }
    const layerOrder = [...byLayer.keys()].sort((a, b) => a - b);

    // Step 1: straight into the tunnel from inside the input neuron. No overview, no lit route.
    const input = r.path[0];
    if (input) {
      input.inputTier = plan.tier;
      input.lit = 1;
    }
    const depth = plan.deadNeuron ? plan.deadNeuron.layer + 1 : r.path.length;
    tun.progress = 0;
    tun.litDepth = 0;
    tun.deadEnd = fail;
    tun.layers = clamp(depth, 2, 6);
    this.tunnel?.setLook({ ...look, brightness: 0 });
    this.phase = "enter";
    this.tunnelOpacity = 1;
    this.showTunnel(true);
    // A cut into the tunnel, brightening from black. The overview is never seen on the way in.
    await this.step(
      this.timeline.tween(0, 1, ENTER_MS, ease, (v) => {
        this.tunnel?.setLook({ brightness: look.brightness * v });
      }),
      run,
    );
    await this.step(this.timeline.wait(ENTER_HOLD_MS), run);

    // Step 2: the route lights ahead of the camera, layer by layer. No signal yet.
    this.phase = "route";
    // One call per lit segment (contract change 4): steps is the number of distinct layers
    // with edges in the plan, smaller for a dead end, at least 1.
    const steps = Math.max(1, layerOrder.length);
    // The chase scene lights the same layers along its own route: the build front moves to the
    // path node of each layer in turn, as the page's fly.built does.
    const chaseBuiltTo = (layer: number): number => {
      const c = this.chase;
      if (!c) return 0;
      const node = r.path.findIndex((n) => n.layer === layer);
      if (node < 0) return c.route.endD;
      return c.route.nodeD[node] ?? c.route.endD;
    };
    const chaseBuiltFrom = (): number => this.chase?.built ?? 0;
    if (reduced || layerOrder.length <= 1) {
      // One move lights every segment at once, so the calls come together at its start.
      for (let i = 0; i < steps; i++)
        this.hook(() => hooks.onLayerLit?.(i, steps));
      const from = chaseBuiltFrom();
      const to = this.chase ? this.chase.route.endD : 0;
      await this.step(
        this.timeline.tween(0, 1, layerMs, ease, (v) => {
          tun.litDepth = v;
          if (this.chase) this.chase.built = lerp(from, to, v);
        }),
        run,
      );
    } else {
      for (let i = 0; i < steps; i++) {
        this.hook(() => hooks.onLayerLit?.(i, steps));
        const from = chaseBuiltFrom();
        const to = chaseBuiltTo(layerOrder[i] ?? 0);
        await this.step(
          this.timeline.tween(0, 1, layerMs, ease, (v) => {
            tun.litDepth = (i + v) / steps;
            if (this.chase) this.chase.built = lerp(from, to, v);
          }),
          run,
        );
      }
    }
    tun.litDepth = 1;
    // The whole route is lit now, past the end for a success, as the page does after its loop.
    if (this.chase)
      this.chase.built = this.chase.route.endD + (fail ? 1 : 4000);
    // The 260 ms hold sits between the lit route and the signal (T:2511); the whoosh hook
    // fires after it, as the signal starts, where the reference plays its whoosh
    // (T:2514-2516) — not at the moment the route finished lighting (item 19).
    await this.step(this.timeline.wait(ROUTE_HOLD_MS), run);
    this.hook(hooks.onRouteLaid);

    // Step 3: only now do the signal and the camera rush down the route.
    this.phase = "signal";
    // The chase flight scales with the route's length, as the page's fly.dur rule does; the
    // warp keeps its built timing (v9 spec section 6).
    const flightMs = reduced
      ? fx.flightMs / 2
      : this.chase
        ? fx.flightMs *
          clamp((this.chase.sEnd - this.chase.sStart) / 700, 0.55, 1.4)
        : fx.flightMs;
    await this.step(
      this.timeline.tween(0, 1, flightMs, linear, (v) => {
        tun.progress = v;
        const c = this.chase;
        if (c) {
          c.s = lerp(c.sStart, c.sEnd, routePosition(v, fail));
          c.vNorm = routeSpeed(v, fail);
        }
      }),
      run,
    );
    tun.progress = 1;
    if (this.chase) this.chase.headOn = false;
    const mood = arrivalMood(plan.tier, plan.reachesOutput);
    this.setArrivalMood(mood);
    // The arrival effects start here, at t = 0, on the tunnel canvas (D-086 step 2): the
    // chase painter reads the kick on this or the next frame and starts the flash, the two
    // bursts, the ring, the feed glow and the billboard's hop, once per id. Nothing of this
    // arrival is started later on the overview.
    if (this.chase) {
      // The kick's mood is the arrival mood; the tunnel's own union mirrors it.
      const kickMood: ArrivalMood =
        mood === "happy" ||
        mood === "smug" ||
        mood === "dizzy" ||
        mood === "meh"
          ? mood
          : "meh";
      this.chase.arrive = {
        id: ++this.arrivalSeq,
        mood: kickMood,
        moodAgeMs: Math.max(0, this.t - this.moodT),
        fail,
        bright: look.brightness,
        rgb: style.rgb,
        tierIdx: Math.max(0, TIER_IDS_LOCAL.indexOf(plan.tier)),
      };
    }
    this.hook(hooks.onSignalArrived);
    // The flash rides the hold (arrival-compare item 14): the reference waits 900 ms from
    // arrival with the flash decaying on top of it (T:2527, T:2533), so the pull starts
    // 900 ms after arrival (1000 for a dead end), not 320 later. The flare tween runs
    // alongside the hold; the hold always outlasts it.
    const flareBase = lookFor(plan.tier, { reducedMotion: false }).flare;
    const flare = reduced
      ? null
      : this.timeline.tween(0, 1, ARRIVE_FLARE_MS, linear, (v) => {
          this.tunnel?.setLook({
            flare: lerp(flareBase, 1, Math.sin(v * Math.PI)),
          });
        });
    await this.step(
      this.timeline.wait(fail ? ARRIVE_HOLD_FAIL_MS : ARRIVE_HOLD_MS),
      run,
    );
    if (flare) await this.step(flare, run);

    // Step 4a: the view pulls out to the whole network. The overview still shows the old connection.
    this.phase = "pullout";
    // The arrival owned the effects; the pull-out only fades the tunnel over the overview.
    if (this.chase) this.chase.arrive = undefined;
    this.reactAtMascot(plan, r.dead, fail);
    const pullMs = reduced ? PULL_REDUCED_MS : PULL_MS;
    // The camera pull (P1-103, option 2 of D-088): the chase camera blends from the arrival
    // pose to the rest framing over the whole pull, as the page's S.blend does
    // (T:2329-2332, T:1220-1233). Reduced motion keeps its calm fade and the low quality
    // never moves the camera: for both, the pull is the opacity fade alone.
    const cameraPull = this.chase !== null && !reduced && !this.lowFx;
    const pull = this.timeline.tween(1, 0, pullMs, easeInOut, (v) => {
      if (this.chase) this.chase.blend = cameraPull ? v : 1;
      // The hand-over: full opacity until the blend has covered two thirds of the pull,
      // then fading in step with it, so the tunnel hands over as the camera arrives.
      this.tunnelOpacity = cameraPull ? Math.min(1, v * PULL_HANDOVER) : v;
    });
    // The trace starts at the reference's blend threshold (T:2335): the camera blend
    // reaches .45 about 1086 ms in (item 15), not at the halfway mark. The tunnel canvas
    // is still fully opaque there (the hand-over starts at blend 1/3), so the trace's
    // first stretch plays under it — the option-2 trade the corp check judges.
    await this.step(this.timeline.wait(pullMs * TRACE_START_FRACTION), run);

    // Step 4b: the new connection draws itself in behind one reverse pulse (D-086 step 3).
    // The trace runs from the mascot (a success) or the dead neuron (a dead end) back to the
    // input along the reversed path, eased slow-fast-slow, with a ring, sparks and a node
    // call at every neuron it reaches. The weights change on screen, and the result stays.
    this.phase = "backward";
    for (const { edge } of r.edges) {
      edge.bright = 1;
      edge.curTier = plan.tier;
      edge.curFail = fail;
      edge.rev = true;
    }
    const tfx = TRACE_FX[plan.tier];
    const segMs = reduced ? TRACE_CALM_SEG_MS : tfx.seg;
    // Calm (reduced motion or low quality): no sprite, no ring, no sparks (T:2306, T:2336).
    const calm = reduced || this.lowFx;
    const reversed = [...r.path].reverse();
    // The page's seq = [null, ...path.reverse()] (T:2338): the mascot point first on a
    // success, the dead neuron first on a dead end. The default topology has no layer-5
    // mascot edges, so the first segment of a success is the mascot's own links (item 10).
    const traceNodes: (Neuron | null)[] = fail ? reversed : [null, ...reversed];
    const segs = traceNodes.length - 1;
    const edgeJobs: Promise<void>[] = [];

    /**
     * Lights the segment behind node i as the pulse passes it: the plan's edges of that
     * layer draw in (p), their weights move (w) and their flash fades, as the page's
     * startLayer does (T:2340-2350). The mascot segment has no edges, so its links flash.
     */
    const startSegment = (i: number): void => {
      const node = traceNodes[i];
      if (!node) {
        this.linkFlash = 1;
        return;
      }
      const active = byLayer.get(node.layer) ?? [];
      const deltas = r.deltas.filter((d) => d.edge.layer === node.layer);
      for (const e of active) {
        e.flash = fail ? 0.5 : 1;
        if (!fail) e.tier = plan.tier;
      }
      if (!fail) {
        // A neuron on two segments grows once per segment, so count each layer on its own.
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
      edgeJobs.push(
        this.timeline.tween(0, 1, segMs * TRACE_EDGE_P, ease, (v) => {
          for (const e of active) e.p = v;
        }),
      );
      edgeJobs.push(
        this.timeline.tween(0, 1, segMs * TRACE_EDGE_W, ease, (v) => {
          for (const d of deltas) d.edge.w = clamp(lerp(d.from, d.to, v));
        }),
      );
      edgeJobs.push(
        this.timeline.tween(0, 1, segMs * TRACE_EDGE_FLASH, easeInOut, (v) => {
          for (const e of active) e.flash = (fail ? 0.5 : 1) * (1 - v);
        }),
      );
    };

    if (segs >= 1) {
      const pointOf = (node: Neuron | null): TracePoint =>
        node
          ? { x: node.sx, y: node.sy, s: node.ss }
          : { x: this.mascotX, y: this.mascotY, s: this.mascotScale };
      /** Rings, sparks and the node hook at one point reached (the page's traceNode, T:2320-2326). */
      const announce = (i: number): void => {
        const node = traceNodes[i];
        const at = pointOf(node ?? null);
        if (node) node.act = 1;
        this.hook(() =>
          hooks.onTraceNode?.(i, traceNodes.length, tracePan(at.x, this.width)),
        );
        if (!calm) {
          this.ringAt(at.x, at.y, style.rgb, tfx.ring * this.unit);
          this.burst(
            at.x,
            at.y,
            style.rgb,
            tfx.sparks,
            1 + tfx.size,
            0,
            600,
            1.2,
          );
        }
      };
      /** Announces every node the eased position has passed, and the fizzle (T:2357-2364). */
      const advance = (t: number): void => {
        const tr = this.trace;
        if (!tr) return;
        tr.t = t;
        while (tr.next < segs && tr.t >= tr.next + 1 - 1e-3) {
          tr.next++;
          if (!tr.fizzled) announce(tr.next);
          if (tr.next < segs) startSegment(tr.next);
        }
        if (fail && !tr.fizzled && tr.t > segs * TRACE_FIZZLE_AT) {
          tr.fizzled = true;
          this.hook(hooks.onTraceFizzle);
          void this.timeline.tween(
            1,
            0,
            TRACE_FIZZLE_FADE_MS,
            easeInOut,
            (v) => {
              if (this.trace) this.trace.alpha = v;
            },
          );
        }
      };
      this.trace = {
        nodes: traceNodes,
        tier: plan.tier,
        fail,
        t: 0,
        alpha: 1,
        next: 0,
        fizzled: false,
      };
      announce(0);
      startSegment(0);
      // One continuous, eased run over the whole path, so the pulse never stops and starts
      // at each neuron (T:2355-2356). The nodes are announced as the position passes them.
      await this.step(
        this.timeline.tween(0, segs, segMs * segs, easeSine, advance),
        run,
      );
      advance(segs);
      this.hook(hooks.onTraceDone);
      if (!fail) {
        // The finished path flashes and fades over 900 ms, and the pulse fades with it
        // (T:2367-2371). The fade writes absolute values, so it wins over any segment
        // flash still running.
        const flashFrom = r.edges.map(({ edge }) =>
          Math.max(edge.flash, TRACE_END_FLASH),
        );
        edgeJobs.push(
          this.timeline.tween(1, 0, TRACE_END_FLASH_MS, easeInOut, (v) => {
            r.edges.forEach(({ edge }, i) => {
              edge.flash = (flashFrom[i] ?? 0) * v;
            });
          }),
        );
        await this.step(
          this.timeline.tween(1, 0, TRACE_DONE_FADE_MS, easeInOut, (v) => {
            if (this.trace) this.trace.alpha = v;
          }),
          run,
        );
      }
      this.trace = null;
      // The path's own draw-in and weight tweens land before the settle, as the page's
      // await Promise.all(layerDone) does (T:2373).
      await this.step(
        Promise.all(edgeJobs).then(() => undefined),
        run,
      );
    }
    // Every delta lands exactly, including edges whose layer had no segment of its own.
    for (const d of r.deltas) d.edge.w = clamp(d.to);
    await this.step(
      this.timeline.tween(1, 0, BACK_SETTLE_MS, easeInOut, (v) => {
        for (const { edge } of r.edges) edge.bright = v;
      }),
      run,
    );
    await this.step(pull, run);
    this.showTunnel(false);
    for (const { edge } of r.edges) {
      edge.p = 0;
      edge.bright = 0;
      edge.flash = 0;
      edge.rev = false;
    }
    // Rest the picture exactly as setNetwork would draw it: no glow. The learned route keeps the
    // lesson's colour at rest, as the demo's e.rgb = T.rgb does (gold for frontier, D-061 item 3);
    // every other connection takes its end neuron's tint.
    for (const n of this.neurons) n.act = 0;
    for (const e of this.edges) e.tier = e.b.tint;
    if (!fail) for (const { edge } of r.edges) edge.tier = plan.tier;
    this.hook(hooks.onBackwardDone);
  }

  /**
   * The Follow the signal route for one batch (D-068): the plan's path neurons in the page's
   * world frame, splined by buildRoute and ending at the mascot. The renderer's pixel world is
   * scaled to the page's units (one layer gap is 135, E = 300), so the ported camera lag, tube
   * and head sizes keep their meaning. A path too short to spline returns null and the batch
   * falls back to the First person warp.
   */
  private buildChase(path: Neuron[], fail: boolean): ChaseBatch | null {
    if (path.length < 2) return null;
    const f = this.view;
    const k = 300 / Math.max(1, f.along);
    // The page's frame: the growth axis is X, Y is up, Z is depth. The renderer's world has Y
    // pointing down the screen, so the lateral coordinate flips on the way in.
    const toWorld = (p: Vec3): MutableVec3 => {
      const growth = this.portrait ? p[1] : p[0];
      const lateral = this.portrait ? p[0] : p[1];
      return [growth * k, -lateral * k, p[2] * k];
    };
    const nodes = path.map((n) =>
      toWorld(worldPos(n.u, n.l1, n.l2, f)),
    ) as MutableVec3[];
    const mascot = toWorld(
      worldPos(mascotU(this.topology.layers.length), 0, 0, f),
    );
    const route = buildRoute(nodes, { toMascot: !fail, mascot });
    const deadD = route.nodeD[route.nodeD.length - 1] ?? route.inputD;
    return {
      route,
      s: route.inputD,
      sStart: route.inputD,
      // The page's chase ends: the mascot for a success, a little short of the dead neuron.
      sEnd: fail ? deadD - 10 : route.length,
      built: route.inputD,
      headOn: true,
      vNorm: 0,
      blend: 1,
      fail,
    };
  }

  /** Calls a batch hook. A hook that throws must not stop the batch (contract change 4). */
  private hook(fn: (() => void) | undefined): void {
    if (!fn) return;
    try {
      fn();
    } catch {
      // A broken hook costs a cue, never the batch.
    }
  }

  /** The mascot takes on its reaction at the moment the signal arrives. */
  private setArrivalMood(mood: MascotMood): void {
    if (this.shownMood() !== mood) this.moodT = this.t;
    this.reaction = mood;
  }

  /** The face on screen: the batch reaction until the game layer sets the mascot again. */
  private shownMood(): MascotMood {
    return this.reaction ?? this.mascot.mood;
  }

  /** Test aid: the mood drawn right now, which may be a batch reaction. */
  getShownMood(): MascotMood {
    return this.shownMood();
  }

  /**
   * What the overview still shows at the pull-out (D-086 step 2): the link flash, the feed
   * glow state and the mascot's hop. The bursts, the ring and the shake belong to the
   * arrival now, which started them on the tunnel canvas at t = 0.
   */
  private reactAtMascot(
    plan: BatchPlan,
    dead: Neuron | null,
    fail: boolean,
  ): void {
    if (fail) {
      // The dead neuron shows as dead only once the view is back on the overview.
      if (dead) dead.dead = true;
      return;
    }
    this.linkFlash = 1;
    this.mascotPopT = this.t;
    this.feedKey = plan.tier;
    this.feedT = this.t;
  }

  private beginRun(): number {
    this.cancelRun();
    return this.runId;
  }

  /** Stop whatever is playing. The old promise resolves without calling its remaining hooks. */
  private cancelRun(): void {
    this.runId++;
    this.busy = false;
    this.timeline.clear();
    this.phase = "idle";
    this.signal.on = false;
    this.trace = null;
    this.clearChase();
    this.showTunnel(false);
  }

  /** The run that owns the loop ended on its own: back to rest. */
  private finishRun(): void {
    this.busy = false;
    this.phase = "idle";
    this.signal.on = false;
    this.trace = null;
    this.clearChase();
    this.showTunnel(false);
  }

  /** The chase flight is over: drop the route and let the tunnel go back to the warp. */
  private clearChase(): void {
    this.chase = null;
    this.tunnelState.chase = undefined;
    this.tunnel?.setChase?.(null);
  }

  private async step(job: Promise<void>, run: number): Promise<void> {
    await job;
    if (run !== this.runId) throw ABORT;
  }

  private resetTransient(): void {
    this.linkFlash = 0;
    for (const e of this.edges) {
      e.p = 0;
      e.bright = 0;
      e.flash = 0;
      e.rev = false;
    }
    for (const n of this.neurons) n.act = 0;
    this.signal.on = false;
    this.trace = null;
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
            rev: false,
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
    this.fitInsets = { ...this.insets };
    this.insetAnim = null;
    this.refit();
    this.tunnel?.resize(this.width, this.height, this.dpr);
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
    const boost = mascotBoost(this.portrait);
    const fitWith = (cell: number, nodeMargin: number): Frame =>
      computeFrame({
        width: this.width,
        height: this.height,
        insets: this.fitInsets,
        portrait: this.portrait,
        mascotHalf: mascotHalfExtent(cell, boost),
        mascotRest: mascotRestExtent(cell, boost),
        nodeMargin,
      });
    let cell = mascotCellSize(this.width, this.height, this.fitInsets);
    let frame = fitWith(cell, 12);
    // Nodes draw at 6 times the unit (input layer), so reserve what they will draw instead of a
    // fixed pad that over-reserves a small screen and under-reserves a wide one (P1-70). The unit
    // follows the scale, so size it from this pass and let the pad absorb the small drift.
    const unit = clamp(frame.across / 110, 1, 2.2);
    const margin = 6 * unit + 1.5;
    if (Math.abs(margin - 12) > 0.01) frame = fitWith(cell, margin);
    // The mascot must not cover the links to the output layer: cap it by the layer gap, then refit.
    // Last, so the cell respects the gap of the final frame.
    const capped = Math.min(
      cell,
      mascotCellCap(MASCOT_GAP_U * frame.along, boost),
    );
    if (capped < cell) {
      cell = capped;
      frame = fitWith(cell, margin);
    }
    this.mascotCell = cell;
    this.view = frame;
    // Nodes, lines and glow grow with the picture, so a phone's tall screen is used.
    this.unit = clamp(this.view.across / 110, 1, 2.2);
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
    // The trace pulse's white hot core (the page's GLOW_W, T:2316).
    const w = makeSprite(doc, "255,255,255", 64, 0.35);
    if (w) this.glows.set("white", w);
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
    if (this.insetAnim) this.stepInsetAnim(time);
    this.updateView(time, dt);
    this.updateProjection();
    this.updateEffects(time, dt * scale);
    this.draw(time);
    this.drawTunnel(raw);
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
    if (this.options.reducedMotion) {
      this.fitInsets = { ...next };
      this.insetAnim = null;
      this.refit();
      return;
    }
    this.insetAnim = { from: { ...this.fitInsets }, t0: this.t };
    this.stepInsetAnim(this.t);
  }

  /** Moves the fitted insets toward the host's, easing over INSET_EASE_MS. */
  private stepInsetAnim(time: number): void {
    const a = this.insetAnim;
    if (!a) return;
    const k = (time - a.t0) / INSET_EASE_MS;
    this.fitInsets =
      k >= 1 ? { ...this.insets } : easeInsets(a.from, this.insets, k);
    if (k >= 1) this.insetAnim = null;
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
    const sway = reduced ? 0 : IDLE_YAW * Math.sin(t / 3500);
    const nod = reduced ? 0 : IDLE_PITCH * Math.sin(t / 5200);
    const v = limitView(sway + this.dragYaw, nod + this.dragPitch);
    this.yawNow = v.yaw;
    this.pitchNow = v.pitch;
  }

  // ---------------------------------------------------------------- finger drag

  private readonly onDown = (e: PointerEvent): void => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    this.dragging = true;
    this.dragId = e.pointerId;
    this.downX = Number.isFinite(e.clientX) ? e.clientX : 0;
    this.downY = Number.isFinite(e.clientY) ? e.clientY : 0;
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
    if (
      this.sheetOn &&
      e.type === "pointerup" &&
      Math.hypot(e.clientX - this.downX, e.clientY - this.downY) < 8
    )
      this.devSheetPage(this.sheetPage + 1);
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

  /** 0 to 1: how brightly the output neurons' links to the mascot flash now. Decays by itself. */
  private linkFlash = 0;

  /** Test aid: the links drawn from each output neuron to the mascot. */
  getLinks(): { index: number; level: number; flash: number }[] {
    const out = this.layers[this.layers.length - 1] ?? [];
    return out.map((n) => ({
      index: n.index,
      level: n.level,
      flash: this.linkFlash,
    }));
  }

  private updateEffects(t: number, dt: number): void {
    if (this.linkFlash > 0)
      this.linkFlash = Math.max(0, this.linkFlash - dt / 700);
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
    this.trail = this.trail.filter((q) => t - q.t < SHINE.bloom.trailMs);
    for (const p of this.particles) {
      p.x += (p.vx * dt) / 16;
      p.y += (p.vy * dt) / 16;
      p.vy += (p.g * dt) / 16;
      p.life -= dt / p.lifeMs;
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
    lifeMs = 800,
    sparkSize = 0,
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
        lifeMs,
        rgb,
        // A named spark size draws at the page's wburst rule (T:1241-1245); the default
        // keeps the overview's own chunk size.
        size:
          sparkSize > 0
            ? sparkSize * (0.6 + this.rnd() * 0.8) * this.unit
            : (2 + this.rnd() * 3) * this.unit,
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
      ctx.strokeStyle = `rgba(${rgb},${(V7_LOOK.edgeAlphaBase + V7_LOOK.edgeAlphaGain * e.w) * rv})`;
      ctx.lineWidth = Math.min(
        9,
        (V7_LOOK.edgeWidthBase + V7_LOOK.edgeWidthGain * e.w) * U * s,
      );
      ctx.beginPath();
      ctx.moveTo(e.a.sx, e.a.sy);
      ctx.lineTo(e.b.sx, e.b.sy);
      ctx.stroke();
      if (e.p > 0 && e.bright > 0) {
        const cur = TIER_STYLE[e.curFail ? "hall" : e.curTier];
        // The v7 demo's route (D-061 item 3): the core burns at the demo's brightness with the
        // tier's colour (gold for frontier), and a soft halo carries the glow so the colour stays.
        const heavy = e.curFail ? 0.3 : Math.max(0.3, cur.weight);
        const lw = Math.min(
          SHINE.route.widthCap,
          (SHINE.route.widthBase + SHINE.route.widthGain * heavy) * U * s,
        );
        // The connect-back draws in backwards (e.rev): the line grows from b toward a, the
        // way the pulse walks it (the page's e.rev, T:2334).
        const x0 = e.rev ? e.b.sx : e.a.sx;
        const y0 = e.rev ? e.b.sy : e.a.sy;
        const dx = (e.rev ? e.a.sx : e.b.sx) - x0;
        const dy = (e.rev ? e.a.sy : e.b.sy) - y0;
        if (!e.curFail && !this.lowFx) {
          ctx.strokeStyle = `rgba(${cur.rgb},${Math.min(SHINE_CAPS.routeHalo, SHINE.route.haloAlpha * e.bright)})`;
          ctx.lineWidth = Math.min(
            SHINE.route.haloWidthCap,
            lw * SHINE.route.haloWidthGain,
          );
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 + dx * e.p, y0 + dy * e.p);
          ctx.stroke();
        }
        ctx.strokeStyle = `rgba(${cur.rgb},${Math.min(SHINE_CAPS.routeCore, (e.curFail ? SHINE.route.failAlpha : SHINE.route.coreAlpha) * e.bright)})`;
        ctx.lineWidth = lw;
        if (e.curFail)
          ctx.setLineDash([SHINE.route.dashUnit * U, SHINE.route.dashUnit * U]);
        const px = x0 + dx * e.p;
        const py = y0 + dy * e.p;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(px, py);
        ctx.stroke();
        ctx.setLineDash([]);
        if (e.p < 1)
          this.glow(
            e.curFail ? "hall" : e.curTier,
            px,
            py,
            SHINE.route.headSize * U * s,
            SHINE.route.headAlpha,
          );
      }
      if (e.flash > 0) {
        ctx.strokeStyle = `rgba(255,255,255,${Math.min(SHINE_CAPS.edgeFlash, SHINE.bloom.edgeFlashAlpha * e.flash)})`;
        ctx.lineWidth =
          (SHINE.bloom.edgeFlashWidthBase +
            SHINE.bloom.edgeFlashWidthGain * e.flash) *
          U *
          s;
        ctx.beginPath();
        ctx.moveTo(e.a.sx, e.a.sy);
        ctx.lineTo(e.b.sx, e.b.sy);
        ctx.stroke();
      }
    }
    this.drawLinks(U);
    if (!this.lowFx) {
      for (const n of this.neurons) {
        const rv = this.layerReveal(n.layer);
        if (rv <= 0) continue;
        const pul =
          SHINE.nodes.pulseBase +
          SHINE.nodes.pulseGain * Math.sin(t / 500 + n.phase);
        const lvl = Math.max(n.act, n.level * 0.85);
        const r =
          (n.layer === 0 ? V7_LOOK.glowInput : V7_LOOK.glowHidden) *
          U *
          n.ss *
          (1 + 0.6 * n.act);
        const gs =
          r * (SHINE.nodes.glowSizeBase + SHINE.nodes.glowSizeGain * lvl);
        const key = n.tint ?? "neutral";
        const img = this.glows.get(key);
        if (!img) continue;
        ctx.globalAlpha = Math.min(
          SHINE_CAPS.nodeGlow,
          rv *
            clamp(
              SHINE.nodes.glowAlphaBase +
                SHINE.nodes.glowAlphaGain * lvl * pul +
                SHINE.nodes.glowAlphaRest * (1 - lvl) * pul,
            ),
        );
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
        SHINE.bloom.pulseSize * U * q.edge.a.ss,
        Math.min(
          SHINE_CAPS.pulse,
          SHINE.bloom.pulseAlpha * Math.sin(p * Math.PI),
        ),
      );
    }
    for (const q of this.trail) {
      const age = (t - q.t) / SHINE.bloom.trailMs;
      if (age >= 1) continue;
      const sz = SHINE.bloom.trailSize * U * (1 - age * 0.6);
      ctx.fillStyle = `rgba(${q.rgb},${Math.min(SHINE_CAPS.trail, SHINE.bloom.trailAlpha * (1 - age))})`;
      ctx.fillRect(q.x - sz / 2, q.y - sz / 2, sz, sz);
    }
    const sig = this.signal;
    if (sig.on) {
      this.glow(
        sig.fail ? "hall" : sig.tier,
        sig.x,
        sig.y,
        SHINE.bloom.signalGlowSize * U,
        Math.min(SHINE_CAPS.signalHead, SHINE.bloom.signalGlowAlpha),
      );
      ctx.fillStyle = "#fff";
      const ps = SHINE.bloom.signalCoreSize * U;
      ctx.fillRect(sig.x - ps / 2, sig.y - ps / 2, ps, ps);
    }
    this.drawTrace(t);
    for (const p of this.particles) {
      ctx.fillStyle = `rgba(${p.rgb},${clamp(p.life)})`;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    for (const r of this.rings) {
      const k = (t - r.t0) / 800;
      if (k < 0 || k > 1) continue;
      ctx.strokeStyle = `rgba(${r.rgb},${Math.min(SHINE_CAPS.ring, SHINE.bloom.ringAlpha * (1 - k))})`;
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
      const r = nodeRadius(n.layer, U, n.ss, n.act);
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
        ctx.fillStyle = `rgba(${rgb},${rv * (SHINE.nodes.coreAlphaBase + SHINE.nodes.coreAlphaGain * lvl)})`;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(216,255,230,${rv * (SHINE.nodes.rimAlphaBase + SHINE.nodes.rimAlphaGain * lvl)})`;
        ctx.stroke();
      }
    }
    this.drawMascot(t, wp.mascotScale);
    ctx.restore();
    const fk = (t - this.flashT) / 700;
    if (fk >= 0 && fk < 1 && !this.options.reducedMotion) {
      ctx.fillStyle = `rgba(77,226,255,${Math.min(SHINE_CAPS.stageFlash, SHINE.bloom.stageFlashAlpha * (1 - fk))})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (this.sheetOn) this.drawSheet(t);
  }

  /**
   * The connect-back pulse (D-086 step 3), the page's drawTrace (T:2304-2319): a soft tier
   * glow with a white hot core and a six-step tail, running the reversed path from the
   * mascot (or the dead neuron) to the input. A dead end flickers. Nothing draws in low
   * quality or reduced motion; the path's own edges draw in through the route pass.
   */
  private drawTrace(t: number): void {
    const tr = this.trace;
    if (!tr || tr.alpha <= 0.01) return;
    if (this.lowFx || this.options.reducedMotion) return;
    const tfx = TRACE_FX[tr.tier];
    const a =
      tr.alpha * (tr.fail ? flickAt(TRACE_FLICKER, TRACE_FLICKER_SEED, t) : 1);
    const path = makeTracePath(
      tr.nodes.map((n) =>
        n
          ? { x: n.sx, y: n.sy, s: n.ss }
          : { x: this.mascotX, y: this.mascotY, s: this.mascotScale },
      ),
    );
    // The tail: dimmer and smaller the further behind the head it sits (T:2307-2311).
    for (let k = TRACE_TAIL; k >= 1; k--) {
      const tt = tr.t - k * TRACE_TAIL_STEP;
      if (tt < 0) continue;
      const at = tracePos(path, tt);
      this.glow(
        tr.tier,
        at.x,
        at.y,
        Math.min(
          60,
          (8 + 9 * tfx.size) * this.unit * at.s * (1 - k / (TRACE_TAIL + 2)),
        ),
        a * 0.7 * (1 - k / (TRACE_TAIL + 1)),
      );
    }
    const head = tracePos(path, tr.t);
    this.glow(
      tr.tier,
      head.x,
      head.y,
      Math.min(140, (20 + 24 * tfx.size) * this.unit * head.s),
      a * 0.5,
    );
    this.glow(
      "white",
      head.x,
      head.y,
      Math.min(30, (4 + 4 * tfx.size) * this.unit * head.s),
      a * 0.85,
    );
  }

  /**
   * The mascot's own connections: one line from every output neuron to the mascot, drawn like the
   * other connections (D-048 follow-up, P1-55). Weight is the neuron's learned level. Decoration
   * only: no EdgeRef, no BatchPlan entry.
   */
  private drawLinks(U: number): void {
    const ctx = this.ctx;
    const out = this.layers[this.layers.length - 1];
    if (!ctx || !out) return;
    const rv = this.layerReveal(this.layers.length - 1);
    if (rv <= 0) return;
    for (const n of out) {
      const w = clamp(n.level);
      const rgb = n.tint ? TIER_STYLE[n.tint].rgb : NEUTRAL_RGB;
      ctx.strokeStyle = `rgba(${rgb},${(V7_LOOK.edgeAlphaBase + V7_LOOK.edgeAlphaGain * w) * rv})`;
      ctx.lineWidth = Math.min(
        9,
        (V7_LOOK.edgeWidthBase + V7_LOOK.edgeWidthGain * w) * U * n.ss,
      );
      ctx.beginPath();
      ctx.moveTo(n.sx, n.sy);
      ctx.lineTo(this.mascotX, this.mascotY);
      ctx.stroke();
      if (this.linkFlash > 0) {
        ctx.strokeStyle = `rgba(255,255,255,${0.9 * this.linkFlash * rv})`;
        ctx.lineWidth = (1.2 + 3 * this.linkFlash) * U * n.ss;
        ctx.beginPath();
        ctx.moveTo(n.sx, n.sy);
        ctx.lineTo(this.mascotX, this.mascotY);
        ctx.stroke();
      }
    }
  }

  /** How the mascot looks right now: blink and whether a rare answer put it in a strong mood. */
  private lookFor(
    blinker: Blinker,
    t: number,
    mood: MascotMood,
  ): { blink: Blink; strong: boolean } {
    return {
      blink: blinker.look(t, mood, this.options.reducedMotion),
      strong: this.strongHappy,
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
    look: { blink: Blink; strong: boolean },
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
    for (const c of mascotDrawCells(stage, mood, look)) {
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
    // D-090: the face is always the stage 3 head, the crown at stage 4, whatever the player's
    // model size. The stage 0, 1 and 2 grids stay in the table but are never drawn; growth
    // shows as the crown, brightness and glow.
    const stage = drawStage(this.mascot.stage);
    const mood = this.shownMood();
    const reduced = this.options.reducedMotion;
    const look = this.lookFor(this.blinker, t, mood);
    const base =
      this.mascotCell *
      this.mascotScale *
      stageScale *
      mascotBoost(this.portrait, this.tunnelShown ? this.tunnelOpacity : 0);
    // D-064's floor, now on the stage 3 head the draw always uses (D-090): where the base cell
    // is smaller than the floor at this size, scale the cell — never the grid — so the drawn
    // sprite keeps the 56 CSS px minimum on every surface.
    const cells = mascotDrawCells(stage, mood, look);
    let x0 = Number.POSITIVE_INFINITY;
    let x1 = Number.NEGATIVE_INFINITY;
    let y0 = Number.POSITIVE_INFINITY;
    let y1 = Number.NEGATIVE_INFINITY;
    for (const c of cells) {
      x0 = Math.min(x0, c.x);
      x1 = Math.max(x1, c.x + c.w);
      y0 = Math.min(y0, c.y);
      y1 = Math.max(y1, c.y + c.h);
    }
    const cell = Math.max(base, 56 / Math.max(1, x1 - x0, y1 - y0));
    if (!this.lowFx) {
      const feed = clamp(1 - (t - this.feedT) / 900);
      const lvl =
        mood === "sad"
          ? 0.12
          : stage >= 3
            ? SHINE.bloom.mascotGlowStrong
            : SHINE.bloom.mascotGlowIdle;
      const img =
        this.glows.get(feed > 0 ? this.feedKey : "mascot") ??
        this.glows.get("mascot");
      if (img) {
        const r = cell * SHINE.bloom.mascotGlowSize;
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = Math.min(
          SHINE_CAPS.mascotGlow,
          clamp(lvl + SHINE.bloom.mascotGlowFeed * feed),
        );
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
      look,
      1,
    );
    if (mood === "sleep") {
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

  /**
   * Dev sheet: every mood at every stage. A wide screen shows all 50 faces (ten moods across, five
   * stages down). A phone shows one stage at a time, two columns by five rows; a tap turns the page.
   */
  private drawSheet(t: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { width: W, height: H } = this;
    const area = {
      y0: this.insets.top,
      h: Math.max(120, H - this.insets.top - this.insets.bottom),
    };
    const wide = W >= 520;
    const stages = wide ? [0, 1, 2, 3, 4] : [this.sheetPage];
    const cols = wide ? MOOD_LIST.length : 2;
    const rows = wide ? stages.length : Math.ceil(MOOD_LIST.length / cols);
    const cw = W / cols;
    const ch = area.h / rows;
    const cell = Math.max(2, Math.min(cw / 11, ch / 13));
    ctx.fillStyle = "rgba(2,7,10,.88)";
    ctx.fillRect(0, area.y0, W, area.h);
    ctx.textAlign = "center";
    ctx.font = `${Math.max(9, Math.round(cell * 1.6))}px ui-monospace,Menlo,monospace`;
    this.sheetDrawn = [];
    this.sheetStages = [];
    const draw = (
      mood: MascotMood,
      stage: MascotVisual["stage"],
      i: number,
      col: number,
      row: number,
    ) => {
      const x = col * cw + cw / 2;
      const y = area.y0 + row * ch + ch * 0.46;
      const blinker = this.sheetBlinkers[i % MOOD_LIST.length] ?? this.blinker;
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
        stage,
        mood,
        pose,
        { ...this.lookFor(blinker, t, mood), strong: i % 2 === 0 },
        1,
      );
      ctx.fillStyle = "#9db8a6";
      ctx.fillText(wide ? `${mood} ${stage}` : mood, x, y + cell * 5.4);
      this.sheetDrawn.push(mood);
      this.sheetStages.push(stage);
    };
    stages.forEach((stage, si) => {
      MOOD_LIST.forEach((mood, i) => {
        if (wide) draw(mood, stage as MascotVisual["stage"], i, i, si);
        else
          draw(
            mood,
            stage as MascotVisual["stage"],
            i,
            i % cols,
            Math.floor(i / cols),
          );
      });
    });
    if (!wide) {
      ctx.fillStyle = "#d8ffe6";
      ctx.fillText(
        `stage ${this.sheetPage}: ${STAGE_NAMES[this.sheetPage]} (tap for the next)`,
        W / 2,
        area.y0 + 12,
      );
    }
  }
}

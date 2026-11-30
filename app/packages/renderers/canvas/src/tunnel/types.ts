/**
 * Public types of the tunnel module. Nothing here knows about plans, hooks or
 * game types: the caller passes numbers, the tunnel draws them.
 */
import type { ChaseRoute } from "../chase";

export type { ChaseRoute } from "../chase";

/** The slice of a canvas element the tunnel touches. A real canvas fits. */
export interface TunnelCanvas {
  width: number;
  height: number;
  getContext(id: string, attributes?: unknown): unknown;
  addEventListener?(type: string, listener: (e: TunnelEvent) => void): void;
  removeEventListener?(type: string, listener: (e: TunnelEvent) => void): void;
  className?: string;
  style?: { cssText: string; display: string };
  parentNode?: {
    insertBefore(node: never, ref: unknown): unknown;
    removeChild(node: never): unknown;
  } | null;
  nextSibling?: unknown;
  setAttribute?(name: string, value: string): void;
}

export interface TunnelEvent {
  preventDefault?: () => void;
}

export type TunnelKind = "webgl" | "2d";
export type TunnelQuality = "normal" | "low";

/** The tier look: how the tunnel feels for one answer. All values are bounded on entry. */
export interface TunnelLook {
  /** Radial streak stretch at full speed, 0 to 2. */
  stretch: number;
  /** Wedge contrast, 0 to 1. */
  contrast: number;
  /** Overall brightness, 0 to 1.5. */
  brightness: number;
  /** Vanishing point flare, 0 to 1. */
  flare: number;
  /** Camera shake, 0 to 1. Ignored under reduced motion. */
  shake: number;
  /** Number of wall streak panels around the tunnel, 0 to 96. */
  streaks: number;
  /** Tier accent colour, each channel 0 to 1. */
  color: readonly [number, number, number];
}

/** One rectangle of the traveller's face, on a 9 by 9 grid (the mascot's cells). */
export interface FaceCell {
  x: number;
  y: number;
  w: number;
  h: number;
  /** `#rrggbb` */
  fill: string;
}

/** The face grid spans this many traveller half-sizes each way, unless `setFace` says otherwise. */
export const DEFAULT_FACE_SPAN = 1.8;

/** What one frame needs. Everything is a plain number or boolean. */
export interface TunnelState {
  /** Fraction of the flight time that has passed, 0 to 1. The tunnel applies the speed easing. */
  progress: number;
  /** Fraction of the route that is lit, 0 to 1. */
  litDepth: number;
  /** True when the route ends in a dead neuron. */
  deadEnd: boolean;
  /** Number of route layers drawn as nodes, 2 to 6. Defaults to 5. */
  layers?: number;
  /** Optional tier look for this frame. Same as `setLook`, bounded the same way. */
  look?: Partial<TunnelLook>;
  /**
   * Present when this frame shows the Follow the signal chase scene instead of the warp
   * (D-068). Needs a chase setup from `setChase`; without one the frame falls back to the warp.
   */
  chase?: ChaseFrameState;
}

/** The chase scene's per-batch setup: its route and the tier's own look (D-068). */
export interface ChaseSetup {
  /** The sampled spline through the lit neurons, in world units (see ../chase.ts). */
  route: ChaseRoute;
  /** True when the route stops at a dead neuron and never reaches the mascot. */
  fail: boolean;
  /** Ring radius in world units (the page's `FX.tube`). */
  tube: number;
  /** Rings this far apart along the route (the page's `FX.gap`; smaller is denser). */
  gap: number;
  /** Spiral rails around the tube (the page's `FX.rails`). */
  rails: number;
  /** Camera roll amplitude, radians (the page's `FX.roll`). */
  roll: number;
  /** How much the tier adds to the field of view at speed (the page's `FX.fov`). */
  fovPulse: number;
  /** The billboard mascot's grid stage, 0 to 4 (D-073). */
  stage: number;
  /** True when the arrival mood is the strong happy one (the page's excited face). */
  strong: boolean;
  /**
   * The player's own answer text for the tag plate that follows the signal (the page's tag
   * element, D-089 item 3). The text is already on the device; the painter uppercases it and
   * draws it on the plate while the head flies. Absent, empty or not a string draws no tag.
   */
  tagText?: string;
}

/**
 * The moods the arrival billboard can wear (the mascot's reaction moods, D-073). A local
 * union on purpose: the tunnel module stays free of the game's type imports.
 */
export type ArrivalMood = "meh" | "happy" | "smug" | "dizzy";

/**
 * The arrival kick (D-086 step 2): present on the chase frame whose step lands the signal
 * (t = 0). The painter starts the flash, the two bursts, the ring, the feed glow and the
 * billboard's hop from it, once per id.
 */
export interface ChaseArrival {
  /** Rises once per arrival, so the painter starts each arrival exactly once. */
  id: number;
  /** The arrival mood. */
  mood: ArrivalMood;
  /** How long the mood has been held when the signal lands, in ms. */
  moodAgeMs: number;
  /** True for a dead end: the glitch variant, no hop, no ring. */
  fail: boolean;
  /** The tier's look brightness, 0 to 1.5, for the flash and the burst speed. */
  bright: number;
  /** The tier colour as "r,g,b". */
  rgb: string;
  /** The reference's tier index (slop 1 to frontier 5); the ring needs 3 or more. */
  tierIdx: number;
}

/** The chase scene's per-frame state. Plain numbers, bounded by the caller. */
export interface ChaseFrameState {
  /** Distance travelled along the route, in world units. */
  s: number;
  /** How far the route is lit, in world units: the build front. */
  built: number;
  /** Whether the glowing signal head is showing. */
  headOn: boolean;
  /** Speed as a fraction of the cruise speed, 0 to 1, for the streak length. */
  vNorm: number;
  /**
   * The arrival kick, set on the frame whose step lands the signal (t = 0) and cleared when
   * the view pulls out. The painter starts the arrival effects once per id (D-086 step 2).
   */
  arrive?: ChaseArrival;
  /**
   * The pull-out blend (P1-103): 1 sits on the arrival pose, 0 on the pull-back's rest
   * framing. Absent means 1. The painter blends its camera along it only when motion is
   * wanted: reduced motion and the low quality keep the plain opacity fade.
   */
  blend?: number;
}

export type TunnelFailureReason =
  | "no-webgl"
  | "shader-compile"
  | "shader-link"
  | "context-lost"
  | "draw-error";

export interface TunnelFailure {
  reason: TunnelFailureReason;
  message: string;
}

export interface TunnelOptions {
  quality?: TunnelQuality;
  /** Defaults to the prefers-reduced-motion media query when there is one. */
  reducedMotion?: boolean;
  /** Called at most once, for a WebGL failure. Never throws into the tunnel. */
  onFailure?: (failure: TunnelFailure) => void;
  /** Real clock in milliseconds. Defaults to performance.now. */
  now?: () => number;
  /**
   * Makes a spare canvas. A canvas that once held a WebGL context cannot give
   * out a 2D one, so the 2D fallback needs a fresh canvas. Defaults to
   * document.createElement when a document exists.
   */
  createCanvas?: () => TunnelCanvas | null;
  /** Expose the frame-time percentiles on `debug`. Dev only. */
  debug?: boolean;
  /** Tuning for the resolution scaler. Defaults are the shipped values. */
  scaler?: Partial<ScalerConfig>;
}

export interface ScalerConfig {
  min: number;
  max: number;
  slowMs: number;
  fastMs: number;
  dropAfterMs: number;
  recoverAfterMs: number;
  dropStep: number;
  recoverStep: number;
}

export interface FramePercentiles {
  p50: number;
  p95: number;
  p99: number;
  /** How many frames the numbers cover, up to 300. */
  frames: number;
  /** Current shader resolution scale. */
  scale: number;
}

export interface Tunnel {
  readonly kind: TunnelKind;
  /** The canvas currently showing the tunnel. It changes if a 2D fallback needed a fresh one. */
  readonly canvas: TunnelCanvas;
  setLook(look: Partial<TunnelLook>): void;
  /** The face of the traveller at the vanishing point. Empty draws a plain green body. */
  setFace(cells: readonly FaceCell[], span?: number): void;
  /**
   * Gives the Follow the signal scene its route and look for the batches that pass
   * `chase` in their state. Null clears it. Optional: a warp-only tunnel ignores it.
   */
  setChase?(setup: ChaseSetup | null): void;
  draw(state: TunnelState): void;
  resize(width: number, height: number, dpr: number): void;
  setQuality(quality: TunnelQuality): void;
  dispose(): void;
  /** Dev only: undefined unless `debug` was set. */
  readonly debug: (() => FramePercentiles) | undefined;
}

export const DEFAULT_LOOK: TunnelLook = {
  stretch: 0.28,
  contrast: 0.88,
  brightness: 0.62,
  flare: 0,
  shake: 0.12,
  streaks: 32,
  color: [0.24, 1, 0.48],
};

export const MAX_CSS_SIZE = 4096;
export const MAX_BACKING_SIZE = 4096;
export const MAX_DPR = 3;
export const MAX_STREAKS = 96;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** A finite number inside [lo, hi], or the fallback when `v` is not a usable number. */
export function bound(
  v: unknown,
  lo: number,
  hi: number,
  fallback: number,
): number {
  return typeof v === "number" && Number.isFinite(v)
    ? clamp(v, lo, hi)
    : fallback;
}

/** Writes the bounded fields of `patch` into `target`. Bad values keep the old one. No allocation. */
export function applyLook(
  target: TunnelLook & { color: [number, number, number] },
  patch: Partial<TunnelLook>,
): void {
  if (patch === null || typeof patch !== "object") return;
  target.stretch = bound(patch.stretch, 0, 2, target.stretch);
  target.contrast = bound(patch.contrast, 0, 1, target.contrast);
  target.brightness = bound(patch.brightness, 0, 1.5, target.brightness);
  target.flare = bound(patch.flare, 0, 1, target.flare);
  target.shake = bound(patch.shake, 0, 1, target.shake);
  target.streaks = Math.round(
    bound(patch.streaks, 0, MAX_STREAKS, target.streaks),
  );
  const c = patch.color;
  if (c && typeof c === "object" && c.length >= 3) {
    target.color[0] = bound(c[0], 0, 1, target.color[0]);
    target.color[1] = bound(c[1], 0, 1, target.color[1]);
    target.color[2] = bound(c[2], 0, 1, target.color[2]);
  }
}

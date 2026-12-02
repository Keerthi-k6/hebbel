import type { NetworkTopology } from "@hebbel/contracts";

/** Pure layout and projection maths, so orientation is testable without a canvas. */

export type Orientation = "auto" | "portrait" | "landscape";

export function isPortrait(
  orientation: Orientation,
  width: number,
  height: number,
): boolean {
  if (orientation === "portrait") return true;
  if (orientation === "landscape") return false;
  return width / height < 0.95;
}

const LAYER_PHASE = [0.3, 0.9, 0.2, 0.7, 0.1];

/** Position along the growth axis: about -1 for the input layer, 0.8 for a five-layer output. */
export function layerU(layerCount: number, layer: number): number {
  return layerCount <= 1 ? 0 : -1 + (1.8 * layer) / (layerCount - 1);
}

/** How far the mascot sits past the last layer, in u (v8: MASCOT_U 1.25, last layer 0.8). */
export const MASCOT_GAP_U = 0.45;

export function mascotU(layerCount: number): number {
  return layerU(layerCount, layerCount - 1) + MASCOT_GAP_U;
}

export function layerRadius(size: number): number {
  return 0.42 + 0.53 * Math.min(1, size / 10);
}

export function neuronAngle(
  layer: number,
  index: number,
  size: number,
): number {
  return (
    (LAYER_PHASE[layer % LAYER_PHASE.length] ?? 0) + (6.2832 * index) / size
  );
}

export type Vec3 = readonly [number, number, number];

export interface Insets {
  top: number;
  bottom: number;
}

/** Reads a CSS length such as "64px" or "64". Anything else is 0, so a bad value never breaks the scene. */
export function parseInset(raw: string | null | undefined): number {
  if (typeof raw !== "string") return 0;
  const m = /^\s*(-?\d+(?:\.\d+)?)(?:px)?\s*$/.exec(raw);
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Keeps a free area of at least 40 percent of the height (and 120 px) so the picture never
 * collapses. When the panels eat more than that, the top inset absorbs the clamp first and the
 * bottom keeps its true size while any top is left (P2-30): the dock is opaque content the
 * picture must clear, so shrinking the bottom inset would fit the network under the result
 * sheet. Only a host smaller than its panels may shrink the bottom, so the floor still holds.
 */
export function clampInsets(
  top: number,
  bottom: number,
  height: number,
): Insets {
  const t = Math.max(0, top);
  const b = Math.max(0, bottom);
  const keep = Math.min(height, Math.max(120, height * 0.4));
  const room = Math.max(0, height - keep);
  if (t + b > room) {
    const absorbed = Math.max(0, room - b);
    return { top: absorbed, bottom: Math.min(b, room - absorbed) };
  }
  return { top: t, bottom: b };
}

/** Everything the projection needs: where the picture sits, how big a unit is, and the view. */
export interface Frame {
  cx: number;
  cy: number;
  /** Pixels per unit along the growth axis. */
  along: number;
  /** Pixels per unit across it. */
  across: number;
  depth: number;
  focal: number;
  portrait: boolean;
  /** How far the growth axis is stretched past the design: 1 to the stretch limit. */
  stretch: number;
}

/** The view turns by at most this much (idle sway plus a finger drag). Only the idle part is fitted. */
export const MAX_YAW = 0.78;
export const MAX_PITCH = 0.36;
const PITCH_AT_MAX_YAW = 0.12;

/** The view can reach less pitch the further it is turned, so the corners of the range stay inside the fit. */
export function limitView(
  yaw: number,
  pitch: number,
): { yaw: number; pitch: number } {
  const y = Math.max(-MAX_YAW, Math.min(MAX_YAW, yaw));
  const room =
    MAX_PITCH - ((MAX_PITCH - PITCH_AT_MAX_YAW) * Math.abs(y)) / MAX_YAW;
  return { yaw: y, pitch: Math.max(-room, Math.min(room, pitch)) };
}

/** u runs along the growth axis (down in portrait, right in landscape). Centred on the frame. */
export function worldPos(
  u: number,
  l1: number,
  l2: number,
  frame: Frame,
): Vec3 {
  const a = (u - U_MID) * frame.along;
  const b = l1 * frame.across;
  const c = l2 * frame.depth;
  return frame.portrait ? [b, a, c] : [a, b, c];
}

const U_FIRST = -1;
/** Middle of the first layer and the mascot for a five-layer network. */
const U_MID = (U_FIRST + 1.25) / 2;

export interface Projected {
  x: number;
  y: number;
  s: number; // perspective scale
}

export function project(
  p: Vec3,
  frame: Pick<Frame, "cx" | "cy" | "focal">,
  yaw: number,
  pitch: number,
): Projected {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const x = p[0] * cy + p[2] * sy;
  let z = -p[0] * sy + p[2] * cy;
  const y = p[1] * cp - z * sp;
  z = p[1] * sp + z * cp;
  const s = frame.focal / Math.max(40, frame.focal + z);
  return { x: frame.cx + x * s, y: frame.cy + y * s, s };
}

/** Size of one mascot cell in pixels. It follows the free height so a short screen keeps its picture. */
export function mascotCellSize(
  width: number,
  height: number,
  insets: Insets,
): number {
  const freeH = Math.max(0, height - insets.top - insets.bottom);
  return Math.max(3.5, Math.min(9, Math.min(width, freeH * 0.75) / 46));
}

/** How much bigger the overview mascot is drawn than its base cell, so the face reads. Estimates, the owner tunes them. The landscape boost keeps the sprite at 56 CSS px or more on a short laptop window (D-059b 3). */
export const MASCOT_BOOST_PORTRAIT = 1.7;
export const MASCOT_BOOST_LANDSCAPE = 1.3;

/** The boost for this orientation, easing back to 1 as `intoTunnel` goes from 0 to 1. */
export function mascotBoost(portrait: boolean, intoTunnel = 0): number {
  const extra = (portrait ? MASCOT_BOOST_PORTRAIT : MASCOT_BOOST_LANDSCAPE) - 1;
  return 1 + extra * (1 - Math.max(0, Math.min(1, intoTunnel)));
}

/** Room for the frontier stage scale (1.22), the squash on landing and the swell of the evolution hop. */
const MASCOT_ROOM = 1.4;

/** Half the mascot's biggest drawn size: 4.5 cells, the frontier stage scale and room to hop. */
export function mascotHalfExtent(cell: number, boost = 1): number {
  return 4.5 * cell * boost * MASCOT_ROOM;
}

/** Half the mascot's drawn size at rest: 4.5 cells and the boost, no hop room. */
export function mascotRestExtent(cell: number, boost = 1): number {
  return 4.5 * cell * boost;
}

export interface FitInput {
  width: number;
  height: number;
  insets: Insets;
  portrait: boolean;
  /**
   * Half the mascot's drawn size in pixels, at its biggest (hop room included). Reserved at the rest
   * view; the sway views reserve `mascotRest`, so a brief hop at a sway extreme may near the edge.
   */
  mascotHalf: number;
  /**
   * Half the mascot's drawn size at rest, hop room left out. The picture is centred on this box, so
   * the idle head-room does not push it off centre, and the sway reserves it (P1-70). Defaults to
   * `mascotHalf`.
   */
  mascotRest?: number;
  /** Half the size of a node with its glow, in pixels. */
  nodeMargin: number;
}

export interface FreeArea {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export function freeArea(i: FitInput): FreeArea {
  const pad = 4;
  return {
    x0: pad,
    x1: Math.max(pad + 40, i.width - pad),
    y0: i.insets.top,
    y1: Math.max(i.insets.top + 40, i.height - i.insets.bottom),
  };
}

/** The idle sway the fit allows for (rad). A finger drag may go further while held and eases back. Estimates. */
export const IDLE_YAW = 0.12;
export const IDLE_PITCH = 0.05;

/** Most the layer spacing may stretch past the design to use a tall phone (estimates, D-051 follow-up). */
export const STRETCH_PORTRAIT = 1.35;
export const STRETCH_LANDSCAPE = 1.15;

/**
 * The design: along-axis pixels per across-axis pixel at no stretch. With the node and mascot margins
 * this gives the v8 overview box, about 1.2 wide to 1 tall in landscape (turned in portrait). Estimate.
 */
export const ALONG_RATIO = 1.0;

/** Smallest on-screen radius of a node, in pixels (estimates). */
export const MIN_RADIUS_HIDDEN = 3.5;
export const MIN_RADIUS_INPUT = 5;

/** The node's drawn radius: the v7 size (6 for an input, 3.6 for a hidden node) with a floor. */
export function nodeRadius(
  layer: number,
  unit: number,
  scale: number,
  act = 0,
): number {
  const base = (layer === 0 ? 6 : 3.6) * unit * scale * (1 + 0.5 * act);
  return Math.max(layer === 0 ? MIN_RADIUS_INPUT : MIN_RADIUS_HIDDEN, base);
}

/** How long a change of insets takes to settle (estimate). */
export const INSET_EASE_MS = 250;

/** Ease-out cubic: 0 at 0, 1 at 1, clamped outside. */
export function easeOutCubic(k: number): number {
  const x = Number.isFinite(k) ? Math.max(0, Math.min(1, k)) : 1;
  return 1 - (1 - x) ** 3;
}

/** The insets part way from one to the next, `k` being elapsed time over INSET_EASE_MS. */
export function easeInsets(from: Insets, to: Insets, k: number): Insets {
  const e = easeOutCubic(k);
  return {
    top: from.top + (to.top - from.top) * e,
    bottom: from.bottom + (to.bottom - from.bottom) * e,
  };
}

/** Rest plus the corners of the idle sway. */
const VIEWS: readonly (readonly [number, number])[] = [
  [0, 0],
  [IDLE_YAW, IDLE_PITCH],
  [IDLE_YAW, -IDLE_PITCH],
  [-IDLE_YAW, IDLE_PITCH],
  [-IDLE_YAW, -IDLE_PITCH],
];
const RING = 12;

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * The box the fit must keep clear of the interface: everything drawn at rest with the mascot's hop
 * room, and across the idle sway with the mascot at its drawn size. The hop is a brief transient
 * (the evolution celebration), so reserving it at the sway corners as well would cap the uniform
 * scale below the fill the free area can hold (P1-70); a hop at a sway extreme may therefore near
 * the edge for a moment.
 */
export function measure(frame: Frame, i: FitInput): Box {
  return sweepBox(frame, i, i.mascotHalf, i.mascotRest ?? i.mascotHalf, VIEWS);
}

/** The box of the picture at rest, with the mascot at its drawn size and no hop room. */
export function restBox(frame: Frame, i: FitInput): Box {
  const rest = i.mascotRest ?? i.mascotHalf;
  return sweepBox(frame, i, rest, rest, [[0, 0]]);
}

function sweepBox(
  frame: Frame,
  i: FitInput,
  restMascot: number,
  swayMascot: number,
  views: readonly (readonly [number, number])[],
): Box {
  const box: Box = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
  const grow = (p: Projected, m: number) => {
    box.x0 = Math.min(box.x0, p.x - m);
    box.x1 = Math.max(box.x1, p.x + m);
    box.y0 = Math.min(box.y0, p.y - m);
    box.y1 = Math.max(box.y1, p.y + m);
  };
  for (const [yaw, pitch] of views) {
    const mascotHalf = yaw === 0 && pitch === 0 ? restMascot : swayMascot;
    for (let k = 0; k < 5; k++) {
      const u = layerU(5, k);
      for (let r = 0; r < RING; r++) {
        const a = (6.2832 * r) / RING;
        const p = project(
          worldPos(u, Math.cos(a) * 0.95, Math.sin(a) * 0.95, frame),
          frame,
          yaw,
          pitch,
        );
        grow(p, i.nodeMargin * p.s);
      }
    }
    const m = project(worldPos(mascotU(5), 0, 0, frame), frame, yaw, pitch);
    grow(m, mascotHalf * m.s);
  }
  return box;
}

/**
 * Sizes the picture to the free area between the status bar and the dock. The design keeps its
 * proportions: it is scaled uniformly to fit and centred, and extra width is left as space. Only the
 * growth axis may stretch, up to a limit, to use a tall phone. The uniform scale itself is never
 * capped below the fill: it grows until the limiting side of the reserved box is filled, and the
 * stretch caps bind only the along-axis spacing (P1-70). Fitted at rest plus the idle sway.
 */
export function computeFrame(i: FitInput): Frame {
  const free = freeArea(i);
  const fw = free.x1 - free.x0;
  const fh = free.y1 - free.y0;
  const short = Math.min(i.width, i.height);
  const frame: Frame = {
    cx: (free.x0 + free.x1) / 2,
    cy: (free.y0 + free.y1) / 2,
    along: 0,
    across: 0,
    depth: 0,
    focal: Math.max(360, short * 1.15),
    portrait: i.portrait,
    stretch: 1,
  };
  const set = (across: number, stretch: number) => {
    frame.across = across;
    frame.stretch = stretch;
    frame.along = across * ALONG_RATIO * stretch;
    frame.depth = across * 0.55;
  };
  // Centre on the picture at rest, so the mascot's hop head-room does not push it off centre.
  const centreOnRest = (): void => {
    const b = restBox(frame, i);
    frame.cx += (free.x0 + free.x1) / 2 - (b.x0 + b.x1) / 2;
    frame.cy += (free.y0 + free.y1) / 2 - (b.y0 + b.y1) / 2;
  };
  const fits = (across: number, stretch: number, slack = 1): boolean => {
    set(across, stretch);
    centreOnRest();
    // Positional: the box must sit inside the free area, not just be small enough.
    const gx = (slack - 1) * fw;
    const gy = (slack - 1) * fh;
    const b = measure(frame, i);
    return (
      b.x0 >= free.x0 - gx &&
      b.x1 <= free.x1 + gx &&
      b.y0 >= free.y0 - gy &&
      b.y1 <= free.y1 + gy
    );
  };
  // Largest uniform scale that fits.
  let lo = 4;
  let hi = Math.max(fw, fh) * 2;
  for (let n = 0; n < 22; n++) {
    const mid = (lo + hi) / 2;
    if (fits(mid, 1)) lo = mid;
    else hi = mid;
  }
  // Then stretch along the growth axis while it still fits. A little slack here, because a longer
  // axis nudges the perspective across; the scale is settled again below.
  const maxStretch = i.portrait ? STRETCH_PORTRAIT : STRETCH_LANDSCAPE;
  let k = 1;
  if (fits(lo, maxStretch, 1.03)) k = maxStretch;
  else {
    let a = 1;
    let z = maxStretch;
    for (let n = 0; n < 14; n++) {
      const mid = (a + z) / 2;
      if (fits(lo, mid, 1.03)) a = mid;
      else z = mid;
    }
    k = a;
  }
  // Finally the largest scale at that stretch, searched over the whole range: the stretch cap binds
  // only the along-axis spacing, never the uniform scale (P1-70).
  let a2 = 4;
  let z2 = Math.max(fw, fh) * 2;
  for (let n = 0; n < 22; n++) {
    const mid = (a2 + z2) / 2;
    if (fits(mid, k)) a2 = mid;
    else z2 = mid;
  }
  lo = a2;
  set(lo, k);
  centreOnRest();
  return frame;
}

export function checkTopology(topology: NetworkTopology): void {
  if (topology.layers.length < 2 || topology.layers.some((n) => !(n >= 1))) {
    throw new RangeError(
      "topology needs at least two layers of one neuron or more",
    );
  }
}

export function neuronCount(topology: NetworkTopology): number {
  return topology.layers.reduce((s, n) => s + n, 0);
}

export function edgeCount(topology: NetworkTopology): number {
  let total = 0;
  for (let i = 1; i < topology.layers.length; i++) {
    total += (topology.layers[i - 1] ?? 0) * (topology.layers[i] ?? 0);
  }
  return total;
}

/** How much of the gap between the output layer and the mascot the mascot may cover, so the links show. Estimate. */
export const MASCOT_GAP_SHARE = 0.65;

/**
 * The biggest base cell for the mascot, given the gap between layers in pixels and the boost in
 * force: the sprite is 9 cells tall, so half of it must stay within its share of the gap.
 */
export function mascotCellCap(gap: number, boost: number): number {
  if (!(gap > 0) || !(boost > 0)) return 3.5;
  return Math.max(3.5, (MASCOT_GAP_SHARE * gap) / (4.5 * boost));
}

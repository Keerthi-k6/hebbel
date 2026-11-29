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

export function mascotU(layerCount: number): number {
  return layerU(layerCount, layerCount - 1) + 0.45;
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

/** Keeps a free area of at least 40 percent of the height (and 120 px) so the picture never collapses. */
export function clampInsets(
  top: number,
  bottom: number,
  height: number,
): Insets {
  let t = Math.max(0, top);
  let b = Math.max(0, bottom);
  const keep = Math.min(height, Math.max(120, height * 0.4));
  const room = Math.max(0, height - keep);
  if (t + b > room) {
    const k = t + b > 0 ? room / (t + b) : 0;
    t *= k;
    b *= k;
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
}

/** The view turns by at most this much (idle sway plus a finger drag). The fit holds across it. */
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
const U_SPAN = 1.25 - U_FIRST;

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

/** How much bigger the overview mascot is drawn than its base cell, so the face reads. Estimates, the owner tunes them. */
export const MASCOT_BOOST_PORTRAIT = 1.7;
export const MASCOT_BOOST_LANDSCAPE = 1.15;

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

export interface FitInput {
  width: number;
  height: number;
  insets: Insets;
  portrait: boolean;
  /** Half the mascot's drawn size in pixels, at its biggest. */
  mascotHalf: number;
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

/** The corners of the range limitView allows, plus the middle of each side. */
const VIEWS: readonly (readonly [number, number])[] = [
  [0, 0],
  [MAX_YAW, PITCH_AT_MAX_YAW],
  [MAX_YAW, -PITCH_AT_MAX_YAW],
  [-MAX_YAW, PITCH_AT_MAX_YAW],
  [-MAX_YAW, -PITCH_AT_MAX_YAW],
  [0, MAX_PITCH],
  [0, -MAX_PITCH],
  [MAX_YAW / 2, (MAX_PITCH + PITCH_AT_MAX_YAW) / 2],
  [MAX_YAW / 2, -(MAX_PITCH + PITCH_AT_MAX_YAW) / 2],
  [-MAX_YAW / 2, (MAX_PITCH + PITCH_AT_MAX_YAW) / 2],
  [-MAX_YAW / 2, -(MAX_PITCH + PITCH_AT_MAX_YAW) / 2],
];
const RING = 12;

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** The box of everything drawn, over the full range the view can turn. */
export function measure(frame: Frame, i: FitInput): Box {
  const box: Box = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
  const grow = (p: Projected, m: number) => {
    box.x0 = Math.min(box.x0, p.x - m);
    box.x1 = Math.max(box.x1, p.x + m);
    box.y0 = Math.min(box.y0, p.y - m);
    box.y1 = Math.max(box.y1, p.y + m);
  };
  for (const [yaw, pitch] of VIEWS) {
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
    grow(m, i.mascotHalf * m.s);
  }
  return box;
}

/**
 * Sizes the picture to the free area between the status bar and the dock, so a phone's tall screen
 * is used. Solved by measuring the projected extremes and adjusting until the box fits, then
 * shrinking a little more if it still overflows. The result holds across the whole view turn.
 */
export function computeFrame(i: FitInput): Frame {
  const free = freeArea(i);
  const fw = free.x1 - free.x0;
  const fh = free.y1 - free.y0;
  const short = Math.min(i.width, i.height);
  const frame: Frame = {
    cx: (free.x0 + free.x1) / 2,
    cy: (free.y0 + free.y1) / 2,
    along: (i.portrait ? fh : fw) / U_SPAN,
    across: (i.portrait ? fw : fh) / 2.2,
    depth: 0,
    focal: Math.max(360, short * 1.15),
    portrait: i.portrait,
  };
  frame.depth = frame.across * 0.55;
  const acrossMin = frame.across * 0.25;
  const limit = (v: number, lo: number, hi: number) =>
    Math.max(lo, Math.min(hi, v));
  for (let n = 0; n < 14; n++) {
    const b = measure(frame, i);
    const bw = Math.max(1, b.x1 - b.x0);
    const bh = Math.max(1, b.y1 - b.y0);
    const sx = fw / bw;
    const sy = fh / bh;
    const sAlong = i.portrait ? sy : sx;
    const sAcross = i.portrait ? sx : sy;
    frame.along *= limit(sAlong, 0.7, 1.4) ** 0.85;
    frame.across = Math.max(
      acrossMin,
      frame.across * limit(sAcross, 0.7, 1.4) ** 0.85,
    );
    frame.depth = frame.across * 0.55;
    frame.cx += (free.x0 + free.x1) / 2 - (b.x0 + b.x1) / 2;
    frame.cy += (free.y0 + free.y1) / 2 - (b.y0 + b.y1) / 2;
  }
  for (let n = 0; n < 60; n++) {
    const b = measure(frame, i);
    if (
      b.x0 >= free.x0 - 0.5 &&
      b.x1 <= free.x1 + 0.5 &&
      b.y0 >= free.y0 - 0.5 &&
      b.y1 <= free.y1 + 0.5
    )
      break;
    frame.along *= 0.985;
    frame.across = Math.max(acrossMin, frame.across * 0.985);
    frame.depth = frame.across * 0.55;
    frame.cx += (free.x0 + free.x1) / 2 - (b.x0 + b.x1) / 2;
    frame.cy += (free.y0 + free.y1) / 2 - (b.y0 + b.y1) / 2;
  }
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

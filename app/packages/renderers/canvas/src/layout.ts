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

/** u runs along the growth axis (down in portrait, right in landscape). */
export function worldPos(
  u: number,
  l1: number,
  l2: number,
  width: number,
  height: number,
  portrait: boolean,
): Vec3 {
  const avail = portrait ? Math.max(200, height - 230) : width;
  const along = portrait ? avail * 0.4 : width * 0.34;
  const across = portrait ? width * 0.3 : Math.max(120, height - 230) * 0.4;
  const depth = Math.min(width, height) * 0.26;
  const a = u * along;
  const b = l1 * across;
  const c = l2 * depth;
  return portrait ? [b, a, c] : [a, b, c];
}

export interface Projected {
  x: number;
  y: number;
  s: number; // perspective scale
}

export function project(
  p: Vec3,
  width: number,
  height: number,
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
  const s = 460 / (460 + z);
  return { x: width / 2 + x * s, y: height / 2 + y * s, s };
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

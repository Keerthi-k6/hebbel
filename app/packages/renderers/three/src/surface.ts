import type { TierId } from "@hebbel/contracts";
import type { BoardPlan } from "../../canvas/src/background";
import type { Cell } from "../../canvas/src/mascot";

/** Colours are either "r,g,b" (0..255) or "#rrggbb". */
export type Colour = string;

/** Flat marks drawn as a billboard on an input or dead neuron. */
export type MarkKind =
  | "cross"
  | "square"
  | "ring"
  | "chip"
  | "diamond"
  | "bolt";

/** Which mark each tier wears, matching the canvas core shapes. */
export const CORE_MARK: Record<TierId, MarkKind> = {
  hall: "cross",
  slop: "square",
  baseline: "ring",
  fine: "chip",
  emergent: "diamond",
  frontier: "bolt",
};

/** Reads a colour string as 0..255 channels. Junk becomes white; channels are clamped. */
export function parseColour(colour: Colour): [number, number, number] {
  if (colour.startsWith("#")) {
    const v = Number.parseInt(colour.slice(1), 16);
    if (!Number.isFinite(v)) return [255, 255, 255];
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  const [r = 255, g = 255, b = 255] = colour
    .split(",")
    .map((p) => Math.max(0, Math.min(255, Number.parseInt(p, 10) || 0)));
  return [r, g, b];
}

/**
 * The 3D scene the renderer drives. World units are the canvas layout's pixels, centred on
 * the middle of the view, with y pointing down and z towards the viewer. The scene logic
 * never touches three.js; it can be tested with a recording fake.
 * Calls between begin() and end() make one frame.
 */
export interface Surface {
  resize(width: number, height: number, dpr: number): void;
  /** The motherboard at the back of the case. Rebuilt on resize, not per frame. */
  setBoard(plan: BoardPlan, width: number, height: number): void;
  /** High turns bloom on, low turns post-processing off. */
  setQuality(quality: "high" | "low"): void;
  /** Sway (yaw, pitch in radians) is added to the player's drag. Shake is in world units. */
  begin(shakeX: number, shakeY: number, yaw: number, pitch: number): void;
  /** One additive line segment: a connection. Brightness comes from alpha. */
  edge(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    colour: Colour,
    alpha: number,
  ): void;
  /** A neuron body: a sphere. */
  node(
    x: number,
    y: number,
    z: number,
    r: number,
    colour: Colour,
    alpha: number,
  ): void;
  /** A soft round light, additive. */
  glow(
    x: number,
    y: number,
    z: number,
    size: number,
    colour: Colour,
    alpha: number,
  ): void;
  /** A small hard-edged light, additive. */
  dot(
    x: number,
    y: number,
    z: number,
    r: number,
    colour: Colour,
    alpha: number,
  ): void;
  ring(
    x: number,
    y: number,
    z: number,
    r: number,
    colour: Colour,
    alpha: number,
  ): void;
  mark(
    kind: MarkKind,
    x: number,
    y: number,
    z: number,
    r: number,
    colour: Colour,
    alpha: number,
  ): void;
  /** The pixel mascot as a sprite with nearest-neighbour filtering. `key` changes when the cells do. */
  mascot(
    key: string,
    cells: readonly Cell[],
    x: number,
    y: number,
    z: number,
    size: number,
  ): void;
  text(
    str: string,
    x: number,
    y: number,
    z: number,
    colour: Colour,
    alpha: number,
  ): void;
  end(): void;
  snapshot(): Promise<Blob>;
  destroy(): void;
}

export type SurfaceFactory = (
  host: HTMLElement,
  size: { width: number; height: number; dpr: number },
) => Promise<Surface>;

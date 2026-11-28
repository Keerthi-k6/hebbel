import type { BoardPlan } from "../../canvas/src/background";

/** Colours are either "r,g,b" (0..255) or "#rrggbb". */
export type Colour = string;

export function toHex(colour: Colour): number {
  if (colour.startsWith("#")) {
    const v = Number.parseInt(colour.slice(1), 16);
    return Number.isFinite(v) ? v : 0xffffff;
  }
  const [r = 255, g = 255, b = 255] = colour
    .split(",")
    .map((p) => Math.max(0, Math.min(255, Number.parseInt(p, 10) || 0)));
  return (r << 16) | (g << 8) | b;
}

/**
 * The drawing surface the scene renders to. The scene logic never touches PixiJS directly,
 * so it can be tested with a recording fake and swapped without changing behaviour.
 * Calls between begin() and end() make one frame.
 */
export interface Gfx {
  resize(width: number, height: number, dpr: number): void;
  /** Static circuit board backdrop. Rebuilt on resize, not per frame. */
  setBoard(plan: BoardPlan, width: number, height: number): void;
  begin(shakeX: number, shakeY: number): void;
  /** Additive layer (glow, light) draws under the normal layer. */
  line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    width: number,
    colour: Colour,
    alpha: number,
    additive: boolean,
    dashed?: boolean,
  ): void;
  disc(
    x: number,
    y: number,
    r: number,
    colour: Colour,
    alpha: number,
    additive: boolean,
  ): void;
  ring(
    x: number,
    y: number,
    r: number,
    width: number,
    colour: Colour,
    alpha: number,
    additive: boolean,
  ): void;
  rect(
    x: number,
    y: number,
    w: number,
    h: number,
    colour: Colour,
    alpha: number,
    additive: boolean,
  ): void;
  poly(points: number[], colour: Colour, alpha: number): void;
  /** A soft round light, additive. */
  glow(x: number, y: number, size: number, colour: Colour, alpha: number): void;
  text(str: string, x: number, y: number, colour: Colour, alpha: number): void;
  end(): void;
  snapshot(): Promise<Blob>;
  destroy(): void;
}

export type GfxFactory = (
  host: HTMLElement,
  size: { width: number; height: number; dpr: number },
) => Promise<Gfx>;

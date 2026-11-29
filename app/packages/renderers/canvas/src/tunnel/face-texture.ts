import { DEFAULT_FACE_SPAN, type FaceCell } from "./types";

/** The traveller's face texture is a 9 by 9 mascot grid at ten pixels a cell. */
export const FACE_GRID = 9;
export const FACE_SCALE = 10;
export const FACE_SIZE = FACE_GRID * FACE_SCALE;
/** The face grid spans 1 to 6 traveller half-sizes each way. A bad value falls back to the default. */
export function boundSpan(span: unknown): number {
  return typeof span === "number" && Number.isFinite(span)
    ? Math.min(6, Math.max(1, span))
    : DEFAULT_FACE_SPAN;
}

/** Reads `#rrggbb`. Anything else is treated as black, never thrown on. */
export function parseHex(fill: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(fill);
  if (!m?.[1]) return [0, 0, 0];
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Paints the face rectangles into a byte array (row 0 is the top of the face, alpha 0 is empty).
 * Later cells paint over earlier ones, as the mascot does. Cells outside the grid are clipped.
 */
export function buildFaceTexture(cells: readonly FaceCell[]): Uint8Array {
  const px = new Uint8Array(FACE_SIZE * FACE_SIZE * 4);
  for (const c of cells) {
    if (![c.x, c.y, c.w, c.h].every(Number.isFinite)) continue;
    const [r, g, b] = parseHex(c.fill);
    const x0 = Math.max(0, Math.round(c.x * FACE_SCALE));
    const y0 = Math.max(0, Math.round(c.y * FACE_SCALE));
    const x1 = Math.min(FACE_SIZE, Math.round((c.x + c.w) * FACE_SCALE));
    const y1 = Math.min(FACE_SIZE, Math.round((c.y + c.h) * FACE_SCALE));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * FACE_SIZE + x) * 4;
        px[i] = r;
        px[i + 1] = g;
        px[i + 2] = b;
        px[i + 3] = 255;
      }
    }
  }
  return px;
}

/** What the traveller shows until it is given a face: a plain green body. */
export const PLAIN_FACE: readonly FaceCell[] = [
  { x: 3, y: 3, w: 3, h: 3, fill: "#3dff7a" },
];

import type { MascotMood, MascotVisual } from "@hebbel/contracts";

/** One filled rectangle on the 9 by 9 mascot grid. */
export interface Cell {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}

export const STAGE_NAMES = [
  "init",
  "tiny",
  "small",
  "large",
  "frontier",
] as const;

/** The pixel mascot as rectangles on a 9 by 9 grid, ported from the v7 demo. */
export function mascotCells(
  stage: MascotVisual["stage"],
  mood: MascotMood,
): Cell[] {
  let G = "#3dff7a";
  let L = "#8dffb4";
  let D = "#1fbf57";
  const K = "#07100b";
  const GOLD = "#ffe9a0";
  const TEAR = "#4de2ff";
  const out: Cell[] = [];
  if (mood === "sleep" || mood === "sad") {
    G = "#2f8f5b";
    L = "#3fae72";
    D = "#226b44";
  }
  const R = (x: number, y: number, w: number, h: number, fill: string) => {
    out.push({ x, y, w, h, fill });
  };
  if (stage === 0) {
    R(4, 4, 1, 1, G);
    return out;
  }
  let x0: number;
  let y0: number;
  let x1: number;
  let y1: number;
  let skip: (a: number, b: number) => boolean = () => false;
  if (stage === 1) {
    [x0, y0, x1, y1] = [3, 3, 5, 5];
  } else if (stage === 2) {
    [x0, y0, x1, y1] = [2, 2, 6, 6];
    skip = (a, b) => (a === 2 || a === 6) && (b === 2 || b === 6);
  } else {
    [x0, y0, x1, y1] = [1, 1, 7, 7];
    skip = (a, b) => (a === 1 || a === 7) && (b === 1 || b === 7);
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!skip(x, y)) R(x, y, 1, 1, y === y0 ? L : y === y1 ? D : G);
    }
  }
  if (mood === "sleep" || stage === 1) {
    const ey = stage === 1 ? 4.6 : stage === 2 ? 3.6 : 4.1;
    R(3, ey, 1, 0.3, K);
    R(5, ey, 1, 0.3, K);
  } else if (stage === 2) {
    R(3, 3, 1, 1, K);
    R(5, 3, 1, 1, K);
    if (mood === "sad") {
      R(3, 4.1, 0.5, 0.7, TEAR);
      R(3.5, 5.2, 2, 0.3, K);
    }
  } else {
    R(3, 3, 1, 2, K);
    R(5, 3, 1, 2, K);
    if (mood === "sad") {
      R(3, 5.6, 1, 0.3, K);
      R(4, 5.3, 1, 0.3, K);
      R(5, 5.6, 1, 0.3, K);
      R(2.2, 4.3, 0.5, 0.9, TEAR);
    } else if (mood === "meh") {
      R(3, 5.5, 3, 0.3, K);
    } else {
      R(3, 5.3, 1, 0.3, K);
      R(4, 5.6, 1, 0.3, K);
      R(5, 5.3, 1, 0.3, K);
      if (mood === "happy") {
        R(2, 5, 0.6, 0.3, K);
        R(6.4, 5, 0.6, 0.3, K);
      }
    }
  }
  if (stage === 3) R(4, 0, 1, 1, G);
  if (stage === 4) {
    R(2, 0, 1, 1, GOLD);
    R(4, 0, 1, 1, GOLD);
    R(6, 0, 1, 1, GOLD);
  }
  return out;
}

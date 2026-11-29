/**
 * The card mascot. Its mood type belongs to the interface and is separate from the renderer
 * contract's mascot mood (D-038). Faces are ported from the v8 prototype.
 */
export const MASCOT_MOODS = [
  "idle",
  "listening",
  "thinking",
  "happy",
  "smug",
  "meh",
  "dizzy",
  "sad",
  "dim",
  "sleep",
] as const;
export type MascotMood = (typeof MASCOT_MOODS)[number];
export type MascotStage = 0 | 1 | 2 | 3 | 4;
export type MascotBlink = "half" | "shut";

type Cell = readonly [x: number, y: number, w: number, h: number, fill: string];

/** Pixel mascot cells. Stage: init, tiny, small, large, frontier. */
export function mascotCells(
  stage: MascotStage,
  mood: MascotMood,
  blink?: MascotBlink,
  strong = false,
): Cell[] {
  let G = "#3dff7a";
  let L = "#8dffb4";
  let D = "#1fbf57";
  const K = "#07100b";
  const GOLD = "#ffe9a0";
  const TEAR = "#4de2ff";
  const TONGUE = "#ff7a9a";
  const out: Cell[] = [];
  if (mood === "sleep" || mood === "sad") {
    G = "#2f8f5b";
    L = "#3fae72";
    D = "#226b44";
  }
  if (mood === "dim") {
    G = "#3d5a4b";
    L = "#4f6e5e";
    D = "#2c4237";
  }
  if (mood === "happy" || mood === "smug") {
    G = "#7dffa6";
    L = "#d2ffe0";
    D = "#3dff7a";
  }
  const R = (x: number, y: number, w: number, h: number, f: string) =>
    out.push([x, y, w, h, f]);
  if (stage === 0) {
    // D-048: a face at every stage. Stage 0 is the stage 1 face two thirds as big.
    const k = 2 / 3;
    return mascotCells(1, mood, blink, strong).map(([x, y, w, h, f]) => [
      4.5 + (x - 4.5) * k,
      4.5 + (y - 4.5) * k,
      w * k,
      h * k,
      f,
    ]);
  }
  let x0 = 1;
  let y0 = 1;
  let x1 = 7;
  let y1 = 7;
  let skip = (a: number, b: number) =>
    (a === 1 || a === 7) && (b === 1 || b === 7);
  if (stage === 1) {
    [x0, y0, x1, y1] = [3, 3, 5, 5];
    skip = () => false;
  } else if (stage === 2) {
    [x0, y0, x1, y1] = [2, 2, 6, 6];
    skip = (a, b) => (a === 2 || a === 6) && (b === 2 || b === 6);
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!skip(x, y)) R(x, y, 1, 1, y === y0 ? L : y === y1 ? D : G);
    }
  }
  const big = stage >= 3;
  const tiny = stage === 1;
  const ey = tiny ? 3.25 : 3;
  const eh = big ? 2 : 1;
  const my = tiny ? 4.75 : big ? 5.3 : 4.9;
  const lx = 3;
  const rx = 5;
  const tx = big ? 7.4 : 6.5;
  const half = blink === "half";
  const open = !blink || half;
  const eyesHalf = () => {
    R(lx, ey + eh * 0.45, 1, eh * 0.55, K);
    R(rx, ey + eh * 0.45, 1, eh * 0.55, K);
  };
  const eyesOpen = (dy = 0, dx = 0) => {
    if (half) return eyesHalf();
    R(lx + dx, ey + dy, 1, eh, K);
    R(rx + dx, ey + dy, 1, eh, K);
  };
  const eyesShut = () => {
    R(lx, ey + eh * 0.5, 1, 0.35, K);
    R(rx, ey + eh * 0.5, 1, 0.35, K);
  };
  const eyesHappy = () => {
    for (const x of [lx, rx]) {
      R(x - 0.2, ey + 0.5, 0.4, 0.4, K);
      R(x + 0.2, ey + 0.1, 0.6, 0.4, K);
      R(x + 0.8, ey + 0.5, 0.4, 0.4, K);
    }
  };
  const eyesSpiral = () => {
    for (const x of [lx, rx]) {
      R(x - 0.15, ey - 0.15, 1.3, 1.3, K);
      R(x + 0.1, ey + 0.1, 0.8, 0.8, G);
      R(x + 0.3, ey + 0.3, 0.4, 0.4, K);
    }
  };
  /** A four-point sparkle, scaled as a whole around its centre. Same shape as the renderer's. */
  const sparkle = (x: number, y: number, c: string, s = 1) => {
    const k = s;
    R(x + 0.5 - 0.15 * k, y + 0.5 - 0.5 * k, 0.3 * k, k, c);
    R(x + 0.5 - 0.5 * k, y + 0.5 - 0.15 * k, k, 0.3 * k, c);
  };
  switch (mood) {
    case "listening":
      if (open) eyesOpen(-0.25, 0);
      else eyesShut();
      R(4, my - 0.1, 1, 0.8, K);
      break;
    case "thinking":
      if (open) eyesOpen(-0.4, 0.3);
      else eyesShut();
      R(4.2, my + 0.2, 1.5, 0.3, K);
      R(tx, 1.1, 0.5, 0.5, L);
      R(tx + 0.8, 0.4, 0.4, 0.4, L);
      break;
    case "happy":
      eyesHappy();
      if (strong) {
        // The excited face for a rare answer, same as the renderer's (D-061): a bigger laugh
        // and bigger sparkles than the fine-tuned happy face.
        R(2.7, my - 0.4, 3.6, 1.8, K);
        R(3.3, my + 0.5, 2.4, 0.9, TONGUE);
        sparkle(0.2, 1.1, "#eafff2", 1.4);
        sparkle(7.2, 2.0, GOLD, 1.4);
      } else {
        R(3, my - 0.3, 3, 1.3, K);
        R(3.5, my + 0.4, 2, 0.6, TONGUE);
      }
      break;
    case "smug":
      if (open) eyesHalf();
      else eyesShut();
      R(3.5, my + 0.2, 2, 0.3, K);
      R(5.4, my - 0.1, 0.6, 0.3, K);
      sparkle(tx, 0.7, GOLD);
      sparkle(0.3, 1.6, GOLD);
      break;
    case "meh":
      if (open) eyesHalf();
      else eyesShut();
      R(3, my + 0.2, 3, 0.3, K);
      break;
    case "dizzy":
      eyesSpiral();
      R(3, my + 0.2, 0.75, 0.3, K);
      R(3.75, my + 0.5, 0.75, 0.3, K);
      R(4.5, my + 0.2, 0.75, 0.3, K);
      R(5.25, my + 0.5, 0.75, 0.3, K);
      R(tx - 0.2, 2.2, 0.45, 0.8, TEAR);
      break;
    case "sad":
      if (open) eyesOpen();
      else eyesShut();
      R(3, my + 0.45, 1, 0.3, K);
      R(4, my + 0.15, 1, 0.3, K);
      R(5, my + 0.45, 1, 0.3, K);
      R(lx - 0.65, ey + eh, 0.5, 0.8, TEAR);
      break;
    case "dim":
      eyesShut();
      R(3.5, my + 0.3, 2, 0.3, K);
      break;
    case "sleep":
      eyesShut();
      break;
    default:
      if (open) eyesOpen();
      else eyesShut();
      R(3, my, 1, 0.3, K);
      R(4, my + 0.3, 1, 0.3, K);
      R(5, my, 1, 0.3, K);
  }
  if (stage === 3) R(4, 0, 1, 1, G);
  if (stage === 4) {
    R(2, 0, 1, 1, GOLD);
    R(4, 0, 1, 1, GOLD);
    R(6, 0, 1, 1, GOLD);
  }
  return out;
}

/** Small animation per mood is done in CSS from data-mood, inside .hb-root, so Reduce effects switches it off. */
export function Mascot({
  stage,
  mood,
  size = 72,
  strong = false,
}: {
  stage: MascotStage;
  mood: MascotMood;
  size?: number;
  /** True for the excited face: a rare answer's happy (emergent and up), as the renderer draws it. */
  strong?: boolean;
}) {
  return (
    <svg
      className="hb-mascot"
      data-mood={mood}
      data-strong={strong ? "true" : undefined}
      viewBox="0 0 9 9"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {mascotCells(stage, mood, undefined, strong).map(([x, y, w, h, f]) => (
        <rect
          key={`${x}-${y}-${w}-${h}-${f}`}
          x={x}
          y={y}
          width={w}
          height={h}
          fill={f}
        />
      ))}
    </svg>
  );
}

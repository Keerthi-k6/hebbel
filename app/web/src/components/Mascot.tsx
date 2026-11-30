/**
 * The card mascot. Its mood type belongs to the interface and is separate from the renderer
 * contract's mascot mood (D-038). The grids are exactly the reference page's
 * (docs/demo/hebbel-terminal.html, mascotCells, D-073 and D-090): the page's own stage grids,
 * cut corners and antenna included, and the page's faces cell by cell, every mood with its
 * open, half and shut blink frames. A parity test extracts the page's function and motion and
 * compares them with these grids and the renderer's, so any drift fails CI. Since D-090 the
 * draw always uses the stage 3 head (the stage 4 crown at the top): the stage 0, 1 and 2 grids
 * stay in the table but are never drawn, so growth never costs the player its face.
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
  const WHITE = "#eafff2";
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
  // The page's stage grids: a single cell, then a 3 by 3 head with two eye bars and no mouth
  // yet, then 5 by 5 and 7 by 7 heads with cut corners.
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
    x0 = 3;
    y0 = 3;
    x1 = 5;
    y1 = 5;
  } else if (stage === 2) {
    x0 = 2;
    y0 = 2;
    x1 = 6;
    y1 = 6;
    skip = (a, b) => (a === 2 || a === 6) && (b === 2 || b === 6);
  } else {
    x0 = 1;
    y0 = 1;
    x1 = 7;
    y1 = 7;
    skip = (a, b) => (a === 1 || a === 7) && (b === 1 || b === 7);
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!skip(x, y)) R(x, y, 1, 1, y === y0 ? L : y === y1 ? D : G);
    }
  }
  if (stage === 1) {
    R(3, 4.4, 1, 0.3, K);
    R(5, 4.4, 1, 0.3, K);
    return out;
  }
  const big = stage >= 3;
  const ey = 3;
  const eh = big ? 2 : 1;
  const my = big ? 5.3 : 4.9;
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
  /** The page's four-point sparkle, exactly as the page draws it. */
  const sparkle = (x: number, y: number, c: string) => {
    R(x + 0.3, y, 0.3, 1, c);
    R(x, y + 0.35, 1, 0.3, c);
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
      R(3, my - 0.3, 3, 1.3, K);
      R(3.5, my + 0.4, 2, 0.6, TONGUE);
      if (strong) {
        // The page's excited face: the joy mouth plus two sparkles (the emergent mood, D-073).
        sparkle(0.1, 1.2, WHITE);
        sparkle(tx + 0.2, 2.2, GOLD);
      }
      break;
    case "smug":
      if (open) eyesHalf();
      else eyesShut();
      R(3.5, my + 0.2, 2, 0.3, K);
      R(5.4, my - 0.1, 0.6, 0.3, K);
      sparkle(tx, 0.7, GOLD);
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

/**
 * The stage whose head the card draws (D-090): always at least 3, so the face is the page's
 * stage 3 head with its full expressions whatever the player's model size. Growth shows as the
 * stage 4 crown, brightness and glow, never as a lost face. The stage 0, 1 and 2 grids stay in
 * the `mascotCells` table but are never drawn.
 */
export function drawStage(stage: MascotStage): 3 | 4 {
  // The cast is the narrowing itself: stage is 0 to 4, so >= 3 leaves 3 and 4.
  return stage >= 3 ? (stage as 3 | 4) : 3;
}

/**
 * The cells the card draws (D-090): always the stage 3 head or the stage 4 crown head, whatever
 * the player's model size. The parity test pins every drawn cell to the page's own.
 */
export function mascotDrawCells(
  stage: MascotStage,
  mood: MascotMood,
  blink?: MascotBlink,
  strong = false,
): Cell[] {
  return mascotCells(drawStage(stage), mood, blink, strong);
}

/**
 * The title sprite (D-090): the hero mascot draws the stage 3 awake head at every blink frame,
 * mouth included, whatever the player's growth stage. This replaces the design page's fixed
 * stage 2 sprite (D-079): the stage 0, 1 and 2 grids are never drawn anywhere now.
 */
export const TITLE_MASCOT_STAGE: MascotStage = 3;

export function titleMascotCells(blink = false): Cell[] {
  return mascotCells(TITLE_MASCOT_STAGE, "idle", blink ? "shut" : undefined);
}

/**
 * The viewBox tight around the sprite's own cells: the page grids shrink with the stage, so the
 * cell is scaled up to fill the svg instead of the grid being changed, and the drawn mascot stays
 * at its size on every surface (D-064, D-073).
 */
function viewBoxFor(cells: readonly Cell[]): string {
  const xs = cells.map((c) => [c[0], c[0] + c[2]] as const);
  const ys = cells.map((c) => [c[1], c[1] + c[3]] as const);
  const x0 = Math.min(...xs.map((v) => v[0]));
  const y0 = Math.min(...ys.map((v) => v[0]));
  const w = Math.max(...xs.map((v) => v[1])) - x0;
  const h = Math.max(...ys.map((v) => v[1])) - y0;
  return `${x0} ${y0} ${w} ${h}`;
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
  const cells = mascotDrawCells(stage, mood, undefined, strong);
  return (
    <svg
      className="hb-mascot"
      data-mood={mood}
      data-strong={strong ? "true" : undefined}
      viewBox={viewBoxFor(cells)}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {cells.map(([x, y, w, h, f]) => (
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

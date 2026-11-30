/**
 * The card mascot. Its mood type belongs to the interface and is separate from the renderer
 * contract's mascot mood (D-038). The grids are exactly the v9 design page's (D-073): the page's
 * own stage grids, cut corners and antenna included, and the page's faces cell by cell. A parity
 * test parses the page's constants and compares them with these grids and the renderer's, so any
 * drift fails CI. One recorded deviation (D-085): at stages 0 and 1 the draw adds the tiny face
 * the page's grids leave out, because the card draws at the 56 CSS px floor.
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
 * The face marks the card paints over the page's tiny grids (D-085): the same tiny face the play
 * scene draws (P1-94, D-084). The page's stage 0 grid is a single cell and its stage 1 grid has
 * eye bars but no mouth, and the page gets away with it because it draws them small; the card
 * draws every stage at the D-064 56 CSS px floor, where a blank square reads as broken (D-048 and
 * D-059b: a face at every stage). Since D-089 item 5 the draw also carries the mood's eyes over
 * the stage 1 bars, which otherwise read as thick shut eyes on the result card. The grids
 * themselves stay the page's, pinned cell by cell by the parity test, which records this draw as
 * its one allowed deviation.
 */
export function tinyFaceCells(
  stage: 0 | 1,
  mood: MascotMood,
  blink?: MascotBlink,
): Cell[] {
  const K = "#07100b";
  const out: Cell[] = [];
  const R = (x: number, y: number, w: number, h: number) =>
    out.push([x, y, w, h, K]);
  // The eyes carry the mood (D-089 item 5): half-open for meh and smug, as the big faces
  // draw them; shut while blinking, asleep or dim; open for every other awake mood.
  const shut = blink === "shut" || mood === "sleep" || mood === "dim";
  const half = !shut && (blink === "half" || mood === "meh" || mood === "smug");
  if (stage === 0) {
    // Inside the single body cell at (4, 4): two eyes with a clear gap, a mouth below.
    const eh = shut ? 0.08 : half ? 0.14 : 0.26;
    const ey = shut ? 4.36 : half ? 4.3 : 4.22;
    R(4.16, ey, 0.2, eh);
    R(4.64, ey, 0.2, eh);
    R(4.28, 4.66, 0.44, 0.12);
    return out;
  }
  // Stage 1: the page's eye bars (1 by 0.3 at y 4.4) read as thick shut eyes at card size,
  // so the draw lays the mood's open or half eyes over them; the bars stay underneath, still
  // the page's exact grid. Shut moods keep the bars alone: they already are the shut eyes.
  if (!shut) {
    R(3, half ? 4.3 : 4.2, 1, half ? 0.45 : 0.6);
    R(5, half ? 4.3 : 4.2, 1, half ? 0.45 : 0.6);
  }
  R(3.8, 4.82, 1.4, 0.16);
  return out;
}

/**
 * The cells the card draws: the page's grid, plus the face the tiny stages need to read at the
 * draw floor (D-085). From stage 2 on the page's own grid carries the face, so there the draw is
 * the grid and the parity comparison stays exact.
 */
export function mascotDrawCells(
  stage: MascotStage,
  mood: MascotMood,
  blink?: MascotBlink,
  strong = false,
): Cell[] {
  const cells = mascotCells(stage, mood, blink, strong);
  if (stage === 0 || stage === 1)
    return [...cells, ...tinyFaceCells(stage, mood, blink)];
  return cells;
}

/**
 * The page's fixed title sprite (D-079): the design page fills #titleMascot with
 * mascotSVG(2, "awake", 90) and blinks it with mascotSVG(2, "awake", 90, true), so the hero
 * mascot is the stage 2 awake grid at every blink frame, mouth included, whatever the player's
 * growth stage. The growth ladder itself stays untouched for the play screen, the cards and
 * the recap.
 */
export const TITLE_MASCOT_STAGE: MascotStage = 2;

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

import { TIERS, type TierId } from "@hebbel/contracts";
import {
  type MascotMood,
  type MascotStage,
  mascotDrawCells,
} from "../components/Mascot";

/**
 * The share picture (B-20): the pixel mascot, centred in a fixed frame, drawn on its own.
 *
 * It used to be a copy of the live scene canvas (`renderer.snapshot()`), taken as the recap
 * opened and cropped by `object-fit: cover` into a thin strip. What it showed therefore
 * depended on the screen shape, on where the camera and the dock inset had put the mascot,
 * and on the epoch-end celebration still running. This module has none of that: the cells, the
 * frame and the cell size are fixed, so the mascot's box is the same for the same tier on any
 * device, at any moment. It uses the mascot's own cells (the interface copy, pinned to the
 * reference page by its parity test) and no renderer, so game logic stays renderer-blind.
 *
 * The picture holds the mascot and a tier tint only: never the answers.
 */

export const PICTURE_WIDTH = 480;
export const PICTURE_HEIGHT = 270;
/** One mascot grid cell, in picture pixels. A whole number, so edges stay crisp. */
export const PICTURE_CELL = 24;
const BACKGROUND = "#05080a";

/** The mood the picture's mascot wears for a final result (the result card's moods). */
export const PICTURE_MOODS: Record<TierId, MascotMood> = {
  hall: "dizzy",
  slop: "meh",
  baseline: "meh",
  fine: "happy",
  emergent: "happy",
  frontier: "smug",
};

export interface SharePictureSpec {
  /** The last round's tier, or a timeout's stand-in. */
  tier: TierId;
  /** The last round ran out of time: the mascot wears the lost face. */
  timedOut: boolean;
  stage: MascotStage;
}

export interface PictureRect {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
}

export interface PicturePlan {
  width: number;
  height: number;
  background: string;
  /** The tier tint behind the mascot, a rectangle drawn at `alpha`. */
  tint: PictureRect & { alpha: number };
  /** The mascot's cells in picture pixels. */
  cells: PictureRect[];
  /** The bounding box of the cells. */
  box: { x0: number; y0: number; x1: number; y1: number };
}

/** The mood for a spec: the lost face on a timeout, else the tier's. */
export function pictureMood(spec: SharePictureSpec): MascotMood {
  return spec.timedOut ? "dim" : PICTURE_MOODS[spec.tier];
}

/**
 * Lays the mascot out. The box is taken from the cells themselves (the crown sits above the
 * head, a tear or a tongue below it), and centred both ways, so the stage and the mood never
 * shift the picture. Throws on a spec that yields no cells: an empty picture is never made.
 */
export function planSharePicture(spec: SharePictureSpec): PicturePlan {
  const strong = !spec.timedOut && spec.tier === "emergent";
  const grid = mascotDrawCells(
    spec.stage,
    pictureMood(spec),
    undefined,
    strong,
  );
  if (grid.length === 0) throw new Error("the mascot has no cells");
  let gx0 = Number.POSITIVE_INFINITY;
  let gy0 = Number.POSITIVE_INFINITY;
  let gx1 = Number.NEGATIVE_INFINITY;
  let gy1 = Number.NEGATIVE_INFINITY;
  for (const [x, y, w, h] of grid) {
    gx0 = Math.min(gx0, x);
    gy0 = Math.min(gy0, y);
    gx1 = Math.max(gx1, x + w);
    gy1 = Math.max(gy1, y + h);
  }
  const ox =
    (PICTURE_WIDTH - (gx1 - gx0) * PICTURE_CELL) / 2 - gx0 * PICTURE_CELL;
  const oy =
    (PICTURE_HEIGHT - (gy1 - gy0) * PICTURE_CELL) / 2 - gy0 * PICTURE_CELL;
  const cells = grid.map(([x, y, w, h, fill]) => ({
    x: ox + x * PICTURE_CELL,
    y: oy + y * PICTURE_CELL,
    w: w * PICTURE_CELL,
    h: h * PICTURE_CELL,
    fill,
  }));
  const color = spec.timedOut ? "#9db8a6" : TIERS[spec.tier].color;
  return {
    width: PICTURE_WIDTH,
    height: PICTURE_HEIGHT,
    background: BACKGROUND,
    tint: {
      x: PICTURE_CELL,
      y: PICTURE_CELL,
      w: PICTURE_WIDTH - 2 * PICTURE_CELL,
      h: PICTURE_HEIGHT - 2 * PICTURE_CELL,
      fill: color,
      alpha: 0.1,
    },
    cells,
    box: {
      x0: ox + gx0 * PICTURE_CELL,
      y0: oy + gy0 * PICTURE_CELL,
      x1: ox + gx1 * PICTURE_CELL,
      y1: oy + gy1 * PICTURE_CELL,
    },
  };
}

/**
 * Whether a plan's mascot lies fully inside its frame with `margin` to spare and is
 * centred within `tolerance`. Returns the problems found; empty means fine.
 */
export function checkPlan(
  plan: PicturePlan,
  margin = 16,
  tolerance = 1,
): string[] {
  const problems: string[] = [];
  if (plan.cells.length === 0) problems.push("no cells");
  const { x0, y0, x1, y1 } = plan.box;
  if (x0 < margin || y0 < margin)
    problems.push(
      `mascot starts at ${x0},${y0}, inside the ${margin}px margin`,
    );
  if (x1 > plan.width - margin || y1 > plan.height - margin)
    problems.push(`mascot ends at ${x1},${y1}, past the frame`);
  if (Math.abs(x0 - (plan.width - x1)) > tolerance)
    problems.push("mascot is off centre sideways");
  if (Math.abs(y0 - (plan.height - y1)) > tolerance)
    problems.push("mascot is off centre vertically");
  for (const c of plan.cells) {
    if (c.x < 0 || c.y < 0 || c.x + c.w > plan.width || c.y + c.h > plan.height)
      problems.push("a cell lies outside the frame");
  }
  return problems;
}

/** The slice of the 2D context the painter uses. */
export interface PaintContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  imageSmoothingEnabled: boolean;
  fillRect(x: number, y: number, w: number, h: number): void;
}

/** Paints a plan. Pure drawing: no decisions, so the plan is what the tests check. */
export function paintPlan(ctx: PaintContext, plan: PicturePlan): void {
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = 1;
  ctx.fillStyle = plan.background;
  ctx.fillRect(0, 0, plan.width, plan.height);
  ctx.globalAlpha = plan.tint.alpha;
  ctx.fillStyle = plan.tint.fill;
  ctx.fillRect(plan.tint.x, plan.tint.y, plan.tint.w, plan.tint.h);
  ctx.globalAlpha = 1;
  for (const c of plan.cells) {
    ctx.fillStyle = c.fill;
    ctx.fillRect(c.x, c.y, c.w, c.h);
  }
}

/** The slice of a canvas the renderer uses, so a test can pass a fake. */
export interface PictureCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): PaintContext | null;
  toBlob(done: (blob: Blob | null) => void, type: string): void;
}

function documentCanvas(): PictureCanvas {
  if (typeof document === "undefined") throw new Error("no document");
  return document.createElement("canvas") as unknown as PictureCanvas;
}

/**
 * Draws the picture and returns it as a PNG. Rejects, never resolves empty: no 2D context,
 * a failed export or a zero-byte blob all reject, and the share section then shows its plain
 * "no picture" line instead of a blank frame.
 */
export async function renderSharePicture(
  spec: SharePictureSpec,
  create: () => PictureCanvas = documentCanvas,
): Promise<Blob> {
  const plan = planSharePicture(spec);
  const problems = checkPlan(plan);
  if (problems.length > 0) throw new Error(problems.join("; "));
  const canvas = create();
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  paintPlan(ctx, plan);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob || blob.size === 0) throw new Error("could not export the picture");
  return blob;
}

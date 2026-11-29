import { seeded } from "./rng";

export interface TracePlan {
  /** Polyline points of one trace, ending in a pad. */
  points: [number, number][];
}

export interface ChipPlan {
  x: number;
  y: number;
  w: number;
  h: number;
  pins: number;
}

export interface BoardPlan {
  traces: TracePlan[];
  chip: ChipPlan;
  smallChips: ChipPlan[];
}

const GRID = 14;

/** Plans a circuit board: orthogonal traces with 45 degree bends, a big chip outline and a few small ones. */
export function planBoard(width: number, height: number): BoardPlan {
  const rnd = seeded(31337);
  const snap = (v: number) => Math.round(v / GRID) * GRID;
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const count = Math.round(Math.min(70, Math.max(18, (width * height) / 9000)));
  const traces: TracePlan[] = [];
  for (let i = 0; i < count; i++) {
    let x = snap(rnd() * width);
    let y = snap(rnd() * height);
    const points: [number, number][] = [[x, y]];
    const segments = 2 + Math.floor(rnd() * 3);
    let d = dirs[Math.floor(rnd() * 4)] ?? [1, 0];
    for (let s = 0; s < segments; s++) {
      const len = GRID * (2 + Math.floor(rnd() * 7));
      x += d[0] * len;
      y += d[1] * len;
      points.push([x, y]);
      // 45 degree bend, then a turn to an axis.
      const bendLen = GRID * (1 + Math.floor(rnd() * 3));
      const sx = d[0] !== 0 ? d[0] : rnd() < 0.5 ? -1 : 1;
      const sy = d[1] !== 0 ? d[1] : rnd() < 0.5 ? -1 : 1;
      x += sx * bendLen;
      y += sy * bendLen;
      points.push([x, y]);
      d = dirs[Math.floor(rnd() * 4)] ?? d;
    }
    traces.push({ points });
  }
  const chipW = snap(Math.min(width, height) * 0.5);
  const chip: ChipPlan = {
    x: snap(width / 2 - chipW / 2),
    y: snap(height / 2 - chipW / 2),
    w: chipW,
    h: chipW,
    pins: Math.max(6, Math.floor(chipW / GRID / 1.5)),
  };
  const smallChips: ChipPlan[] = [];
  for (let i = 0; i < 4; i++) {
    const w = GRID * (3 + Math.floor(rnd() * 3));
    const h = GRID * (2 + Math.floor(rnd() * 3));
    smallChips.push({
      x: snap(rnd() * (width - w)),
      y: snap(rnd() * (height - h)),
      w,
      h,
      pins: 4 + Math.floor(rnd() * 4),
    });
  }
  return { traces, chip, smallChips };
}

function drawChip(
  g: CanvasRenderingContext2D,
  c: ChipPlan,
  alpha: number,
): void {
  g.strokeStyle = `rgba(61,255,122,${alpha})`;
  g.lineWidth = 1;
  g.strokeRect(c.x + 0.5, c.y + 0.5, c.w, c.h);
  g.strokeRect(c.x + 4.5, c.y + 4.5, c.w - 8, c.h - 8);
  // Notch marking pin one.
  g.beginPath();
  g.arc(c.x + 10, c.y + 10, 3, 0, 6.2832);
  g.stroke();
  const gapX = c.w / c.pins;
  const gapY = c.h / c.pins;
  g.fillStyle = `rgba(61,255,122,${alpha * 0.8})`;
  for (let i = 0; i < c.pins; i++) {
    const px = c.x + gapX * (i + 0.5);
    const py = c.y + gapY * (i + 0.5);
    g.fillRect(px - 1, c.y - 5, 2, 5);
    g.fillRect(px - 1, c.y + c.h, 2, 5);
    g.fillRect(c.x - 5, py - 1, 5, 2);
    g.fillRect(c.x + c.w, py - 1, 5, 2);
  }
}

/** Paints the whole circuit board background. Subtle on purpose: the network is the picture. */
export function paintBoard(
  g: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  g.fillStyle = "#05080a";
  g.fillRect(0, 0, width, height);
  const glows: [number, number, number, string, number][] = [
    [0.25, 0.3, 0.55, "61,255,122", 0.06],
    [0.78, 0.7, 0.6, "77,226,255", 0.05],
  ];
  for (const [fx, fy, fr, rgb, a] of glows) {
    const r = Math.max(width, height) * fr;
    const gr = g.createRadialGradient(
      width * fx,
      height * fy,
      0,
      width * fx,
      height * fy,
      r,
    );
    gr.addColorStop(0, `rgba(${rgb},${a})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.fillRect(0, 0, width, height);
  }
  const plan = planBoard(width, height);
  g.lineJoin = "round";
  g.lineCap = "round";
  for (const trace of plan.traces) {
    g.strokeStyle = "rgba(61,255,122,0.07)";
    g.lineWidth = 2;
    g.beginPath();
    trace.points.forEach(([x, y], i) => {
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.stroke();
    const end = trace.points[trace.points.length - 1];
    const start = trace.points[0];
    g.strokeStyle = "rgba(61,255,122,0.12)";
    g.lineWidth = 1;
    for (const p of [start, end]) {
      if (!p) continue;
      g.beginPath();
      g.arc(p[0], p[1], 3, 0, 6.2832);
      g.stroke();
    }
  }
  for (const c of plan.smallChips) drawChip(g, c, 0.07);
  drawChip(g, plan.chip, 0.09);
}

import { seeded } from "./rng";
import { clamp, easeInOut, lerp } from "./timeline";

/**
 * The deep-space world behind the network: a near-black blue-green void, soft nebula glow, star
 * dust at several depths, thin curved filaments between distant nodes and a few drifting motes.
 * How much of it is alive follows the mascot stage (0 tiny to 4 frontier), cross-faded in time.
 * Drawing is split from the numbers so the stage table can be tested without a canvas.
 */

export const STAGES = 5;
export const MAX_STARS = 130;
export const MAX_DUST = 140;
export const MAX_FAR = 28;
export const MAX_MOTES = 6;

const VOID = "#02070a";
const TINTS: readonly (readonly [number, number, number])[] = [
  [40, 80, 130],
  [30, 100, 100],
  [30, 120, 80],
  [40, 110, 140],
  [140, 120, 50],
];

/** The void tint for a stage between two stages, so it cross-fades with everything else. */
function tintAt(v: number): string {
  const lo = Math.floor(v);
  const hi = Math.min(STAGES - 1, lo + 1);
  const a = TINTS[lo] ?? TINTS[0] ?? [0, 0, 0];
  const b = TINTS[hi] ?? a;
  const k = v - lo;
  return a.map((c, i) => Math.round(lerp(c, b[i] ?? c, k))).join(",");
}

/** Soft cloud: x and y as screen fractions, size as a fraction of the longer side, rgb, first stage. */
export const NEBULA: readonly (readonly [
  number,
  number,
  number,
  string,
  number,
])[] = [
  [0.22, 0.3, 0.7, "40,200,170", 0],
  [0.8, 0.72, 0.75, "60,170,255", 1],
  [0.55, 0.12, 0.5, "140,110,255", 2],
  [0.12, 0.85, 0.6, "61,255,122", 3],
  [0.9, 0.2, 0.55, "77,226,255", 4],
  [0.45, 0.6, 0.9, "30,120,140", 2],
];

export const MOTE_RGB = ["77,226,255", "61,255,122", "157,230,255"] as const;

/** The distant network's filament colour, the page's own (T:1360). */
export const FILAMENT_RGB = "77,226,255";

export interface WorldParams {
  /** The cross-faded stage, 0 to 4. */
  v: number;
  tint: string;
  tintAlpha: number;
  /** Zero at low quality. */
  nebulaAlpha: number;
  stars: number;
  dust: number;
  far: number;
  motes: number;
  /** Soft glow sprites on far nodes and motes. Off at low quality. */
  glow: boolean;
  filamentAlpha: number;
  /** How big the mascot is drawn for this stage, as a factor. */
  mascotScale: number;
}

/** Every number the world needs for a stage value between 0 and 4. Pure. */
export function worldParams(value: number, low: boolean): WorldParams {
  const v = Number.isFinite(value) ? clamp(value, 0, STAGES - 1) : 0;
  const w = v / (STAGES - 1);
  const half = low ? 0.5 : 1;
  return {
    v,
    tint: tintAt(v),
    tintAlpha: 0.035,
    nebulaAlpha: low ? 0 : 0.025 + 0.05 * w,
    stars: Math.round(lerp(50, MAX_STARS, w) * half),
    dust: low ? 0 : Math.round(lerp(40, MAX_DUST, w)),
    far: Math.round(lerp(4, MAX_FAR, w) * half),
    motes: low ? 0 : Math.round(lerp(0, MAX_MOTES, w)),
    glow: !low,
    filamentAlpha: 0.03 + 0.04 * w,
    mascotScale: 0.82 + 0.1 * v,
  };
}

/** The stage the world shows. Fades by wall time, so it is not tied to the batch timeline. */
export class StageBlend {
  private from = 2;
  private target = 2;
  private t0 = 0;
  private dur = 1;
  private snapped = false;

  /** The first stage after mount is shown at once; later changes cross-fade. */
  set(stage: number, now: number, ms: number): void {
    const s = clamp(Math.round(stage), 0, STAGES - 1);
    if (!this.snapped) {
      this.snapped = true;
      this.from = this.target = s;
      return;
    }
    if (s === this.target) return;
    this.from = this.value(now);
    this.target = s;
    this.t0 = now;
    this.dur = Math.max(1, ms);
  }

  value(now: number): number {
    if (this.from === this.target) return this.target;
    const k = clamp((now - this.t0) / this.dur);
    return k >= 1 ? this.target : lerp(this.from, this.target, easeInOut(k));
  }

  get to(): number {
    return this.target;
  }
}

interface Star {
  x: number;
  y: number;
  z: number;
  ph: number;
  c: number;
}
interface Dust {
  x: number;
  y: number;
  z: number;
  ph: number;
}
interface FarNode {
  x: number;
  y: number;
  z: number;
  r: number;
  ph: number;
  link: number[];
}
interface Mote {
  x: number;
  y: number;
  s: number;
  sp: number;
  ph: number;
  c: number;
}

export interface WorldData {
  stars: Star[];
  dust: Dust[];
  far: FarNode[];
  motes: Mote[];
}

/** Repeatable world contents. Every position is a screen fraction. */
export function generateWorld(seed = 77): WorldData {
  const rnd = seeded(seed);
  const stars: Star[] = [];
  for (let i = 0; i < MAX_STARS; i++) {
    stars.push({
      x: rnd(),
      y: rnd(),
      z: 0.15 + rnd() * 0.85,
      ph: rnd() * 6.28,
      c: rnd() < 0.7 ? 0 : rnd() < 0.5 ? 1 : 2,
    });
  }
  const dust: Dust[] = [];
  for (let i = 0; i < MAX_DUST; i++) {
    dust.push({ x: rnd(), y: rnd(), z: 0.1 + rnd() * 0.9, ph: rnd() * 6.28 });
  }
  const far: FarNode[] = [];
  for (let i = 0; i < MAX_FAR; i++) {
    const link: number[] = [];
    if (i > 0) link.push(Math.floor(rnd() * i));
    if (i > 3 && rnd() < 0.5) link.push(Math.floor(rnd() * i));
    far.push({
      x: 0.05 + rnd() * 0.9,
      y: 0.05 + rnd() * 0.9,
      z: 0.3 + rnd() * 0.7,
      r: 2 + rnd() * 2.5,
      ph: rnd() * 6.28,
      link,
    });
  }
  const motes: Mote[] = [];
  for (let i = 0; i < MAX_MOTES; i++) {
    motes.push({
      x: rnd(),
      y: rnd(),
      s: rnd(),
      sp: 0.6 + rnd() * 0.8,
      ph: rnd() * 6.28,
      c: Math.floor(rnd() * MOTE_RGB.length),
    });
  }
  return { stars, dust, far, motes };
}

const STAR_RGB = ["rgb(216,255,230)", "rgb(157,230,255)", "rgb(180,255,200)"];

function wrap(v: number): number {
  return ((v % 1) + 1) % 1;
}

export function makeSprite(
  doc: Document,
  rgb: string,
  size: number,
  core: number,
): HTMLCanvasElement | null {
  const c = doc.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (!g) return null;
  const h = size / 2;
  const gr = g.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, `rgba(${rgb},1)`);
  gr.addColorStop(core, `rgba(${rgb},.35)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return c;
}

/** Draws the world. Owns its pre-rendered sprites. */
export class WorldArt {
  private readonly data = generateWorld();
  private readonly nebula = new Map<string, HTMLCanvasElement>();
  private neutral: HTMLCanvasElement | null = null;
  private readonly moteGlow: (HTMLCanvasElement | null)[] = [];

  constructor(doc: Document) {
    for (const n of NEBULA) {
      if (!this.nebula.has(n[3])) {
        const s = makeSprite(doc, n[3], 128, 0.1);
        if (s) this.nebula.set(n[3], s);
      }
    }
    this.neutral = makeSprite(doc, "157,230,255", 64, 0.35);
    for (const rgb of MOTE_RGB)
      this.moteGlow.push(makeSprite(doc, rgb, 64, 0.35));
  }

  /** `px` and `py` are the view turn as screen fractions. `t` is held at 0 for reduced motion. */
  draw(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    t: number,
    px: number,
    py: number,
    p: WorldParams,
    unit: number,
  ): void {
    const { stars, dust, far, motes } = this.data;
    const w = p.v / (STAGES - 1);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = VOID;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = `rgba(${p.tint},${p.tintAlpha})`;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";

    // Nebula: more clouds appear as the stage rises, each fading in over one stage.
    if (p.nebulaAlpha > 0) {
      for (const n of NEBULA) {
        const on = clamp(p.v - n[4] + 1);
        const img = this.nebula.get(n[3]);
        if (on <= 0 || !img) continue;
        const x = (n[0] - px * 0.06) * W;
        const y = (n[1] + py * 0.06) * H;
        const r = n[2] * Math.max(W, H) * (0.8 + 0.4 * w);
        ctx.globalAlpha = p.nebulaAlpha * on;
        ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
    }

    // Distant network: curved filaments and soft nodes, more of them alive per stage.
    const pos: [number, number][] = [];
    for (let i = 0; i < p.far; i++) {
      const f = far[i];
      if (!f) break;
      pos.push([(f.x - px * f.z * 0.25) * W, (f.y + py * f.z * 0.25) * H]);
    }
    ctx.lineWidth = Math.max(0.8, unit * 0.9);
    ctx.strokeStyle = `rgba(${FILAMENT_RGB},${p.filamentAlpha})`;
    ctx.beginPath();
    const reach = W * W * 0.09;
    for (let i = 0; i < pos.length; i++) {
      const a = pos[i];
      for (const j of far[i]?.link ?? []) {
        const b = pos[j];
        if (!a || !b) continue;
        const dx = a[0] - b[0];
        const dy = a[1] - b[1];
        const d2 = dx * dx + dy * dy;
        if (d2 > reach) continue;
        // A gentle bend, so there are no straight runs or right angles.
        const bend = ((i * 7 + j * 3) % 5 < 2 ? -1 : 1) * 0.18;
        ctx.moveTo(a[0], a[1]);
        ctx.quadraticCurveTo(
          (a[0] + b[0]) / 2 - dy * bend,
          (a[1] + b[1]) / 2 + dx * bend,
          b[0],
          b[1],
        );
      }
    }
    ctx.stroke();
    if (p.glow && this.neutral) {
      for (let i = 0; i < pos.length; i++) {
        const f = far[i];
        const q = pos[i];
        if (!f || !q) continue;
        const pul = 0.6 + 0.4 * Math.sin(t / 900 + f.ph);
        const s = f.r * 3 * unit;
        ctx.globalAlpha = (0.1 + 0.12 * w) * pul;
        ctx.drawImage(this.neutral, q[0] - s, q[1] - s, s * 2, s * 2);
      }
      for (let i = 0; i < p.motes; i++) {
        const m = motes[i];
        const img = m ? this.moteGlow[m.c] : null;
        if (!m || !img) continue;
        const s = t / 1000;
        const mx =
          wrap(m.x + Math.sin(s * 0.2 * m.sp + m.ph) * 0.03 - px * 0.1) * W;
        const my = wrap(m.y - s * 0.012 * m.sp) * H;
        const r = (10 + 12 * m.s) * unit;
        ctx.globalAlpha = 0.14 + 0.08 * Math.sin(s * 1.3 + m.ph);
        ctx.drawImage(img, mx - r, my - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
    }

    // Star dust: stars twinkle, dust drifts. Both shift with the view turn by depth.
    for (let i = 0; i < p.stars; i++) {
      const s = stars[i];
      if (!s) break;
      const x = wrap(s.x - px * s.z * 0.5 + t * 0.000002 * s.z) * W;
      const y = wrap(s.y + py * s.z * 0.5) * H;
      ctx.globalAlpha =
        (0.25 + 0.6 * s.z) * (0.7 + 0.3 * Math.sin(t / 700 + s.ph));
      ctx.fillStyle = STAR_RGB[s.c] ?? "#fff";
      const sz = s.z > 0.75 ? 2 : 1;
      ctx.fillRect(x, y, sz, sz);
    }
    if (p.dust > 0) {
      ctx.fillStyle = "rgb(157,230,255)";
      for (let i = 0; i < p.dust; i++) {
        const d = dust[i];
        if (!d) break;
        const x = wrap(d.x - px * d.z * 0.9 + t * 0.000004 * d.z) * W;
        const y = wrap(d.y + py * d.z * 0.9 - t * 0.000003 * d.z) * H;
        ctx.globalAlpha = 0.08 + 0.05 * Math.sin(t / 1100 + d.ph);
        const sz = (1 + d.z * 1.6) * Math.max(1, unit * 0.8);
        ctx.fillRect(x, y, sz, sz);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }
}

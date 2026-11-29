import type { Backend } from "./backend";
import { setCanvasSize } from "./backend";
import { FACE_GRID } from "./face-texture";
import type { Frame } from "./frame";
import { MAX_LAYERS } from "./frame";
import type { FaceCell, TunnelCanvas, TunnelLook } from "./types";
import { DEFAULT_FACE_SPAN, MAX_STREAKS } from "./types";

/** The slice of a 2D context the fallback uses. A real one fits. */
export interface Ctx2D {
  globalAlpha: number;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: string;
  globalCompositeOperation: string;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(a: number): void;
  scale(x: number, y: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, a0: number, a1: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): {
    addColorStop(offset: number, color: string): void;
  };
}

const WEDGES = 14;
const TAU = Math.PI * 2;
const ROUTE_ANGLES = [0.08, 0.41, 0.74];

/** Fixed per-streak numbers, made once, so a frame allocates nothing. */
const STREAK_ANGLE = new Float32Array(MAX_STREAKS);
const STREAK_PHASE = new Float32Array(MAX_STREAKS);
const STREAK_RATE = new Float32Array(MAX_STREAKS);
(() => {
  let s = 7;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < MAX_STREAKS; i++) {
    STREAK_ANGLE[i] = (i + rnd() * 0.6) / MAX_STREAKS;
    STREAK_PHASE[i] = rnd();
    STREAK_RATE[i] = 0.5 + rnd();
  }
})();

function rgb(c: readonly [number, number, number], mul: number): string {
  const f = (v: number) => Math.round(Math.min(1, Math.max(0, v * mul)) * 255);
  return `rgb(${f(c[0])},${f(c[1])},${f(c[2])})`;
}

/** Plain 2D tunnel with the same look: wedges, depth rings, streaks, nodes, vanishing point, traveller. */
export function createCanvasBackend(canvas: TunnelCanvas, ctx: Ctx2D): Backend {
  let w = canvas.width;
  let h = canvas.height;
  let tier = "";
  let tierDim = "";
  let wedgeA = "";
  let wedgeB = "";
  let glow: ReturnType<Ctx2D["createRadialGradient"]> | null = null;
  let glowFor = 0;
  let dirty = true;
  let face: readonly FaceCell[] = [];
  let faceSpan = DEFAULT_FACE_SPAN;

  const rebuild = (look: TunnelLook) => {
    tier = rgb(look.color, 1);
    tierDim = rgb(look.color, 0.45);
    wedgeA = "rgb(8,34,34)";
    wedgeB = "rgb(3,10,12)";
    const R = Math.max(1, Math.min(w, h) / 2);
    glow = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    glow.addColorStop(0, "rgba(255,255,244,1)");
    glow.addColorStop(0.08, rgb(look.color, 1));
    glow.addColorStop(0.35, rgb(look.color, 0.3));
    glow.addColorStop(1, "rgba(0,0,0,0)");
    glowFor = R;
    dirty = false;
  };

  const backend: Backend = {
    kind: "2d",
    canvas,
    setBackingSize(nw, nh) {
      setCanvasSize(canvas, nw, nh);
      w = nw;
      h = nh;
      dirty = true;
    },
    lookChanged() {
      dirty = true;
    },
    faceChanged(cells, span) {
      face = cells;
      faceSpan = span;
    },
    render(f: Frame, look: TunnelLook) {
      if (dirty || glowFor !== Math.max(1, Math.min(w, h) / 2)) rebuild(look);
      const R = Math.min(w, h) / 2;
      const far = Math.hypot(w, h) / 2;
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "rgb(2,6,9)";
      ctx.fillRect(0, 0, w, h);
      ctx.translate(w / 2 + f.shakeX, h / 2 + f.shakeY);
      ctx.rotate(f.roll * TAU);

      // Wedges: bold alternating lit and dark panels fanning out from the vanishing point.
      ctx.fillStyle = wedgeA;
      ctx.globalAlpha =
        Math.min(1, 0.35 + 0.65 * look.contrast) *
        Math.min(1, f.brightness + 0.2);
      for (let i = 0; i < WEDGES; i += 2) {
        const a0 = (i / WEDGES) * TAU;
        const a1 = ((i + 1) / WEDGES) * TAU;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a0) * far * 1.5, Math.sin(a0) * far * 1.5);
        ctx.lineTo(Math.cos(a1) * far * 1.5, Math.sin(a1) * far * 1.5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = wedgeB;
      ctx.globalAlpha = 0.7;
      for (let i = 1; i < WEDGES; i += 2) {
        const a0 = (i / WEDGES) * TAU;
        const a1 = ((i + 1) / WEDGES) * TAU;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a0) * far * 1.5, Math.sin(a0) * far * 1.5);
        ctx.lineTo(Math.cos(a1) * far * 1.5, Math.sin(a1) * far * 1.5);
        ctx.closePath();
        ctx.fill();
      }

      // Depth rings on the 1/r mapping: they rush outward as the traveller moves.
      ctx.strokeStyle = tierDim;
      ctx.lineCap = "butt";
      const first = Math.ceil(f.travel);
      for (let j = 0; j < 12; j++) {
        const d = first + j - f.travel;
        if (d < 0.02) continue;
        const r = (f.k * R) / d;
        if (r > far * 1.2) continue;
        ctx.globalAlpha =
          Math.min(0.5, 0.05 + r / R) *
          (j === 0 ? Math.min(1, d) : 1) *
          Math.min(1, f.brightness + 0.2);
        ctx.lineWidth = Math.max(1, Math.min(4, (r / R) * 2));
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.stroke();
      }

      // Radial speed streaks: longer toward the edge, nothing at the centre.
      ctx.strokeStyle = tier;
      const n = Math.min(MAX_STREAKS, f.streaks);
      for (let i = 0; i < n; i++) {
        const depth =
          0.3 +
          (1 -
            fract(
              (STREAK_PHASE[i] ?? 0) + f.travel * 0.2 * (STREAK_RATE[i] ?? 1),
            )) *
            7;
        const r0 = (f.k * R) / depth;
        if (r0 < 0.06 * R) continue;
        const len = Math.min(far * 0.6, (r0 * r0 * f.stretch * 0.9) / R);
        const a = (STREAK_ANGLE[i] ?? 0) * TAU;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        ctx.globalAlpha =
          Math.min(0.8, (r0 / R) * 0.7) * Math.min(1, f.brightness + 0.3);
        ctx.lineWidth = Math.max(1, Math.min(3, (r0 / R) * 2.2));
        ctx.beginPath();
        ctx.moveTo(ca * r0, sa * r0);
        ctx.lineTo(ca * (r0 + len), sa * (r0 + len));
        ctx.stroke();
      }

      // Route layers as glowing nodes along three lines, lit up to the built depth.
      ctx.fillStyle = tier;
      for (let L = 0; L < f.layerCount && L < MAX_LAYERS; L++) {
        const v = f.layerV[L] ?? 99;
        const d = v - f.travel;
        if (d < 0.05) continue;
        const r = (f.k * R) / d;
        if (r > far * 1.2) continue;
        const lit = v <= f.built + 0.001;
        for (let k = 0; k < ROUTE_ANGLES.length; k++) {
          const a = (ROUTE_ANGLES[k] ?? 0) * TAU;
          ctx.globalAlpha =
            (lit ? 0.95 : 0.2) * Math.min(1, f.brightness + 0.3);
          ctx.beginPath();
          ctx.arc(
            Math.cos(a) * r,
            Math.sin(a) * r,
            Math.max(1.5, Math.min(R * 0.08, r * 0.09)),
            0,
            TAU,
          );
          ctx.fill();
        }
      }

      // Vanishing point, then the traveller at dead centre.
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = Math.min(
        1,
        (0.55 + 0.3 * f.speed + 0.3 * f.flare) * (1 - 0.8 * f.dead),
      );
      if (glow) {
        ctx.fillStyle = glow;
        ctx.fillRect(-R, -R, R * 2, R * 2);
      }
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      // A dead end plugs the far tunnel with darkness.
      if (f.dead > 0) {
        ctx.globalAlpha = 0.6 * f.dead;
        ctx.fillStyle = "rgb(2,4,6)";
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.16, 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      const t = f.travSize * R;
      if (face.length === 0) {
        ctx.fillStyle = "rgb(61,255,122)";
        ctx.fillRect(-t, -t, t * 2, t * 2);
      } else {
        // The same face as the overview mascot: the 9 by 9 grid spans faceSpan traveller sizes each way.
        const g = (t * faceSpan * 2) / FACE_GRID;
        const o = -t * faceSpan;
        for (const c of face) {
          ctx.fillStyle = c.fill;
          const l = Math.round(o + c.x * g);
          const tp = Math.round(o + c.y * g);
          const r = Math.round(o + (c.x + c.w) * g);
          const b = Math.round(o + (c.y + c.h) * g);
          ctx.fillRect(l, tp, Math.max(1, r - l), Math.max(1, b - tp));
        }
      }

      ctx.restore();
    },
    dispose() {
      glow = null;
    },
  };
  return backend;
}

function fract(v: number): number {
  return v - Math.floor(v);
}

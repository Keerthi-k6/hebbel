import type {
  Application,
  Container,
  Graphics,
  Sprite,
  Text,
  Texture,
} from "pixi.js";
import type { BoardPlan } from "../../canvas/src/background";
import { type Colour, type Gfx, type GfxFactory, toHex } from "./gfx";

const DASH = 6;

/** True when the browser can give a WebGL context. Cheap probe on a throwaway canvas. */
export function webglAvailable(doc: Document): boolean {
  try {
    const probe = doc.createElement("canvas");
    return Boolean(probe.getContext("webgl2") ?? probe.getContext("webgl"));
  } catch {
    return false;
  }
}

export function dataUrlToBlob(url: string): Blob {
  const comma = url.indexOf(",");
  if (!url.startsWith("data:image/png") || comma < 0) {
    throw new Error("could not export the picture");
  }
  const bin = atob(url.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: "image/png" });
}

/** Builds the PixiJS surface. PixiJS is imported here and nowhere else, so it ships as its own chunk. */
export const createPixiGfx: GfxFactory = async (host, size) => {
  const doc = host.ownerDocument;
  if (!webglAvailable(doc)) throw new Error("WebGL is not available");
  const PIXI = await import("pixi.js");
  const app: Application = new PIXI.Application();
  try {
    await app.init({
      width: size.width,
      height: size.height,
      resolution: size.dpr,
      autoDensity: true,
      antialias: true,
      backgroundColor: 0x05080a,
      preference: "webgl",
      autoStart: false,
      sharedTicker: false,
    });
  } catch (err) {
    app.destroy(true);
    throw new Error(`WebGL could not start: ${String(err)}`);
  }
  const canvas = app.canvas as HTMLCanvasElement;
  canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:pan-y";
  host.appendChild(canvas);

  const root: Container = new PIXI.Container();
  const boardG: Graphics = new PIXI.Graphics();
  const addG: Graphics = new PIXI.Graphics();
  addG.blendMode = "add";
  const glowLayer: Container = new PIXI.Container();
  glowLayer.blendMode = "add";
  const normG: Graphics = new PIXI.Graphics();
  const textLayer: Container = new PIXI.Container();
  root.addChild(boardG, addG, glowLayer, normG, textLayer);
  app.stage.addChild(root);

  // One soft white disc, tinted per use.
  const glowCanvas = doc.createElement("canvas");
  glowCanvas.width = glowCanvas.height = 64;
  const gctx = glowCanvas.getContext("2d");
  if (gctx) {
    const gr = gctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.35, "rgba(255,255,255,.35)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    gctx.fillStyle = gr;
    gctx.fillRect(0, 0, 64, 64);
  }
  const glowTexture: Texture = PIXI.Texture.from(glowCanvas);
  const sprites: Sprite[] = [];
  const texts: Text[] = [];
  let spriteUsed = 0;
  let textUsed = 0;
  let destroyed = false;

  const pick = (additive: boolean): Graphics => (additive ? addG : normG);

  const gfx: Gfx = {
    resize(width, height, dpr) {
      app.renderer.resize(width, height, dpr);
    },
    setBoard(plan: BoardPlan, width: number, height: number) {
      boardG.clear();
      for (const g of plan.traces) {
        g.points.forEach(([x, y], i) => {
          if (i === 0) boardG.moveTo(x, y);
          else boardG.lineTo(x, y);
        });
        boardG.stroke({ width: 2, color: 0x3dff7a, alpha: 0.07 });
        for (const p of [g.points[0], g.points[g.points.length - 1]]) {
          if (p) boardG.circle(p[0], p[1], 3);
        }
        boardG.stroke({ width: 1, color: 0x3dff7a, alpha: 0.12 });
      }
      const chip = (c: BoardPlan["chip"], a: number) => {
        boardG.rect(c.x + 0.5, c.y + 0.5, c.w, c.h);
        boardG.rect(c.x + 4.5, c.y + 4.5, c.w - 8, c.h - 8);
        boardG.stroke({ width: 1, color: 0x3dff7a, alpha: a });
        for (let i = 0; i < c.pins; i++) {
          const px = c.x + (c.w / c.pins) * (i + 0.5);
          const py = c.y + (c.h / c.pins) * (i + 0.5);
          boardG.rect(px - 1, c.y - 5, 2, 5);
          boardG.rect(px - 1, c.y + c.h, 2, 5);
          boardG.rect(c.x - 5, py - 1, 5, 2);
          boardG.rect(c.x + c.w, py - 1, 5, 2);
        }
        boardG.fill({ color: 0x3dff7a, alpha: a * 0.8 });
      };
      for (const c of plan.smallChips) chip(c, 0.07);
      chip(plan.chip, 0.09);
      // Two soft colour washes, as on the canvas board.
      boardG.circle(width * 0.25, height * 0.3, Math.max(width, height) * 0.4);
      boardG.fill({ color: 0x3dff7a, alpha: 0.03 });
      boardG.circle(width * 0.78, height * 0.7, Math.max(width, height) * 0.4);
      boardG.fill({ color: 0x4de2ff, alpha: 0.025 });
    },
    begin(shakeX, shakeY) {
      root.position.set(shakeX, shakeY);
      addG.clear();
      normG.clear();
      spriteUsed = 0;
      textUsed = 0;
    },
    line(x1, y1, x2, y2, width, colour, alpha, additive, dashed) {
      const g = pick(additive);
      if (dashed) {
        const len = Math.hypot(x2 - x1, y2 - y1);
        const n = Math.max(1, Math.floor(len / (DASH * 2)));
        for (let i = 0; i < n; i++) {
          const a = (i * DASH * 2) / len;
          const b = Math.min(1, (i * DASH * 2 + DASH) / len);
          g.moveTo(x1 + (x2 - x1) * a, y1 + (y2 - y1) * a);
          g.lineTo(x1 + (x2 - x1) * b, y1 + (y2 - y1) * b);
        }
      } else {
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
      }
      g.stroke({ width, color: toHex(colour), alpha, cap: "round" });
    },
    disc(x, y, r, colour, alpha, additive) {
      pick(additive)
        .circle(x, y, r)
        .fill({ color: toHex(colour), alpha });
    },
    ring(x, y, r, width, colour, alpha, additive) {
      pick(additive)
        .circle(x, y, r)
        .stroke({ width, color: toHex(colour), alpha });
    },
    rect(x, y, w, h, colour, alpha, additive) {
      pick(additive)
        .rect(x, y, w, h)
        .fill({ color: toHex(colour), alpha });
    },
    poly(points, colour, alpha) {
      normG.poly(points).fill({ color: toHex(colour), alpha });
    },
    glow(x, y, sz, colour, alpha) {
      let s = sprites[spriteUsed];
      if (!s) {
        s = new PIXI.Sprite(glowTexture);
        s.anchor.set(0.5);
        sprites.push(s);
        glowLayer.addChild(s);
      }
      spriteUsed++;
      s.visible = true;
      s.position.set(x, y);
      s.width = s.height = sz * 2;
      s.tint = toHex(colour);
      s.alpha = alpha;
    },
    text(str, x, y, colour, alpha) {
      let t = texts[textUsed];
      if (!t) {
        t = new PIXI.Text({
          text: "",
          style: { fontFamily: "ui-monospace,Menlo,monospace", fontSize: 11 },
        });
        t.anchor.set(0.5);
        texts.push(t);
        textLayer.addChild(t);
      }
      textUsed++;
      t.visible = true;
      t.text = str;
      t.position.set(x, y);
      t.style.fill = toHex(colour);
      t.alpha = alpha;
    },
    end() {
      for (let i = spriteUsed; i < sprites.length; i++) {
        const s = sprites[i];
        if (s) s.visible = false;
      }
      for (let i = textUsed; i < texts.length; i++) {
        const t = texts[i];
        if (t) t.visible = false;
      }
      app.render();
    },
    async snapshot() {
      if (destroyed) throw new Error("renderer is not mounted");
      app.render();
      const url = await app.renderer.extract.base64({
        target: app.stage,
        format: "png",
      });
      return dataUrlToBlob(url);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      canvas.remove();
      app.destroy(true, { children: true, texture: true });
    },
  };
  return gfx;
};

export type { Colour };

import type * as T from "three";
import type { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import type { BoardPlan } from "../../canvas/src/background";
import type { Cell } from "../../canvas/src/mascot";
import { applyDrag, newOrbit, orbitAngles } from "./orbit";
import {
  type Colour,
  type MarkKind,
  parseColour,
  type Surface,
  type SurfaceFactory,
} from "./surface";

const MAX_SEGMENTS = 4096;
const FOV = 38;
const MARK_KINDS: MarkKind[] = [
  "cross",
  "square",
  "ring",
  "chip",
  "diamond",
  "bolt",
];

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

interface Pool<O> {
  items: O[];
  used: number;
}

/**
 * Builds the three.js surface. three.js is imported here and nowhere else (post-processing
 * addons load only on high quality), so it ships as its own chunk.
 */
export const createThreeSurface: SurfaceFactory = async (host, size) => {
  const doc = host.ownerDocument;
  if (!webglAvailable(doc)) throw new Error("WebGL is not available");
  const THREE: typeof T = await import("three");

  let renderer: T.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
  } catch (err) {
    throw new Error(`WebGL could not start: ${String(err)}`);
  }
  let width = size.width;
  let height = size.height;
  renderer.setPixelRatio(size.dpr);
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x05080a, 1);
  const canvas = renderer.domElement;
  canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab";
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, width / height, 1, 5000);
  const world = new THREE.Group();
  scene.add(world);
  const caseGroup = new THREE.Group();
  const boardGroup = new THREE.Group();
  world.add(caseGroup, boardGroup);

  // ---- colour cache: sRGB strings to linear working colours, built once each
  const colours = new Map<Colour, T.Color>();
  const col = (c: Colour): T.Color => {
    let v = colours.get(c);
    if (!v) {
      const [r, g, b] = parseColour(c);
      v = new THREE.Color().setRGB(
        r / 255,
        g / 255,
        b / 255,
        THREE.SRGBColorSpace,
      );
      colours.set(c, v);
    }
    return v;
  };

  // ---- textures drawn once
  const textures: T.Texture[] = [];
  const makeTexture = (
    px: number,
    draw: (ctx: CanvasRenderingContext2D, px: number) => void,
    nearest = false,
  ): T.CanvasTexture => {
    const c = doc.createElement("canvas");
    c.width = c.height = px;
    const ctx = c.getContext("2d");
    if (ctx) draw(ctx, px);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    if (nearest) {
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
    }
    textures.push(tex);
    return tex;
  };
  const white = "rgba(255,255,255,1)";
  const markDraw: Record<
    MarkKind,
    (ctx: CanvasRenderingContext2D, px: number) => void
  > = {
    cross: (ctx, p) => {
      ctx.strokeStyle = white;
      ctx.lineWidth = p * 0.14;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(p * 0.15, p * 0.15);
      ctx.lineTo(p * 0.85, p * 0.85);
      ctx.moveTo(p * 0.85, p * 0.15);
      ctx.lineTo(p * 0.15, p * 0.85);
      ctx.stroke();
    },
    square: (ctx, p) => {
      ctx.fillStyle = white;
      ctx.fillRect(p * 0.15, p * 0.15, p * 0.7, p * 0.7);
    },
    ring: (ctx, p) => {
      ctx.strokeStyle = white;
      ctx.lineWidth = p * 0.12;
      ctx.beginPath();
      ctx.arc(p / 2, p / 2, p * 0.36, 0, Math.PI * 2);
      ctx.stroke();
    },
    chip: (ctx, p) => {
      ctx.fillStyle = white;
      ctx.fillRect(p * 0.15, p * 0.15, p * 0.7, p * 0.7);
      ctx.clearRect(p * 0.15, p * 0.33, p * 0.7, p * 0.1);
      ctx.clearRect(p * 0.15, p * 0.56, p * 0.7, p * 0.1);
    },
    diamond: (ctx, p) => {
      ctx.fillStyle = white;
      ctx.beginPath();
      ctx.moveTo(p / 2, p * 0.08);
      ctx.lineTo(p * 0.92, p / 2);
      ctx.lineTo(p / 2, p * 0.92);
      ctx.lineTo(p * 0.08, p / 2);
      ctx.closePath();
      ctx.fill();
    },
    bolt: (ctx, p) => {
      ctx.fillStyle = white;
      ctx.fillRect(p * 0.4, p * 0.1, p * 0.2, p * 0.8);
      ctx.fillRect(p * 0.1, p * 0.4, p * 0.8, p * 0.2);
    },
  };
  const glowTex = makeTexture(64, (ctx, p) => {
    const gr = ctx.createRadialGradient(p / 2, p / 2, 0, p / 2, p / 2, p / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.35, "rgba(255,255,255,.35)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, p, p);
  });
  const dotTex = makeTexture(32, (ctx, p) => {
    const gr = ctx.createRadialGradient(p / 2, p / 2, 0, p / 2, p / 2, p / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.7, "rgba(255,255,255,1)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, p, p);
  });
  const ringTex = makeTexture(64, (ctx, p) => {
    ctx.strokeStyle = white;
    ctx.lineWidth = p * 0.05;
    ctx.beginPath();
    ctx.arc(p / 2, p / 2, p * 0.46, 0, Math.PI * 2);
    ctx.stroke();
  });
  const markTex = {} as Record<MarkKind, T.CanvasTexture>;
  for (const k of MARK_KINDS) markTex[k] = makeTexture(64, markDraw[k]);

  // ---- sprite pools, one per look
  const sprites = new THREE.Group();
  world.add(sprites);
  const spriteMats: T.SpriteMaterial[] = [];
  const makePool = (map: T.Texture, additive: boolean): Pool<T.Sprite> => {
    const items: T.Sprite[] = [];
    const pool: Pool<T.Sprite> = { items, used: 0 };
    poolMakers.push(() => {
      const mat = new THREE.SpriteMaterial({
        map,
        transparent: true,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      spriteMats.push(mat);
      const s = new THREE.Sprite(mat);
      sprites.add(s);
      items.push(s);
      return s;
    });
    return pool;
  };
  const poolMakers: (() => T.Sprite)[] = [];
  const poolIndex = new Map<Pool<T.Sprite>, number>();
  const pools = {
    glow: makePool(glowTex, true),
    dot: makePool(dotTex, true),
    ring: makePool(ringTex, true),
  };
  const markPools = {} as Record<MarkKind, Pool<T.Sprite>>;
  for (const k of MARK_KINDS) markPools[k] = makePool(markTex[k], false);
  const allPools: Pool<T.Sprite>[] = [
    pools.glow,
    pools.dot,
    pools.ring,
    ...MARK_KINDS.map((k) => markPools[k]),
  ];
  for (const [i, p] of allPools.entries()) poolIndex.set(p, i);
  const place = (
    pool: Pool<T.Sprite>,
    x: number,
    y: number,
    z: number,
    sizePx: number,
    colour: Colour,
    alpha: number,
  ): void => {
    let s = pool.items[pool.used];
    if (!s) {
      const make = poolMakers[poolIndex.get(pool) ?? 0];
      if (!make) return;
      s = make();
    }
    pool.used++;
    s.visible = true;
    s.position.set(x, -y, z);
    s.scale.set(sizePx, sizePx, 1);
    const m = s.material;
    m.color.copy(col(colour));
    m.opacity = Math.max(0, Math.min(1, alpha));
  };

  // ---- neuron spheres
  const sphereGeo = new THREE.SphereGeometry(1, 14, 10);
  const sphereMats: T.MeshBasicMaterial[] = [];
  const spheres: Pool<T.Mesh> = { items: [], used: 0 };

  // ---- connections: one preallocated line buffer, drawn with a draw range
  const segPos = new Float32Array(MAX_SEGMENTS * 6);
  const segCol = new Float32Array(MAX_SEGMENTS * 6);
  const segGeo = new THREE.BufferGeometry();
  segGeo.setAttribute("position", new THREE.BufferAttribute(segPos, 3));
  segGeo.setAttribute("color", new THREE.BufferAttribute(segCol, 3));
  segGeo.setDrawRange(0, 0);
  const segMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const segments = new THREE.LineSegments(segGeo, segMat);
  segments.frustumCulled = false;
  world.add(segments);
  let segCount = 0;

  // ---- mascot sprite, rebuilt only when the cells change
  let mascotKey = "";
  let mascotTex: T.CanvasTexture | null = null;
  const mascotMat = new THREE.SpriteMaterial({
    transparent: true,
    depthWrite: false,
  });
  const mascotSprite = new THREE.Sprite(mascotMat);
  mascotSprite.visible = false;
  world.add(mascotSprite);
  let mascotUsed = false;

  // ---- text labels, one canvas per slot, redrawn only when the text changes
  interface Label {
    sprite: T.Sprite;
    tex: T.CanvasTexture;
    canvas: HTMLCanvasElement;
    key: string;
  }
  const labels: Pool<Label> = { items: [], used: 0 };

  // ---- the case and the board
  const caseMat = new THREE.LineBasicMaterial({
    color: col("47,122,74"),
    transparent: true,
    opacity: 0.55,
  });
  const panelMat = new THREE.MeshBasicMaterial({
    color: col("7,13,11"),
    side: THREE.BackSide,
  });
  const boardMat = new THREE.LineBasicMaterial({
    color: col("61,255,122"),
    transparent: true,
    opacity: 0.3,
  });
  let boardGeo: T.BufferGeometry | null = null;
  let caseGeos: T.BufferGeometry[] = [];

  function buildCase(): void {
    for (const g of caseGeos) g.dispose();
    caseGeos = [];
    caseGroup.clear();
    const depth = Math.min(width, height) * 0.8;
    const box = new THREE.BoxGeometry(width, height, depth);
    const edges = new THREE.EdgesGeometry(box);
    caseGeos.push(box, edges);
    const shell = new THREE.Mesh(box, panelMat);
    shell.renderOrder = -2;
    const frame = new THREE.LineSegments(edges, caseMat);
    // Side rails: a few ribs on the floor and ceiling, like the inside of a tower.
    const ribs: number[] = [];
    for (let i = 1; i < 6; i++) {
      const z = -depth / 2 + (depth * i) / 6;
      ribs.push(-width / 2, -height / 2, z, width / 2, -height / 2, z);
      ribs.push(-width / 2, height / 2, z, width / 2, height / 2, z);
    }
    const ribGeo = new THREE.BufferGeometry();
    ribGeo.setAttribute("position", new THREE.Float32BufferAttribute(ribs, 3));
    caseGeos.push(ribGeo);
    const ribLines = new THREE.LineSegments(ribGeo, caseMat);
    caseGroup.add(shell, frame, ribLines);
    boardGroup.position.set(0, 0, -depth / 2 + 0.5);
  }

  function fit(): void {
    camera.aspect = width / height;
    const d = height / 2 / Math.tan((FOV * Math.PI) / 360);
    camera.position.set(0, 0, d * 1.3);
    camera.far = d * 4;
    camera.updateProjectionMatrix();
  }
  buildCase();
  fit();

  // ---- bloom: loaded only on high quality
  let quality: "high" | "low" = "low";
  let composer: EffectComposer | null = null;
  let composerLoad = 0;
  async function enableBloom(): Promise<void> {
    const ticket = ++composerLoad;
    try {
      const [
        { EffectComposer },
        { RenderPass },
        { UnrealBloomPass },
        { OutputPass },
      ] = await Promise.all([
        import("three/addons/postprocessing/EffectComposer.js"),
        import("three/addons/postprocessing/RenderPass.js"),
        import("three/addons/postprocessing/UnrealBloomPass.js"),
        import("three/addons/postprocessing/OutputPass.js"),
      ]);
      if (ticket !== composerLoad || destroyed) return;
      const c = new EffectComposer(renderer);
      c.setPixelRatio(renderer.getPixelRatio());
      c.setSize(width, height);
      c.addPass(new RenderPass(scene, camera));
      c.addPass(
        new UnrealBloomPass(new THREE.Vector2(width, height), 0.7, 0.5, 0.2),
      );
      c.addPass(new OutputPass());
      composer = c;
    } catch {
      composer = null; // Plain rendering still works.
    }
  }
  function disableBloom(): void {
    composerLoad++;
    composer?.dispose();
    composer = null;
  }

  function paint(): void {
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  // ---- drag to rotate
  let orbit = newOrbit();
  let angles = { yaw: 0, pitch: 0 };
  let dragging: { id: number; x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => {
    dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.style.cursor = "grabbing";
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Not every pointer can be captured; the drag still works inside the canvas.
    }
  };
  const onMove = (e: PointerEvent) => {
    if (!dragging || dragging.id !== e.pointerId) return;
    orbit = applyDrag(
      orbit,
      e.clientX - dragging.x,
      e.clientY - dragging.y,
      width,
      height,
    );
    dragging.x = e.clientX;
    dragging.y = e.clientY;
  };
  const onUp = (e: PointerEvent) => {
    if (dragging?.id === e.pointerId) dragging = null;
    canvas.style.cursor = "grab";
  };
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);

  let destroyed = false;

  const surface: Surface = {
    resize(w, h, dpr) {
      width = w;
      height = h;
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      composer?.setPixelRatio(dpr);
      composer?.setSize(w, h);
      buildCase();
      fit();
    },
    setBoard(plan: BoardPlan, w: number, h: number) {
      boardGeo?.dispose();
      boardGroup.clear();
      const pts: number[] = [];
      const seg = (x1: number, y1: number, x2: number, y2: number) =>
        pts.push(x1 - w / 2, h / 2 - y1, 0, x2 - w / 2, h / 2 - y2, 0);
      const box = (x: number, y: number, bw: number, bh: number) => {
        seg(x, y, x + bw, y);
        seg(x + bw, y, x + bw, y + bh);
        seg(x + bw, y + bh, x, y + bh);
        seg(x, y + bh, x, y);
      };
      for (const g of plan.traces) {
        for (let i = 1; i < g.points.length; i++) {
          const a = g.points[i - 1];
          const b = g.points[i];
          if (a && b) seg(a[0], a[1], b[0], b[1]);
        }
      }
      for (const c of [...plan.smallChips, plan.chip]) {
        box(c.x, c.y, c.w, c.h);
        box(c.x + 4, c.y + 4, c.w - 8, c.h - 8);
        for (let i = 0; i < c.pins; i++) {
          const px = c.x + (c.w / c.pins) * (i + 0.5);
          const py = c.y + (c.h / c.pins) * (i + 0.5);
          seg(px, c.y - 5, px, c.y);
          seg(px, c.y + c.h, px, c.y + c.h + 5);
          seg(c.x - 5, py, c.x, py);
          seg(c.x + c.w, py, c.x + c.w + 5, py);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      boardGeo = geo;
      boardGroup.add(new THREE.LineSegments(geo, boardMat));
    },
    setQuality(q) {
      if (q === quality) return;
      quality = q;
      if (q === "high") void enableBloom();
      else disableBloom();
    },
    begin(shakeX, shakeY, yaw, pitch) {
      angles = orbitAngles(orbit, yaw, pitch);
      world.rotation.set(angles.pitch, angles.yaw, 0);
      world.position.set(shakeX, -shakeY, 0);
      segCount = 0;
      for (const p of allPools) p.used = 0;
      spheres.used = 0;
      labels.used = 0;
      mascotUsed = false;
    },
    edge(ax, ay, az, bx, by, bz, colour, alpha) {
      if (segCount >= MAX_SEGMENTS) return;
      const o = segCount * 6;
      segPos[o] = ax;
      segPos[o + 1] = -ay;
      segPos[o + 2] = az;
      segPos[o + 3] = bx;
      segPos[o + 4] = -by;
      segPos[o + 5] = bz;
      const c = col(colour);
      const k = Math.max(0, Math.min(1, alpha));
      segCol[o] = segCol[o + 3] = c.r * k;
      segCol[o + 1] = segCol[o + 4] = c.g * k;
      segCol[o + 2] = segCol[o + 5] = c.b * k;
      segCount++;
    },
    node(x, y, z, r, colour, alpha) {
      let m = spheres.items[spheres.used];
      if (!m) {
        const mat = new THREE.MeshBasicMaterial({ transparent: true });
        sphereMats.push(mat);
        m = new THREE.Mesh(sphereGeo, mat);
        world.add(m);
        spheres.items.push(m);
      }
      spheres.used++;
      m.visible = true;
      m.position.set(x, -y, z);
      m.scale.setScalar(r);
      const mat = m.material as T.MeshBasicMaterial;
      mat.color.copy(col(colour));
      mat.opacity = Math.max(0, Math.min(1, alpha));
    },
    glow(x, y, z, sz, colour, alpha) {
      place(pools.glow, x, y, z, sz * 2, colour, alpha);
    },
    dot(x, y, z, r, colour, alpha) {
      place(pools.dot, x, y, z, r * 2, colour, alpha);
    },
    ring(x, y, z, r, colour, alpha) {
      place(pools.ring, x, y, z, r * 2, colour, alpha);
    },
    mark(kind, x, y, z, r, colour, alpha) {
      place(markPools[kind], x, y, z, r * 2, colour, alpha);
    },
    mascot(key, cells: readonly Cell[], x, y, z, sz) {
      if (key !== mascotKey) {
        mascotKey = key;
        mascotTex?.dispose();
        const SCALE = 8;
        const c = doc.createElement("canvas");
        c.width = c.height = 9 * SCALE;
        const ctx = c.getContext("2d");
        if (ctx) {
          for (const cell of cells) {
            ctx.fillStyle = cell.fill;
            ctx.fillRect(
              cell.x * SCALE,
              cell.y * SCALE,
              cell.w * SCALE,
              cell.h * SCALE,
            );
          }
        }
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        // Crisp pixels: no smoothing when it is scaled up, and no mipmaps to blur it down.
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
        mascotTex = tex;
        mascotMat.map = tex;
        mascotMat.needsUpdate = true;
      }
      mascotUsed = true;
      mascotSprite.visible = true;
      mascotSprite.position.set(x, -y, z + 2);
      mascotSprite.scale.set(sz, sz, 1);
    },
    text(str, x, y, z, colour, alpha) {
      let l = labels.items[labels.used];
      if (!l) {
        const c = doc.createElement("canvas");
        c.width = 256;
        c.height = 48;
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
        });
        spriteMats.push(mat);
        const sprite = new THREE.Sprite(mat);
        sprites.add(sprite);
        textures.push(tex);
        l = { sprite, tex, canvas: c, key: "" };
        labels.items.push(l);
      }
      labels.used++;
      const key = `${str}|${colour}`;
      if (l.key !== key) {
        l.key = key;
        const ctx = l.canvas.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, 256, 48);
          const [r, g, b] = parseColour(colour);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.font = "26px ui-monospace,Menlo,monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(str, 128, 24);
        }
        l.tex.needsUpdate = true;
      }
      l.sprite.visible = true;
      l.sprite.position.set(x, -y, z + 2);
      l.sprite.scale.set(128, 24, 1);
      l.sprite.material.opacity = Math.max(0, Math.min(1, alpha));
    },
    end() {
      for (const p of allPools) {
        for (let i = p.used; i < p.items.length; i++) {
          const s = p.items[i];
          if (s) s.visible = false;
        }
      }
      for (let i = spheres.used; i < spheres.items.length; i++) {
        const m = spheres.items[i];
        if (m) m.visible = false;
      }
      for (let i = labels.used; i < labels.items.length; i++) {
        const l = labels.items[i];
        if (l) l.sprite.visible = false;
      }
      if (!mascotUsed) mascotSprite.visible = false;
      segGeo.setDrawRange(0, segCount * 2);
      const pa = segGeo.attributes.position;
      const ca = segGeo.attributes.color;
      if (pa) pa.needsUpdate = true;
      if (ca) ca.needsUpdate = true;
      paint();
    },
    async snapshot() {
      if (destroyed) throw new Error("renderer is not mounted");
      // Render and read in the same tick, so the drawing buffer is still full.
      paint();
      return dataUrlToBlob(canvas.toDataURL("image/png"));
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      disableBloom();
      canvas.remove();
      for (const g of caseGeos) g.dispose();
      boardGeo?.dispose();
      segGeo.dispose();
      sphereGeo.dispose();
      for (const m of [
        ...spriteMats,
        ...sphereMats,
        segMat,
        caseMat,
        panelMat,
        boardMat,
        mascotMat,
      ])
        m.dispose();
      for (const t of textures) t.dispose();
      mascotTex?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
  return surface;
};

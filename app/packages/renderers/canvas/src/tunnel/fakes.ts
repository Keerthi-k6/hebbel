/**
 * Test doubles for the tunnel: a fake canvas, a fake WebGL context and a fake
 * 2D context. No browser runs in the container, so these stand in for one.
 * Like a real canvas, a fake one that handed out one kind of context refuses
 * the other.
 */
import type { TunnelCanvas, TunnelEvent } from "./types";

export interface GLOptions {
  failCompile?: "vertex" | "fragment" | false;
  failLink?: boolean;
  throwOnDraw?: boolean;
}

export class FakeGL {
  VERTEX_SHADER = 0x8b31;
  FRAGMENT_SHADER = 0x8b30;
  COMPILE_STATUS = 0x8b81;
  LINK_STATUS = 0x8b82;
  ARRAY_BUFFER = 0x8892;
  STATIC_DRAW = 0x88e4;
  FLOAT = 0x1406;
  TEXTURE0 = 0x84c0;
  TEXTURE_2D = 0x0de1;
  RGBA = 0x1908;
  UNSIGNED_BYTE = 0x1401;
  TEXTURE_MIN_FILTER = 1;
  TEXTURE_MAG_FILTER = 2;
  TEXTURE_WRAP_S = 3;
  TEXTURE_WRAP_T = 4;
  LINEAR = 0x2601;
  REPEAT = 0x2901;
  TRIANGLES = 4;

  lost = false;
  draws = 0;
  loseContextCalls = 0;
  deleted: string[] = [];
  uniformCalls = 0;
  lastViewport: number[] = [];
  private shaderTypes = new Map<object, number>();

  constructor(private readonly opts: GLOptions = {}) {}

  createShader(type: number) {
    const s = { kind: "shader" };
    this.shaderTypes.set(s, type);
    return s;
  }
  shaderSource() {}
  compileShader() {}
  getShaderParameter(s: object) {
    const type = this.shaderTypes.get(s);
    if (this.opts.failCompile === "vertex" && type === this.VERTEX_SHADER)
      return false;
    if (this.opts.failCompile === "fragment" && type === this.FRAGMENT_SHADER)
      return false;
    return true;
  }
  getShaderInfoLog() {
    return "ERROR: 0:1: fake compile error";
  }
  deleteShader() {
    this.deleted.push("shader");
  }
  createProgram() {
    return { kind: "program" };
  }
  attachShader() {}
  linkProgram() {}
  getProgramParameter() {
    return !this.opts.failLink;
  }
  getProgramInfoLog() {
    return "fake link error";
  }
  deleteProgram() {
    this.deleted.push("program");
  }
  useProgram() {}
  createBuffer() {
    return { kind: "buffer" };
  }
  deleteBuffer() {
    this.deleted.push("buffer");
  }
  bindBuffer() {}
  bufferData() {}
  getAttribLocation() {
    return 0;
  }
  enableVertexAttribArray() {}
  vertexAttribPointer() {}
  getUniformLocation(_p: unknown, name: string) {
    return { name };
  }
  createTexture() {
    return { kind: "texture" };
  }
  deleteTexture() {
    this.deleted.push("texture");
  }
  activeTexture() {}
  bindTexture() {}
  texImage2D() {}
  texParameteri() {}
  uniform1i() {
    this.uniformCalls++;
  }
  uniform1f() {
    this.uniformCalls++;
  }
  uniform1fv() {
    this.uniformCalls++;
  }
  uniform2f() {
    this.uniformCalls++;
  }
  uniform3f() {
    this.uniformCalls++;
  }
  viewport(x: number, y: number, w: number, h: number) {
    this.lastViewport = [x, y, w, h];
  }
  drawArrays() {
    if (this.opts.throwOnDraw) throw new Error("fake draw failure");
    this.draws++;
  }
  isContextLost() {
    return this.lost;
  }
  getExtension(name: string) {
    if (name !== "WEBGL_lose_context") return null;
    return {
      loseContext: () => {
        this.loseContextCalls++;
        this.lost = true;
      },
    };
  }
}

export class Fake2D {
  calls: Record<string, number> = {};
  globalAlpha = 1;
  fillStyle: unknown = "";
  strokeStyle: unknown = "";
  lineWidth = 1;
  lineCap = "butt";
  globalCompositeOperation = "source-over";
  gradients = 0;
  /** Every arc that was filled, with the fill style and alpha at the time. */
  filledArcs: {
    x: number;
    y: number;
    r: number;
    fill: unknown;
    alpha: number;
  }[] = [];
  private arcOpen: { x: number; y: number; r: number } | null = null;
  private hit(n: string) {
    this.calls[n] = (this.calls[n] ?? 0) + 1;
  }
  count(n: string) {
    return this.calls[n] ?? 0;
  }
  save() {
    this.hit("save");
  }
  restore() {
    this.hit("restore");
  }
  translate() {
    this.hit("translate");
  }
  rotate() {
    this.hit("rotate");
  }
  scale(x = 1, y = 1) {
    this.scales.push([x, y]);
    this.hit("scale");
  }
  /** Every fillRect as [x, y, w, h]. */
  rects: number[][] = [];
  /** The fill style of every fillRect, parallel to rects. */
  rectStyles: unknown[] = [];
  /** The global alpha of every fillRect, parallel to rects. */
  rectAlphas: number[] = [];
  /** Every scale call as [x, y]. */
  scales: number[][] = [];
  fillRect(x = 0, y = 0, w = 0, h = 0) {
    this.rects.push([x, y, w, h]);
    this.rectStyles.push(this.fillStyle);
    this.rectAlphas.push(this.globalAlpha);
    this.hit("fillRect");
  }
  beginPath() {
    this.arcOpen = null;
    this.hit("beginPath");
  }
  moveTo() {
    this.hit("moveTo");
  }
  lineTo() {
    this.hit("lineTo");
  }
  arc(x = 0, y = 0, r = 0) {
    this.arcOpen = { x, y, r };
    this.hit("arc");
  }
  closePath() {
    this.hit("closePath");
  }
  fill() {
    if (this.arcOpen) {
      this.filledArcs.push({
        ...this.arcOpen,
        fill: this.fillStyle,
        alpha: this.globalAlpha,
      });
      this.arcOpen = null;
    }
    this.hit("fill");
  }
  stroke() {
    this.hit("stroke");
  }
  createRadialGradient() {
    this.gradients++;
    return { addColorStop() {} };
  }
}

export interface CanvasOptions {
  gl?: FakeGL | null;
  glThrows?: boolean;
  has2d?: boolean;
}

export class FakeParent {
  children: unknown[] = [];
  insertBefore(node: unknown) {
    this.children.push(node);
  }
  removeChild(node: unknown) {
    this.children = this.children.filter((c) => c !== node);
  }
}

export class FakeCanvas implements TunnelCanvas {
  width = 300;
  height = 150;
  className = "tunnel";
  style = { cssText: "position:fixed", display: "" };
  parentNode: FakeParent | null = new FakeParent();
  nextSibling = null;
  ctx2d = new Fake2D();
  requests: string[] = [];
  listeners = new Map<string, Set<(e: TunnelEvent) => void>>();
  attrs: Record<string, string> = {};
  private kind: "webgl" | "2d" | null = null;

  constructor(public opts: CanvasOptions = {}) {}

  getContext(id: string) {
    this.requests.push(id);
    if (id === "webgl") {
      if (this.opts.glThrows) throw new Error("webgl blocked");
      if (!this.opts.gl || this.kind === "2d") return null;
      this.kind = "webgl";
      return this.opts.gl;
    }
    if (id === "2d") {
      if (this.opts.has2d === false || this.kind === "webgl") return null;
      this.kind = "2d";
      return this.ctx2d;
    }
    return null;
  }
  addEventListener(type: string, l: (e: TunnelEvent) => void) {
    const set = this.listeners.get(type) ?? new Set<(e: TunnelEvent) => void>();
    this.listeners.set(type, set);
    set.add(l);
  }
  removeEventListener(type: string, l: (e: TunnelEvent) => void) {
    this.listeners.get(type)?.delete(l);
  }
  setAttribute(n: string, v: string) {
    this.attrs[n] = v;
  }
  listenerCount(type: string) {
    return this.listeners.get(type)?.size ?? 0;
  }
  fire(type: string) {
    const e = {
      prevented: false,
      preventDefault() {
        this.prevented = true;
      },
    };
    for (const l of [...(this.listeners.get(type) ?? [])]) l(e);
    return e;
  }
}

/** A manual clock in ms. */
export class FakeClock {
  t = 1000;
  now = () => this.t;
  tick(ms: number) {
    this.t += ms;
  }
}

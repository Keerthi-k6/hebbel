import type { Backend } from "./backend";
import { setCanvasSize } from "./backend";
import { buildFaceTexture, FACE_SIZE, PLAIN_FACE } from "./face-texture";
import type { Frame } from "./frame";
import { FRAGMENT_SHADER, UNIFORM_NAMES, VERTEX_SHADER } from "./shader";
import type {
  FaceCell,
  TunnelCanvas,
  TunnelEvent,
  TunnelFailure,
  TunnelLook,
} from "./types";
import { DEFAULT_FACE_SPAN } from "./types";
import { buildWallTexture, WALL_SIZE } from "./wall-texture";

type GL = WebGLRenderingContext;
type Uniforms = Record<
  (typeof UNIFORM_NAMES)[number],
  WebGLUniformLocation | null
>;

/** Where the three route lines sit around the wall, as a fraction of a turn. */
const ROUTE_U = new Float32Array([0.08, 0.41, 0.74]);

export type GlResult =
  | { ok: true; backend: Backend }
  | { ok: false; failure: TunnelFailure; released: boolean };

/** Give the GPU context back as early as the browser allows. Never throws. */
export function releaseContext(gl: GL): void {
  try {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    // Nothing more to do: the context is going away either way.
  }
}

function describe(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Try to build the WebGL backend on `canvas`. It never throws: a failure comes
 * back as a value. `released` says the canvas now holds a (lost) WebGL context,
 * so it cannot hand out a 2D one.
 */
export function createGlBackend(
  canvas: TunnelCanvas,
  onLost: () => void,
): GlResult {
  let gl: GL | null = null;
  try {
    const attrs = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
    };
    gl = (canvas.getContext("webgl", attrs) as GL | null) ?? null;
  } catch (e) {
    return {
      ok: false,
      failure: { reason: "no-webgl", message: describe(e) },
      released: false,
    };
  }
  if (!gl)
    return {
      ok: false,
      failure: { reason: "no-webgl", message: "WebGL is not available" },
      released: false,
    };
  const ctx: GL = gl;

  const fail = (reason: TunnelFailure["reason"], message: string): GlResult => {
    releaseContext(ctx);
    return { ok: false, failure: { reason, message }, released: true };
  };

  let program: WebGLProgram | null = null;
  let vs: WebGLShader | null = null;
  let fs: WebGLShader | null = null;
  let buffer: WebGLBuffer | null = null;
  let texture: WebGLTexture | null = null;
  let faceTexture: WebGLTexture | null = null;
  const u = {} as Uniforms;

  const cleanup = () => {
    try {
      if (texture) ctx.deleteTexture(texture);
      if (faceTexture) ctx.deleteTexture(faceTexture);
      if (buffer) ctx.deleteBuffer(buffer);
      if (program) ctx.deleteProgram(program);
      if (vs) ctx.deleteShader(vs);
      if (fs) ctx.deleteShader(fs);
    } catch {
      // Ignored: a lost context rejects deletes quietly or throws, both are fine here.
    }
    texture = faceTexture = buffer = program = vs = fs = null;
  };

  const uploadFace = (cells: readonly FaceCell[]) => {
    ctx.activeTexture(ctx.TEXTURE1);
    ctx.bindTexture(ctx.TEXTURE_2D, faceTexture);
    ctx.texImage2D(
      ctx.TEXTURE_2D,
      0,
      ctx.RGBA,
      FACE_SIZE,
      FACE_SIZE,
      0,
      ctx.RGBA,
      ctx.UNSIGNED_BYTE,
      buildFaceTexture(cells.length > 0 ? cells : PLAIN_FACE),
    );
    ctx.activeTexture(ctx.TEXTURE0);
  };

  try {
    const compile = (type: number, src: string): WebGLShader | null => {
      const s = ctx.createShader(type);
      if (!s) return null;
      ctx.shaderSource(s, src);
      ctx.compileShader(s);
      if (!ctx.getShaderParameter(s, ctx.COMPILE_STATUS)) {
        const log = ctx.getShaderInfoLog(s) ?? "";
        ctx.deleteShader(s);
        throw new CompileError(log);
      }
      return s;
    };
    vs = compile(ctx.VERTEX_SHADER, VERTEX_SHADER);
    fs = compile(ctx.FRAGMENT_SHADER, FRAGMENT_SHADER);
    program = ctx.createProgram();
    if (!vs || !fs || !program)
      throw new CompileError("could not create shader objects");
    ctx.attachShader(program, vs);
    ctx.attachShader(program, fs);
    ctx.linkProgram(program);
    if (!ctx.getProgramParameter(program, ctx.LINK_STATUS)) {
      throw new LinkError(ctx.getProgramInfoLog(program) ?? "link failed");
    }
    ctx.useProgram(program);

    buffer = ctx.createBuffer();
    ctx.bindBuffer(ctx.ARRAY_BUFFER, buffer);
    ctx.bufferData(
      ctx.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      ctx.STATIC_DRAW,
    );
    const loc = ctx.getAttribLocation(program, "aP");
    ctx.enableVertexAttribArray(loc);
    ctx.vertexAttribPointer(loc, 2, ctx.FLOAT, false, 0, 0);

    for (const name of UNIFORM_NAMES)
      u[name] = ctx.getUniformLocation(program, name);

    texture = ctx.createTexture();
    ctx.activeTexture(ctx.TEXTURE0);
    ctx.bindTexture(ctx.TEXTURE_2D, texture);
    ctx.texImage2D(
      ctx.TEXTURE_2D,
      0,
      ctx.RGBA,
      WALL_SIZE,
      WALL_SIZE,
      0,
      ctx.RGBA,
      ctx.UNSIGNED_BYTE,
      buildWallTexture(),
    );
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.REPEAT);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.REPEAT);
    ctx.uniform1i(u.uWall, 0);
    // The traveller's face lives on texture unit 1: no filtering, so the pixels stay square.
    faceTexture = ctx.createTexture();
    ctx.activeTexture(ctx.TEXTURE1);
    ctx.bindTexture(ctx.TEXTURE_2D, faceTexture);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.NEAREST);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.NEAREST);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
    uploadFace(PLAIN_FACE);
    ctx.uniform1i(u.uFace, 1);
    ctx.activeTexture(ctx.TEXTURE0);
    ctx.uniform1fv(u.uRouteU, ROUTE_U);
  } catch (e) {
    cleanup();
    const reason =
      e instanceof CompileError
        ? "shader-compile"
        : e instanceof LinkError
          ? "shader-link"
          : "draw-error";
    return fail(reason, describe(e));
  }

  const onContextLost = (e: TunnelEvent) => {
    e.preventDefault?.();
    onLost();
  };
  canvas.addEventListener?.("webglcontextlost", onContextLost);
  let disposed = false;
  let faceSpan = DEFAULT_FACE_SPAN;

  const backend: Backend = {
    kind: "webgl",
    canvas,
    setBackingSize(w, h) {
      setCanvasSize(canvas, w, h);
    },
    lookChanged() {
      // The look is read each frame from the shared look object.
    },
    faceChanged(cells, span) {
      faceSpan = span;
      if (disposed || ctx.isContextLost()) return;
      uploadFace(cells);
    },
    render(f: Frame, look: TunnelLook) {
      if (ctx.isContextLost())
        throw new ContextLostError("WebGL context is lost");
      const w = canvas.width;
      const h = canvas.height;
      ctx.viewport(0, 0, w, h);
      ctx.uniform2f(u.uRes, w, h);
      // Shake moves the vanishing point, in backing pixels.
      ctx.uniform2f(u.uCenter, w / 2 + f.shakeX, h / 2 + f.shakeY);
      ctx.uniform1f(u.uTime, f.time);
      ctx.uniform1f(u.uTravel, f.travel);
      ctx.uniform1f(u.uBuilt, f.built);
      ctx.uniform1f(u.uStretch, f.stretch);
      ctx.uniform1f(u.uBright, f.brightness);
      ctx.uniform1f(u.uContrast, f.contrast);
      ctx.uniform1f(u.uK, f.k);
      ctx.uniform1f(u.uRoll, f.roll);
      ctx.uniform1f(u.uFlare, f.flare);
      ctx.uniform1f(u.uDead, f.dead);
      ctx.uniform1f(u.uTrav, f.travSize);
      ctx.uniform1f(u.uStreaks, f.streaks);
      ctx.uniform1f(u.uFaceSpan, faceSpan);
      ctx.uniform3f(u.uTier, look.color[0], look.color[1], look.color[2]);
      ctx.uniform1fv(u.uLayerV, f.layerV);
      ctx.uniform1f(u.uLayerN, f.layerCount);
      ctx.drawArrays(ctx.TRIANGLES, 0, 3);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener?.("webglcontextlost", onContextLost);
      cleanup();
      releaseContext(ctx);
    },
  };
  return { ok: true, backend };
}

export class ContextLostError extends Error {}
class CompileError extends Error {}
class LinkError extends Error {}

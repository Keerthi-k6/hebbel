import type { Backend } from "./backend";
import type { Ctx2D } from "./canvas-tunnel";
import { createCanvasBackend } from "./canvas-tunnel";
import { type ChasePainter, createChasePainter } from "./chase-scene";
import { boundSpan } from "./face-texture";
import { Frame } from "./frame";
import { ContextLostError, createGlBackend } from "./gl-tunnel";
import { FrameTimes, ResolutionScaler } from "./quality";
import type {
  ChaseSetup,
  FaceCell,
  FramePercentiles,
  Tunnel,
  TunnelCanvas,
  TunnelFailure,
  TunnelKind,
  TunnelLook,
  TunnelOptions,
  TunnelQuality,
  TunnelState,
} from "./types";
import {
  applyLook,
  bound,
  DEFAULT_FACE_SPAN,
  DEFAULT_LOOK,
  MAX_BACKING_SIZE,
  MAX_CSS_SIZE,
  MAX_DPR,
} from "./types";

type MutableLook = TunnelLook & { color: [number, number, number] };

function defaultNow(): () => number {
  return typeof performance !== "undefined" &&
    typeof performance.now === "function"
    ? () => performance.now()
    : () => Date.now();
}

function defaultReducedMotion(): boolean {
  try {
    const mm = (
      globalThis as { matchMedia?: (q: string) => { matches: boolean } }
    ).matchMedia;
    return typeof mm === "function"
      ? mm("(prefers-reduced-motion: reduce)").matches === true
      : false;
  } catch {
    return false;
  }
}

function defaultCreateCanvas(): TunnelCanvas | null {
  const d = (
    globalThis as { document?: { createElement(tag: string): unknown } }
  ).document;
  return d && typeof d.createElement === "function"
    ? (d.createElement("canvas") as TunnelCanvas)
    : null;
}

/** A backend that draws nothing, for the rare page where even 2D is missing. */
function nullBackend(canvas: TunnelCanvas): Backend {
  return {
    kind: "2d",
    canvas,
    setBackingSize() {},
    lookChanged() {},
    faceChanged() {},
    render() {},
    dispose() {},
  };
}

class TunnelController implements Tunnel {
  private backend: Backend;
  private readonly look: MutableLook = {
    ...DEFAULT_LOOK,
    color: [...DEFAULT_LOOK.color],
  };
  private readonly frame = new Frame();
  private readonly scaler: ResolutionScaler;
  private readonly times = new FrameTimes();
  private readonly lastState: TunnelState = {
    progress: 0,
    litDepth: 0,
    deadEnd: false,
  };
  private readonly now: () => number;
  private readonly createCanvas: () => TunnelCanvas | null;
  private readonly original: TunnelCanvas;
  private spare: TunnelCanvas | null = null;
  /** The chase scene's own canvas, when the original is bound to WebGL. */
  private chaseSpare: TunnelCanvas | null = null;
  private originalDisplay = "";
  private cssW: number;
  private cssH: number;
  private dpr = 1;
  private reduced: boolean;
  private quality: TunnelQuality;
  private lastNow = Number.NaN;
  private hasFrame = false;
  private reported = false;
  private disposed = false;
  private face: readonly FaceCell[] = [];
  private faceSpan = DEFAULT_FACE_SPAN;
  /** The Follow the signal scene, made on first use. It draws on a 2D context (D-068). */
  private chasePainter: ChasePainter | null = null;
  /** Whether the last frame drew the chase scene rather than the warp. */
  private chaseOn = false;
  readonly debug: (() => FramePercentiles) | undefined;

  constructor(
    canvas: TunnelCanvas,
    private readonly options: TunnelOptions,
  ) {
    this.original = canvas;
    this.now = options.now ?? defaultNow();
    this.createCanvas = options.createCanvas ?? defaultCreateCanvas;
    this.scaler = new ResolutionScaler(options.scaler);
    this.quality = options.quality === "low" ? "low" : "normal";
    this.reduced =
      typeof options.reducedMotion === "boolean"
        ? options.reducedMotion
        : defaultReducedMotion();
    this.cssW = bound(canvas.width, 1, MAX_CSS_SIZE, 300);
    this.cssH = bound(canvas.height, 1, MAX_CSS_SIZE, 150);
    this.debug = options.debug
      ? () => this.times.percentiles(this.currentScale())
      : undefined;

    if (this.quality === "low" || this.reduced) {
      this.backend = this.make2d(false);
    } else {
      const r = createGlBackend(canvas, () =>
        this.fallback({
          reason: "context-lost",
          message: "WebGL context was lost",
        }),
      );
      if (r.ok) {
        this.backend = r.backend;
      } else {
        this.report(r.failure);
        this.backend = this.make2d(r.released);
      }
    }
    this.backend.lookChanged(this.look);
    this.backend.faceChanged(this.face, this.faceSpan);
    this.applySize();
  }

  get kind(): TunnelKind {
    return this.backend.kind;
  }

  get canvas(): TunnelCanvas {
    // During a chase frame the chase canvas is the one the host shows and fades.
    return this.chaseOn && this.chasePainter
      ? this.chasePainter.canvas
      : this.backend.canvas;
  }

  setLook(look: Partial<TunnelLook>): void {
    if (this.disposed) return;
    this.mergeLook(look);
  }

  setFace(cells: readonly FaceCell[], span?: number): void {
    if (this.disposed) return;
    this.face = Array.isArray(cells) ? cells : [];
    this.faceSpan = boundSpan(span);
    this.backend.faceChanged(this.face, this.faceSpan);
    this.chasePainter?.setFace(this.face);
    this.redraw();
  }

  setChase(setup: ChaseSetup | null): void {
    if (this.disposed) return;
    if (setup && !this.chasePainter)
      this.chasePainter = this.makeChasePainter();
    this.chasePainter?.setSetup(setup);
  }

  /** Apply a look patch. The backend rebuilds its cached colours only when the colour moved. */
  private mergeLook(patch: Partial<TunnelLook> | undefined): void {
    if (!patch) return;
    const c = this.look.color;
    const r = c[0];
    const g = c[1];
    const b = c[2];
    applyLook(this.look, patch);
    if (c[0] !== r || c[1] !== g || c[2] !== b)
      this.backend.lookChanged(this.look);
  }

  resize(width: number, height: number, dpr: number): void {
    if (this.disposed) return;
    this.cssW = Math.round(bound(width, 1, MAX_CSS_SIZE, this.cssW));
    this.cssH = Math.round(bound(height, 1, MAX_CSS_SIZE, this.cssH));
    this.dpr = bound(dpr, 0.5, MAX_DPR, this.dpr);
    this.applySize();
    this.redraw();
  }

  setQuality(quality: TunnelQuality): void {
    if (this.disposed || (quality !== "low" && quality !== "normal")) return;
    this.quality = quality;
    if (quality === "low") this.fallback(null);
  }

  draw(state: TunnelState): void {
    if (this.disposed) return;
    const t = this.now();
    let dt =
      Number.isFinite(t) && Number.isFinite(this.lastNow)
        ? t - this.lastNow
        : 16;
    if (!(dt >= 0)) dt = 16;
    if (Number.isFinite(t)) this.lastNow = t;
    if (this.options.debug) this.times.record(dt);

    this.mergeLook(state?.look);
    this.lastState.progress = state?.progress;
    this.lastState.litDepth = state?.litDepth;
    this.lastState.deadEnd = state?.deadEnd === true;
    this.lastState.layers = state?.layers;

    const chase = state?.chase;
    if (chase && this.chasePainter) {
      // The Follow the signal scene replaces the warp for this frame (D-068). It is plain
      // 2D, so it works with or without WebGL; a draw error is swallowed like the 2D warp's.
      this.switchChase(true);
      try {
        this.chasePainter.draw(
          chase,
          this.look,
          dt,
          this.reduced,
          this.quality === "low",
        );
      } catch {
        // One bad frame must not break the batch.
      }
      return;
    }
    this.switchChase(false);

    if (this.backend.kind === "webgl" && this.scaler.update(dt))
      this.applySize();
    const c = this.backend.canvas;
    this.frame.update(
      this.look,
      this.lastState,
      dt,
      this.reduced,
      Math.min(c.width, c.height),
    );
    this.hasFrame = true;
    this.redraw();
  }

  /** Show the chase canvas or the warp canvas, hiding the other, so only one is ever visible. */
  private switchChase(on: boolean): void {
    if (this.chaseOn === on) return;
    this.chaseOn = on;
    const show = this.canvas;
    const hide = on ? this.backend.canvas : this.chasePainter?.canvas;
    try {
      if (hide?.style && hide !== show) hide.style.display = "none";
      if (on && show.style) show.style.display = "block";
    } catch {
      // A canvas that cannot be styled still draws; the host keeps it hidden.
    }
  }

  /**
   * Make the chase painter. It prefers the original canvas when that can still give a 2D
   * context (the 2D warp backend's canvas); a WebGL-bound canvas cannot, so it takes a spare.
   */
  private makeChasePainter(): ChasePainter | null {
    let canvas: TunnelCanvas | null = this.original;
    let ctx: Ctx2D | null = this.get2d(this.original);
    if (!ctx) {
      // A WebGL-bound canvas cannot give a 2D context, so the chase scene takes its own spare.
      canvas = this.chaseSpare ?? this.newSpareCanvas();
      this.chaseSpare = canvas;
      ctx = canvas ? this.get2d(canvas) : null;
    }
    if (!canvas || !ctx) return null;
    const painter = createChasePainter(canvas, ctx);
    painter.setFace(this.face);
    const s = this.currentScale() * this.dpr;
    painter.setBackingSize(
      Math.round(bound(this.cssW * s, 1, MAX_BACKING_SIZE, 1)),
      Math.round(bound(this.cssH * s, 1, MAX_BACKING_SIZE, 1)),
    );
    return painter;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.chasePainter?.dispose();
    this.chasePainter = null;
    this.backend.dispose();
    this.removeSpare();
  }

  private currentScale(): number {
    return this.backend.kind === "webgl" ? this.scaler.scale : 1;
  }

  private applySize(): void {
    const s = this.currentScale() * this.dpr;
    const w = Math.round(bound(this.cssW * s, 1, MAX_BACKING_SIZE, 1));
    const h = Math.round(bound(this.cssH * s, 1, MAX_BACKING_SIZE, 1));
    this.backend.setBackingSize(w, h);
    this.chasePainter?.setBackingSize(w, h);
  }

  /** Render the current frame. A failure in GL switches to 2D; a failure in 2D is swallowed. */
  private redraw(): void {
    if (!this.hasFrame) return;
    try {
      this.backend.render(this.frame, this.look);
    } catch (e) {
      if (this.backend.kind === "webgl") {
        this.fallback({
          reason: e instanceof ContextLostError ? "context-lost" : "draw-error",
          message: e instanceof Error ? e.message : String(e),
        });
      }
    }
  }

  private report(failure: TunnelFailure): void {
    if (this.reported) return;
    this.reported = true;
    try {
      this.options.onFailure?.(failure);
    } catch {
      // A callback that throws must not break drawing.
    }
  }

  /** Switch to 2D in the middle of a flight and draw the last frame at once, so nothing goes blank. */
  private fallback(failure: TunnelFailure | null): void {
    if (this.disposed || this.backend.kind === "2d") return;
    if (failure) this.report(failure);
    this.backend.dispose();
    this.backend = this.make2d(true);
    this.backend.lookChanged(this.look);
    this.backend.faceChanged(this.face, this.faceSpan);
    this.applySize();
    this.redraw();
  }

  /**
   * Build the 2D backend. A canvas that ever held a WebGL context cannot give
   * out a 2D one, so `needFresh` asks for a spare canvas placed in its spot.
   */
  private make2d(needFresh: boolean): Backend {
    if (!needFresh) {
      const ctx = this.get2d(this.original);
      if (ctx) return createCanvasBackend(this.original, ctx);
    }
    const fresh = this.freshCanvas();
    const ctx = fresh ? this.get2d(fresh) : null;
    if (fresh && ctx) return createCanvasBackend(fresh, ctx);
    return nullBackend(fresh ?? this.original);
  }

  private get2d(canvas: TunnelCanvas): Ctx2D | null {
    try {
      return (canvas.getContext("2d") as Ctx2D | null) ?? null;
    } catch {
      return null;
    }
  }

  private freshCanvas(): TunnelCanvas | null {
    if (this.spare) return this.spare;
    const fresh = this.newSpareCanvas();
    if (!fresh) return null;
    this.spare = fresh;
    try {
      if (this.original.style) {
        this.originalDisplay = this.original.style.display;
        this.original.style.display = "none";
      }
    } catch {
      // The spare still works for drawing even if it could not be placed.
    }
    return fresh;
  }

  /** A fresh canvas placed next to the original, wearing its style. Never throws. */
  private newSpareCanvas(): TunnelCanvas | null {
    let fresh: TunnelCanvas | null = null;
    try {
      fresh = this.createCanvas();
    } catch {
      fresh = null;
    }
    if (!fresh) return null;
    const o = this.original;
    try {
      if (o.className !== undefined) fresh.className = o.className;
      if (o.style && fresh.style) fresh.style.cssText = o.style.cssText;
      fresh.setAttribute?.("aria-hidden", "true");
      o.parentNode?.insertBefore(fresh as never, o.nextSibling ?? null);
    } catch {
      // The spare still works for drawing even if it could not be placed.
    }
    return fresh;
  }

  private removeSpare(): void {
    const spare = this.spare;
    this.spare = null;
    if (spare) {
      try {
        this.original.parentNode?.removeChild(spare as never);
        if (this.original.style)
          this.original.style.display = this.originalDisplay;
      } catch {
        // Nothing to undo if the page already removed it.
      }
    }
    const chase = this.chaseSpare;
    this.chaseSpare = null;
    if (chase) {
      try {
        this.original.parentNode?.removeChild(chase as never);
      } catch {
        // Nothing to undo if the page already removed it.
      }
    }
  }
}

/**
 * Make the tunnel on `canvas`. It picks WebGL unless the quality is low,
 * reduced motion is on, WebGL is missing, the shader fails or the context is
 * lost, and then it draws the same look in plain 2D. It never throws for a
 * WebGL problem; it tells `options.onFailure` once.
 */
export function createTunnel(
  canvas: TunnelCanvas,
  options: TunnelOptions = {},
): Tunnel {
  return new TunnelController(canvas, options ?? {});
}

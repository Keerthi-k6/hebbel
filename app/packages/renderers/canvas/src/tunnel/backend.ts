import type { Frame } from "./frame";
import type { FaceCell, TunnelCanvas, TunnelKind, TunnelLook } from "./types";

/** One way of drawing the tunnel. The controller picks and swaps these. */
export interface Backend {
  readonly kind: TunnelKind;
  readonly canvas: TunnelCanvas;
  /** Backing store size in pixels. Called only when it changes. */
  setBackingSize(width: number, height: number): void;
  /** Called when the look changes, never per frame. */
  lookChanged(look: TunnelLook): void;
  /** The traveller's face changed. Called when it changes, never per frame. */
  faceChanged(cells: readonly FaceCell[], span: number): void;
  /** Draw one frame. May throw; the controller falls back to 2D. */
  render(frame: Frame, look: TunnelLook): void;
  dispose(): void;
}

export function setCanvasSize(
  canvas: TunnelCanvas,
  w: number,
  h: number,
): void {
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

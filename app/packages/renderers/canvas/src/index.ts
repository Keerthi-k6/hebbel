import type { RendererFactory } from "@hebbel/contracts";
import { CanvasRenderer, type CanvasRendererDeps } from "./renderer";

export const name = "@hebbel/renderer-canvas";

export { mascotCells } from "./mascot";
export type {
  BatchPhase,
  CameraMode,
  CanvasRendererDeps,
} from "./renderer";
export {
  CanvasRenderer,
  INSET_BOTTOM_VAR,
  INSET_TOP_VAR,
} from "./renderer";

/** The renderer factory the app imports lazily. */
export const createRenderer: RendererFactory = async () => new CanvasRenderer();

/**
 * Dev only: the concrete renderer with the extra options (the camera choice, the tunnel debug
 * getter). The game uses `createRenderer`, which returns the plain SceneRenderer.
 */
export async function createCanvasRenderer(
  options: Pick<CanvasRendererDeps, "camera" | "debug"> = {},
): Promise<CanvasRenderer> {
  return new CanvasRenderer(options);
}

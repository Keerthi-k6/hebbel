import type { RendererFactory } from "@hebbel/contracts";
import { CanvasRenderer } from "./renderer";

export const name = "@hebbel/renderer-canvas";

export { mascotCells } from "./mascot";
export type { BatchPhase, CanvasRendererDeps } from "./renderer";
export { CanvasRenderer } from "./renderer";

/** The renderer factory the app imports lazily. */
export const createRenderer: RendererFactory = async () => new CanvasRenderer();

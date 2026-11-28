import type { RendererFactory } from "@hebbel/contracts";
import { PixiRenderer } from "./renderer";

export const name = "@hebbel/renderer-pixi";

export type { Gfx, GfxFactory } from "./gfx";
export type { BatchPhase, PixiRendererDeps } from "./renderer";
export { PixiRenderer } from "./renderer";

/** The renderer factory the app imports lazily. PixiJS itself loads on mount, in its own chunk. */
export const createRenderer: RendererFactory = async () => new PixiRenderer();

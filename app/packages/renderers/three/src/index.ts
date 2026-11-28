import type { RendererFactory } from "@hebbel/contracts";
import { ThreeRenderer } from "./renderer";

export const name = "@hebbel/renderer-three";

export type { BatchPhase, ThreeRendererDeps } from "./renderer";
export { ThreeRenderer } from "./renderer";
export type { Surface, SurfaceFactory } from "./surface";

/** The renderer factory the app imports lazily. three.js itself loads on mount, in its own chunk. */
export const createRenderer: RendererFactory = async () => new ThreeRenderer();

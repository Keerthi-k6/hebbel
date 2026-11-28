import type { SceneRenderer } from "@hebbel/contracts";

export type VariantId = SceneRenderer["id"];

export interface Variant {
  id: VariantId;
  /** Dynamic import of the renderer. Null while the package has no renderer. */
  load: (() => Promise<SceneRenderer>) | null;
}

/**
 * Every renderer variant. To add one, replace its `load: null` with a dynamic import
 * of the package's `createRenderer`. The import stays inside the arrow function, so
 * nothing loads until the visitor picks the variant.
 */
export const VARIANTS: readonly Variant[] = [
  {
    id: "canvas",
    load: async () =>
      (await import("@hebbel/renderer-canvas")).createRenderer(),
  },
  {
    id: "pixi",
    load: async () => (await import("@hebbel/renderer-pixi")).createRenderer(),
  },
  {
    id: "three",
    load: async () => (await import("@hebbel/renderer-three")).createRenderer(),
  },
];

export const isBuilt = (v: Variant): boolean => v.load !== null;

export type HookName = "onRouteLaid" | "onSignalArrived" | "onBackwardDone";
export const HOOK_ORDER: readonly HookName[] = [
  "onRouteLaid",
  "onSignalArrived",
  "onBackwardDone",
];

/** Returns the first hook call that breaks the route, signal, backward order, or null. */
export function orderProblem(calls: readonly HookName[]): string | null {
  for (let i = 0; i < calls.length; i++) {
    if (calls[i] !== HOOK_ORDER[i]) {
      return `call ${i + 1} was ${calls[i]}, expected ${HOOK_ORDER[i] ?? "nothing"}`;
    }
  }
  return null;
}

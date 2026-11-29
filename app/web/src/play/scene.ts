import type { RendererOptions, SceneRenderer } from "@hebbel/contracts";

export interface SceneOptions {
  quality: RendererOptions["quality"];
  reducedMotion: boolean;
  /** Dev only: lets the renderer keep its tunnel frame-time getter. */
  debug: boolean;
}

/** Makes the renderer. Injected so tests never load a canvas. */
export type SceneLoader = (debug: boolean) => Promise<SceneRenderer>;

/** The one renderer, imported only when the page needs it (ADR-003). */
export const loadCanvasScene: SceneLoader = async (debug) => {
  const mod = await import("@hebbel/renderer-canvas");
  return mod.createCanvasRenderer({ debug });
};

export const DPR_CAP = 2;

/**
 * Loads and mounts the renderer. Returns null when the import fails or the browser has no 2D
 * canvas, so the caller can fall back to text and cards. It never throws.
 */
export async function startScene(
  host: HTMLElement,
  options: SceneOptions,
  load: SceneLoader = loadCanvasScene,
): Promise<SceneRenderer | null> {
  let renderer: SceneRenderer;
  try {
    renderer = await load(options.debug);
  } catch {
    return null;
  }
  try {
    await renderer.mount(host, {
      quality: options.quality,
      reducedMotion: options.reducedMotion,
      orientation: "auto",
      devicePixelRatioCap: DPR_CAP,
    });
  } catch {
    try {
      renderer.dispose();
    } catch {
      // Nothing more to do.
    }
    return null;
  }
  return renderer;
}

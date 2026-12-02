import type {
  BatchHooks,
  BatchPlan,
  RendererOptions,
  SceneRenderer,
} from "@hebbel/contracts";
import {
  type CameraSetting,
  onCameraSettingChange,
  readCameraSetting,
} from "./camera-setting";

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
 * The renderer's camera setter. The SceneRenderer contract does not carry it (the camera is a
 * display preference, not game state), so this feature-detects the concrete renderer's extra.
 */
function cameraSetterOf(
  renderer: SceneRenderer,
): ((c: CameraSetting) => void) | null {
  const r = renderer as SceneRenderer & {
    setCamera?: (camera: CameraSetting) => void;
  };
  return typeof r.setCamera === "function" ? (c) => r.setCamera?.(c) : null;
}

/**
 * Loads and mounts the renderer. Returns null when the import fails or the browser has no 2D
 * canvas, so the caller can fall back to text and cards. It never throws.
 *
 * The returned renderer follows the stored camera choice (D-068): the value is applied before
 * each batch and again whenever the setting changes, so the drawer's Camera row takes effect
 * without the game layer knowing anything about it.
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
  return followCameraSetting(renderer);
}

/**
 * Wraps the renderer so every batch starts on the stored camera, and swaps it when the setting
 * changes. A proxy, not a hand-written delegate, so the concrete renderer's dev aids
 * (`getGeometry` for the Playwright checks, the tunnel debug getter) keep working through it.
 */
function followCameraSetting(renderer: SceneRenderer): SceneRenderer {
  const set = cameraSetterOf(renderer);
  if (!set) return renderer;
  const apply = (): void => {
    set(readCameraSetting());
  };
  apply();
  const stop = onCameraSettingChange(apply);
  return new Proxy(renderer, {
    get(target, prop) {
      if (prop === "playBatch")
        return (plan: BatchPlan, hooks?: BatchHooks) => {
          // The stored camera goes on before every batch.
          apply();
          return target.playBatch(plan, hooks);
        };
      if (prop === "dispose")
        return () => {
          stop();
          target.dispose();
        };
      const value = Reflect.get(target, prop, target);
      return typeof value === "function"
        ? (value as (...args: never[]) => unknown).bind(target)
        : value;
    },
  });
}

/**
 * The player's fly-through camera choice (D-068): Follow the signal (the default) or First
 * person. One value under this module's own local-storage key, deliberately outside the
 * player-state contract: it is a display preference, not game state. A blocked or missing
 * storage never throws and reads as the default.
 */

/** The two cameras the renderer offers. */
export type CameraSetting = "chase" | "first-person";

/** The storage slice this module touches. The browser's localStorage fits. */
export interface CameraStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** This module's own key, as the sound style has its own. */
export const CAMERA_KEY = "hebbel.camera";

/** Only a known value counts; anything else (missing, empty, corrupt) reads as the default. */
export function normalizeCamera(value: unknown): CameraSetting {
  return value === "first-person" ? "first-person" : "chase";
}

/** The browser's localStorage, or null when there is none or it is blocked. */
export function defaultCameraStorage(): CameraStorage | null {
  try {
    const s = (globalThis as { localStorage?: CameraStorage }).localStorage;
    return s && typeof s.getItem === "function" ? s : null;
  } catch {
    return null;
  }
}

/** The stored camera. Never throws; a blocked storage reads as the default. */
export function readCameraSetting(
  storage: CameraStorage | null = defaultCameraStorage(),
): CameraSetting {
  try {
    return normalizeCamera(storage?.getItem(CAMERA_KEY));
  } catch {
    return "chase";
  }
}

type Listener = (camera: CameraSetting) => void;
const listeners = new Set<Listener>();

/**
 * Writes the choice and tells the subscribers at once, so the scene can follow while the
 * drawer is still open. Never throws.
 */
export function writeCameraSetting(
  camera: CameraSetting,
  storage: CameraStorage | null = defaultCameraStorage(),
): void {
  const value = normalizeCamera(camera);
  try {
    storage?.setItem(CAMERA_KEY, value);
  } catch {
    // A blocked storage still updates the listeners: the choice holds for this page view.
  }
  for (const l of [...listeners]) {
    try {
      l(value);
    } catch {
      // A broken subscriber must not break the others.
    }
  }
}

/** Subscribes to camera changes. Returns the unsubscribe function. */
export function onCameraSettingChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

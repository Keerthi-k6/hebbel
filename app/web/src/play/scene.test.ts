import type { SceneRenderer } from "@hebbel/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type CameraStorage, writeCameraSetting } from "./camera-setting";
import { startScene } from "./scene";

const opts = { quality: "high", reducedMotion: false, debug: false } as const;
const host = {} as HTMLElement;

function fake(mount: () => Promise<void>) {
  return {
    mount: vi.fn(mount),
    dispose: vi.fn(),
  } as unknown as SceneRenderer;
}

/** A renderer double that also takes the camera, like the concrete canvas renderer. */
function fakeWithCamera() {
  const calls: string[] = [];
  const r = {
    mount: vi.fn(async () => {}),
    dispose: vi.fn(),
    setCamera: vi.fn((c: string) => calls.push(`camera:${c}`)),
    playBatch: vi.fn(async () => {
      calls.push("batch");
    }),
    getGeometry: vi.fn(() => "geometry"),
  } as unknown as SceneRenderer & {
    setCamera: (c: string) => void;
    playBatch: () => Promise<void>;
    getGeometry: () => string;
  };
  return { r, calls };
}

/** Stubs the browser storage the camera setting reads, and clears it after the test. */
function stubStorage(initial: Record<string, string> = {}): CameraStorage {
  const map = new Map(Object.entries(initial));
  const storage: CameraStorage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
  vi.stubGlobal("localStorage", storage);
  return storage;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("startScene", () => {
  it("mounts and returns the renderer", async () => {
    const r = fake(async () => {});
    expect(await startScene(host, opts, async () => r)).toBe(r);
    expect(r.mount).toHaveBeenCalledWith(host, {
      quality: "high",
      reducedMotion: false,
      orientation: "auto",
      devicePixelRatioCap: 2,
    });
  });
  it("returns null when the import fails", async () => {
    const r = await startScene(host, opts, async () => {
      throw new Error("chunk failed");
    });
    expect(r).toBeNull();
  });
  it("returns null and disposes when 2D canvas is missing", async () => {
    const r = fake(async () => {
      throw new Error("2D canvas is not available");
    });
    expect(await startScene(host, opts, async () => r)).toBeNull();
    expect(r.dispose).toHaveBeenCalled();
  });
  it("passes the debug flag to the loader", async () => {
    const load = vi.fn(async () => fake(async () => {}));
    await startScene(host, { ...opts, debug: true }, load);
    expect(load).toHaveBeenCalledWith(true);
  });
});

describe("startScene: the camera setting (D-068)", () => {
  it("applies the stored camera before each batch and when the setting changes", async () => {
    stubStorage({ "hebbel.camera": "first-person" });
    const { r, calls } = fakeWithCamera();
    const scene = await startScene(host, opts, async () => r);
    if (!scene) throw new Error("no scene");
    // The stored value is applied as soon as the scene starts.
    expect(calls).toEqual(["camera:first-person"]);
    await scene.playBatch({} as never, undefined);
    // And again before every batch.
    expect(calls).toEqual([
      "camera:first-person",
      "camera:first-person",
      "batch",
    ]);
    // A change in the drawer takes effect at once, without waiting for a batch.
    writeCameraSetting("chase");
    expect(calls.at(-1)).toBe("camera:chase");
    scene.dispose();
  });

  it("keeps the renderer's dev aids working through the wrapper", async () => {
    stubStorage();
    const { r } = fakeWithCamera();
    const scene = await startScene(host, opts, async () => r);
    const withGeometry = scene as SceneRenderer & {
      getGeometry?: () => unknown;
    };
    expect(withGeometry.getGeometry?.()).toBe("geometry");
    scene?.dispose();
  });

  it("returns a renderer without the setter unchanged, and stops listening on dispose", async () => {
    stubStorage();
    const plain = fakeWithCamera();
    // A renderer that does not offer setCamera: nothing to apply, the original comes back.
    const bare = {
      ...plain.r,
      setCamera: undefined,
    } as unknown as SceneRenderer;
    const scene = await startScene(host, opts, async () => bare);
    expect(scene).toBe(bare);
    // The wrapper stops listening once disposed: a later change must not reach a dead renderer.
    const { r, calls } = fakeWithCamera();
    const scene2 = await startScene(host, opts, async () => r);
    scene2?.dispose();
    const at = calls.length;
    writeCameraSetting("first-person");
    expect(calls.length).toBe(at);
    expect(r.dispose).toHaveBeenCalled();
  });
});

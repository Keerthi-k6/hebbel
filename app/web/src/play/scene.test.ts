import type { SceneRenderer } from "@hebbel/contracts";
import { describe, expect, it, vi } from "vitest";
import { startScene } from "./scene";

const opts = { quality: "high", reducedMotion: false, debug: false } as const;
const host = {} as HTMLElement;

function fake(mount: () => Promise<void>) {
  return {
    mount: vi.fn(mount),
    dispose: vi.fn(),
  } as unknown as SceneRenderer;
}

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

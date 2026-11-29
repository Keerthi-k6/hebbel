import { describe, expect, it } from "vitest";
import { buildWallTexture, WALL_SIZE } from "./wall-texture";

describe("wall texture", () => {
  const tex = buildWallTexture();

  it("is a square RGBA tile with opaque alpha", () => {
    expect(tex.length).toBe(WALL_SIZE * WALL_SIZE * 4);
    for (let i = 3; i < tex.length; i += 4) expect(tex[i]).toBe(255);
  });

  it("paints nebula, synapses and neurons", () => {
    const sums = [0, 0, 0];
    for (let i = 0; i < tex.length; i += 4) {
      for (let c = 0; c < 3; c++) sums[c] = (sums[c] ?? 0) + (tex[i + c] ?? 0);
    }
    for (const s of sums) expect(s).toBeGreaterThan(1000);
  });

  it("is deterministic per seed and different across seeds", () => {
    expect(buildWallTexture(4242)).toEqual(tex);
    expect(buildWallTexture(7)).not.toEqual(tex);
  });
});

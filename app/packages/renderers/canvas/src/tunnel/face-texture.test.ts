import { describe, expect, it } from "vitest";
import {
  buildFaceTexture,
  FACE_SCALE,
  FACE_SIZE,
  parseHex,
} from "./face-texture";

const at = (px: Uint8Array, gx: number, gy: number) => {
  const i =
    (Math.round(gy * FACE_SCALE) * FACE_SIZE + Math.round(gx * FACE_SCALE)) * 4;
  return [px[i], px[i + 1], px[i + 2], px[i + 3]];
};

describe("face texture", () => {
  it("paints cells in order and leaves the rest empty", () => {
    const px = buildFaceTexture([
      { x: 2, y: 2, w: 5, h: 5, fill: "#3dff7a" },
      { x: 3, y: 3, w: 1, h: 1, fill: "#07100b" },
    ]);
    expect(px.length).toBe(FACE_SIZE * FACE_SIZE * 4);
    expect(at(px, 3.5, 3.5)).toEqual([7, 16, 11, 255]);
    expect(at(px, 5.5, 5.5)).toEqual([61, 255, 122, 255]);
    expect(at(px, 0.5, 0.5)[3]).toBe(0);
  });
  it("clips cells outside the grid and skips broken ones", () => {
    const px = buildFaceTexture([
      { x: -3, y: -3, w: 99, h: 99, fill: "#ffffff" },
      { x: Number.NaN, y: 0, w: 1, h: 1, fill: "#000000" },
    ]);
    expect(at(px, 0.5, 0.5)).toEqual([255, 255, 255, 255]);
    expect(
      buildFaceTexture([{ x: 1, y: 1, w: 1, h: 1, fill: "red" }]).some(
        (v) => v,
      ),
    ).toBe(true);
    expect(parseHex("red")).toEqual([0, 0, 0]);
  });
});

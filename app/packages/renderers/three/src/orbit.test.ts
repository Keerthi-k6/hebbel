import { describe, expect, it } from "vitest";
import { applyDrag, MAX_PITCH, newOrbit, orbitAngles } from "./orbit";

describe("orbit", () => {
  it("turns a horizontal drag into yaw", () => {
    const o = applyDrag(newOrbit(), 200, 0, 400, 800);
    expect(o.yaw).toBeCloseTo(Math.PI / 2, 6);
    expect(o.pitch).toBe(0);
  });
  it("keeps yaw inside one turn and clamps pitch", () => {
    let o = newOrbit();
    for (let i = 0; i < 20; i++) o = applyDrag(o, 390, 900, 400, 800);
    expect(Math.abs(o.yaw)).toBeLessThanOrEqual(Math.PI);
    expect(o.pitch).toBe(MAX_PITCH);
    expect(applyDrag(newOrbit(), 0, -9999, 400, 800).pitch).toBe(-MAX_PITCH);
  });
  it("ignores junk input and an empty view", () => {
    const o = newOrbit();
    expect(applyDrag(o, Number.NaN, 5, 400, 800)).toBe(o);
    expect(applyDrag(o, 5, 5, 0, 800)).toBe(o);
    expect(applyDrag(o, Number.POSITIVE_INFINITY, 5, 400, 800)).toBe(o);
  });
  it("adds sway to the drag, and zero sway leaves it alone", () => {
    const o = { yaw: 0.5, pitch: 0.2 };
    expect(orbitAngles(o, 0, 0)).toEqual(o);
    expect(orbitAngles(o, 0.1, 0.1).yaw).toBeCloseTo(0.6, 6);
    expect(orbitAngles(o, Number.NaN, Number.NaN)).toEqual(o);
    expect(orbitAngles(o, 0, 5).pitch).toBe(MAX_PITCH);
  });
});

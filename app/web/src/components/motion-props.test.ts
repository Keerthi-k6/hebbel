import { describe, expect, it } from "vitest";
import { bumpProps, enterProps, motionOff } from "./motion-props";

describe("motion gating", () => {
  it("is off for the system setting or the reduce-effects switch", () => {
    expect(motionOff(true, false)).toBe(true);
    expect(motionOff(false, true)).toBe(true);
    expect(motionOff(null, true)).toBe(true);
  });
  it("is on only when neither is set", () => {
    expect(motionOff(false, false)).toBe(false);
    expect(motionOff(null, false)).toBe(false);
  });
  it("gives no animation props when off", () => {
    expect(enterProps(true)).toEqual({ initial: false });
    expect(bumpProps(true)).toEqual({});
    expect(enterProps(false)).toHaveProperty("animate", { opacity: 1, y: 0 });
    expect(bumpProps(false)).toHaveProperty("animate");
  });
});

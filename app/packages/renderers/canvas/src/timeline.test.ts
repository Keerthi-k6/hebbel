import { describe, expect, it } from "vitest";
import { ease, linear, Timeline } from "./timeline";

describe("Timeline", () => {
  it("tweens to the target and resolves", async () => {
    const tl = new Timeline();
    let v = 0;
    let done = false;
    tl.tween(0, 10, 100, linear, (x) => (v = x)).then(() => {
      done = true;
    });
    tl.update(50);
    expect(v).toBeCloseTo(5);
    expect(done).toBe(false);
    tl.update(60);
    await Promise.resolve();
    expect(v).toBe(10);
    expect(done).toBe(true);
    expect(tl.pending).toBe(0);
  });

  it("does not run jobs added after the tick until the next one", async () => {
    const tl = new Timeline();
    let second = 0;
    tl.wait(10).then(() => {
      tl.tween(0, 1, 10, linear, (x) => (second = x));
    });
    tl.update(20);
    await Promise.resolve();
    expect(second).toBe(0);
    tl.update(20);
    expect(second).toBe(1);
  });

  it("clear resolves everything at once", async () => {
    const tl = new Timeline();
    let n = 0;
    tl.wait(1000).then(() => n++);
    tl.wait(5000).then(() => n++);
    tl.clear();
    await Promise.resolve();
    expect(n).toBe(2);
    expect(tl.pending).toBe(0);
  });

  it("eases from 0 to 1", () => {
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
  });
});

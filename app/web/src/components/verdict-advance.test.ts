import { describe, expect, it } from "vitest";
import {
  advanceHint,
  autoAdvances,
  startAdvance,
  VERDICT_ADVANCE_SECONDS,
} from "./verdict-advance";

/** A hand-run clock: schedule() queues a callback, run() fires the oldest live one. */
function clock() {
  const queue: { fn: () => void; ms: number; live: boolean }[] = [];
  return {
    schedule: (fn: () => void, ms: number) => {
      const item = { fn, ms, live: true };
      queue.push(item);
      return () => {
        item.live = false;
      };
    },
    live: () => queue.filter((q) => q.live),
    run: () => {
      const next = queue.find((q) => q.live);
      if (!next) return false;
      next.live = false;
      next.fn();
      return true;
    },
  };
}

function setup(auto: boolean) {
  const c = clock();
  const ticks: (number | null)[] = [];
  let advanced = 0;
  const a = startAdvance({
    auto,
    schedule: c.schedule,
    onTick: (n) => ticks.push(n),
    onAdvance: () => {
      advanced++;
    },
  });
  return { c, a, ticks, advanced: () => advanced };
}

describe("the verdict delay", () => {
  it("is about 3 seconds (a named constant)", () => {
    expect(VERDICT_ADVANCE_SECONDS).toBe(3);
  });

  it("counts down once a second and advances at zero", () => {
    const t = setup(true);
    expect(t.ticks).toEqual([3]);
    expect(t.c.live()[0]?.ms).toBe(1000);
    t.c.run();
    t.c.run();
    expect(t.ticks).toEqual([3, 2, 1]);
    expect(t.advanced()).toBe(0);
    t.c.run();
    expect(t.advanced()).toBe(1);
    expect(t.c.live()).toHaveLength(0);
  });

  it("a skip cancels the wait and advances once, even when the timer races it", () => {
    const t = setup(true);
    t.a.skip();
    t.a.skip();
    expect(t.advanced()).toBe(1);
    expect(t.c.live()).toHaveLength(0);
    expect(t.c.run()).toBe(false);
    expect(t.advanced()).toBe(1);
  });

  it("cancel (the verdict went away) never advances", () => {
    const t = setup(true);
    t.a.cancel();
    expect(t.c.run()).toBe(false);
    t.a.skip();
    expect(t.advanced()).toBe(0);
  });

  it("hold (the player went to the menu) stops the countdown; a skip still advances once", () => {
    const t = setup(true);
    t.c.run();
    t.a.hold();
    expect(t.ticks.at(-1)).toBeNull();
    expect(t.c.live()).toHaveLength(0);
    expect(t.c.run()).toBe(false);
    expect(t.advanced()).toBe(0);
    t.a.skip();
    t.a.skip();
    expect(t.advanced()).toBe(1);
  });

  it("hold after the advance, or on a tap-only verdict, changes nothing", () => {
    const t = setup(false);
    t.a.hold();
    expect(t.ticks).toEqual([null]);
    const u = setup(true);
    u.a.skip();
    u.a.hold();
    expect(u.ticks).toEqual([3]);
  });

  it("tap only: no countdown, no timer, and the skip still works once", () => {
    const t = setup(false);
    expect(t.ticks).toEqual([null]);
    expect(t.c.live()).toHaveLength(0);
    t.a.skip();
    t.a.skip();
    expect(t.advanced()).toBe(1);
  });
});

describe("when the verdict advances by itself", () => {
  it("normally yes", () => {
    expect(autoAdvances({ reduceEffects: false, last: false })).toBe(true);
  });
  it("reduced motion means tap only", () => {
    expect(autoAdvances({ reduceEffects: true, last: false })).toBe(false);
  });
  it("the last round never auto-advances", () => {
    expect(autoAdvances({ reduceEffects: false, last: true })).toBe(false);
  });
  it("the hint reads Next round in N", () => {
    expect(advanceHint(3)).toBe("Next round in 3");
  });
});

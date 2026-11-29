import { describe, expect, it } from "vitest";
import { planBoard } from "./background";

describe("planBoard", () => {
  it("is repeatable for the same size", () => {
    expect(planBoard(390, 844)).toEqual(planBoard(390, 844));
  });

  it("draws traces and a chip outline that fits the host", () => {
    for (const [w, h] of [
      [390, 844],
      [1440, 900],
    ] as const) {
      const plan = planBoard(w, h);
      expect(plan.traces.length).toBeGreaterThan(10);
      expect(plan.chip.x).toBeGreaterThanOrEqual(0);
      expect(plan.chip.x + plan.chip.w).toBeLessThanOrEqual(w);
      expect(plan.chip.y + plan.chip.h).toBeLessThanOrEqual(h);
    }
  });
});

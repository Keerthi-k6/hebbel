import { describe, expect, it, vi } from "vitest";
import {
  createFrameBudget,
  MAX_PLAUSIBLE_FRAME_MS,
  SLOW_FRAME_MS,
  SLOW_REPORTS,
} from "./frame-budget";

describe("frame budget", () => {
  it("fires once after enough slow reports in a row", () => {
    const onSlow = vi.fn();
    const b = createFrameBudget({ onSlow });
    for (let i = 0; i < SLOW_REPORTS - 1; i++) b.report(SLOW_FRAME_MS + 5);
    expect(onSlow).not.toHaveBeenCalled();
    b.report(SLOW_FRAME_MS + 5);
    expect(onSlow).toHaveBeenCalledOnce();
    for (let i = 0; i < 10; i++) b.report(100);
    expect(onSlow).toHaveBeenCalledOnce();
    expect(b.tripped).toBe(true);
  });
  it("a fast report resets the streak", () => {
    const onSlow = vi.fn();
    const b = createFrameBudget({ onSlow });
    for (let i = 0; i < 10; i++) {
      b.report(SLOW_FRAME_MS + 5);
      b.report(SLOW_FRAME_MS + 5);
      b.report(16);
    }
    expect(onSlow).not.toHaveBeenCalled();
  });
  it("ignores bad numbers and background-tab gaps (failure path)", () => {
    const onSlow = vi.fn();
    const b = createFrameBudget({ onSlow });
    for (let i = 0; i < 10; i++) {
      b.report(Number.NaN);
      b.report(MAX_PLAUSIBLE_FRAME_MS + 1);
    }
    expect(onSlow).not.toHaveBeenCalled();
  });
});

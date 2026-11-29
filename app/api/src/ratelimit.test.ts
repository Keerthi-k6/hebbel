import { describe, expect, it } from "vitest";
import { FixedWindowLimiter } from "./ratelimit";

describe("FixedWindowLimiter", () => {
  it("allows up to the limit, then says how long to wait, then resets", () => {
    let t = 1_000_000;
    const l = new FixedWindowLimiter(2, 60_000, () => t);
    expect(l.hit("a")).toEqual({ ok: true });
    expect(l.hit("a")).toEqual({ ok: true });
    const blocked = l.hit("a");
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.retryAfterSec).toBeGreaterThan(0);
    expect(l.hit("b")).toEqual({ ok: true });
    t += 60_000;
    expect(l.hit("a")).toEqual({ ok: true });
  });
});

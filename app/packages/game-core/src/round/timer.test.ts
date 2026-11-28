import { describe, expect, it } from "vitest";
import { PromptTimer } from "./timer";

describe("prompt timer", () => {
  it("counts down on the injected clock", () => {
    let now = 1000;
    const t = new PromptTimer(() => now);
    t.start();
    now += 10_000;
    expect(t.remainingMs()).toBe(15_000);
    now += 15_000;
    expect(t.expired()).toBe(true);
    expect(t.remainingMs()).toBe(0);
  });

  it("does not move while paused and carries on after resume", () => {
    let now = 0;
    const t = new PromptTimer(() => now);
    t.start();
    now += 5000;
    t.pause();
    now += 60_000;
    expect(t.remainingMs()).toBe(20_000);
    t.resume();
    now += 5000;
    expect(t.remainingMs()).toBe(15_000);
  });

  it("start resets to the full duration", () => {
    let now = 0;
    const t = new PromptTimer(() => now);
    t.start();
    now += 20_000;
    t.start();
    expect(t.remainingMs()).toBe(25_000);
  });

  it("rejects a zero duration", () => {
    expect(() => new PromptTimer(() => 0, 0)).toThrow(RangeError);
  });
});

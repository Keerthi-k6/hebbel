import { describe, expect, it } from "vitest";
import { Frame } from "./frame";
import {
  applyLook,
  DEFAULT_LOOK,
  type TunnelLook,
  type TunnelState,
} from "./types";

const look = (): TunnelLook & { color: [number, number, number] } => ({
  ...DEFAULT_LOOK,
  color: [...DEFAULT_LOOK.color],
});
const state = (p: number, extra: Partial<TunnelState> = {}): TunnelState => ({
  progress: p,
  litDepth: 1,
  deadEnd: false,
  ...extra,
});

describe("Frame", () => {
  it("moves the traveller forward as progress grows", () => {
    const f = new Frame();
    f.update(look(), state(0.2), 16, false, 800);
    const a = f.travel;
    f.update(look(), state(0.6), 16, false, 800);
    expect(f.travel).toBeGreaterThan(a);
  });

  it("a slow frame does not make the motion jump: the speed change is bounded by real time", () => {
    const fast = new Frame();
    const slow = new Frame();
    fast.update(look(), state(0.5), 16, false, 800);
    slow.update(look(), state(0.5), 16, false, 800);
    fast.update(look(), state(0.5), 16, false, 800);
    slow.update(look(), state(0.5), 1e9, false, 800); // a hidden tab
    // Travel comes from progress, not from the frame count: identical.
    expect(slow.travel).toBe(fast.travel);
    expect(slow.time).toBeLessThan(1);
    expect(Number.isFinite(slow.speed)).toBe(true);
  });

  it("streak stretch follows the eased speed and is smooth", () => {
    const f = new Frame();
    f.update(look(), state(0.5), 16, false, 800);
    const one = f.speed;
    for (let i = 0; i < 60; i++) f.update(look(), state(0.5), 16, false, 800);
    expect(f.speed).toBeGreaterThan(one);
    expect(f.speed).toBeLessThanOrEqual(1);
    expect(f.stretch).toBeGreaterThan(0.2);
  });

  it("a dead end dims the vanishing point late in the flight, a normal route does not", () => {
    const f = new Frame();
    f.update(look(), state(0.95, { deadEnd: true }), 16, false, 800);
    expect(f.dead).toBeGreaterThan(0.5);
    f.update(look(), state(0.95), 16, false, 800);
    expect(f.dead).toBe(0);
  });

  it("reduced motion removes shake and roll and caps the speed", () => {
    const f = new Frame();
    const l = look();
    applyLook(l, { shake: 1 });
    for (let i = 0; i < 80; i++) f.update(l, state(0.5), 16, true, 800);
    expect(f.shakeX).toBe(0);
    expect(f.roll).toBe(0);
    expect(f.speed).toBeLessThanOrEqual(0.3 + 1e-9);
  });

  it("shake is smooth in real time, not random per frame", () => {
    const f = new Frame();
    const l = look();
    applyLook(l, { shake: 1 });
    for (let i = 0; i < 80; i++) f.update(l, state(0.5), 16, false, 800);
    const a = f.shakeX;
    f.update(l, state(0.5), 16, false, 800);
    expect(Math.abs(f.shakeX - a)).toBeLessThan(2.5);
  });

  it("bounds bad input without throwing or producing NaN", () => {
    const f = new Frame();
    f.update(
      look(),
      {
        progress: Number.NaN,
        litDepth: Number.POSITIVE_INFINITY,
        deadEnd: "yes" as unknown as boolean,
        layers: 99,
      },
      Number.NaN,
      false,
      Number.NaN,
    );
    for (const v of [
      f.travel,
      f.built,
      f.speed,
      f.stretch,
      f.brightness,
      f.travSize,
      f.shakeX,
    ]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(f.layerCount).toBe(6);
    f.update(look(), null as unknown as TunnelState, 16, false, 800);
    expect(f.travel).toBe(0);
  });

  it("the traveller grows as it is approached", () => {
    const f = new Frame();
    f.update(look(), state(0.05), 16, false, 800);
    const small = f.travSize;
    f.update(look(), state(1), 16, false, 800);
    expect(f.travSize).toBeGreaterThan(small * 3);
  });
});

describe("applyLook", () => {
  it("clamps ranges and keeps the old value for junk", () => {
    const l = look();
    applyLook(l, {
      stretch: 99,
      contrast: -1,
      brightness: Number.NaN,
      streaks: 1e6,
      color: [2, -1, Number.NaN],
    });
    expect(l.stretch).toBe(2);
    expect(l.contrast).toBe(0);
    expect(l.brightness).toBe(DEFAULT_LOOK.brightness);
    expect(l.streaks).toBe(96);
    expect(l.color).toEqual([1, 0, DEFAULT_LOOK.color[2]]);
    applyLook(l, null as unknown as Partial<TunnelLook>);
    expect(l.stretch).toBe(2);
  });
});

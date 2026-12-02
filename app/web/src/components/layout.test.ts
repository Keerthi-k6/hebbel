import { describe, expect, it } from "vitest";
import {
  INSET_BOTTOM_VAR,
  INSET_TOP_VAR,
  isCompact,
  type LayoutEnv,
  type Measurable,
  measureHeight,
  VIEWPORT_H_VAR,
  VIEWPORT_META,
  VIEWPORT_T_VAR,
  VIEWPORT_W_VAR,
  type VisualViewportLike,
  watchLayout,
  wholePx,
} from "./layout";

function fakeHost() {
  const props = new Map<string, string>();
  let sets = 0;
  return {
    props,
    get sets() {
      return sets;
    },
    style: {
      setProperty(n: string, v: string) {
        sets++;
        props.set(n, v);
      },
      removeProperty(n: string) {
        props.delete(n);
      },
    },
  };
}
const box = (h: number) => ({
  h,
  getBoundingClientRect: () => ({ height: h }),
});

function fakeVv(width: number, height: number, scale = 1) {
  const listeners = new Set<() => void>();
  const vv: VisualViewportLike = {
    width,
    height,
    scale,
    addEventListener: (_t, l) => void listeners.add(l),
    removeEventListener: (_t, l) => void listeners.delete(l),
  };
  return {
    vv,
    listeners,
    fire: () => {
      for (const l of listeners) l();
    },
  };
}
function fakeRo() {
  const state = { cb: () => {}, observed: [] as Measurable[], closed: false };
  class RO {
    constructor(cb: () => void) {
      state.cb = cb;
    }
    observe(t: Measurable) {
      state.observed.push(t);
    }
    disconnect() {
      state.closed = true;
    }
  }
  return { state, RO };
}

describe("wholePx and measureHeight", () => {
  it("rounds and never returns a bad value", () => {
    expect(wholePx(10.6)).toBe(11);
    expect(wholePx(-4)).toBe(0);
    expect(wholePx(Number.NaN)).toBe(0);
    expect(wholePx(Number.POSITIVE_INFINITY)).toBe(0);
    expect(measureHeight(null)).toBe(0);
    expect(measureHeight(box(63.4))).toBe(63);
  });
});

describe("isCompact", () => {
  it("is true for a phone with the keyboard open and false otherwise", () => {
    expect(isCompact(390, 380)).toBe(true);
    expect(isCompact(390, 844)).toBe(false);
    expect(isCompact(360, 640)).toBe(false);
    expect(isCompact(1440, 400)).toBe(false);
    expect(isCompact(0, 0)).toBe(false);
    expect(isCompact(Number.NaN, 300)).toBe(false);
  });
});

describe("watchLayout", () => {
  it("publishes the measured insets and the viewport size on the host", () => {
    const host = fakeHost();
    const { vv } = fakeVv(390, 844);
    const { RO } = fakeRo();
    const seen: number[][] = [];
    watchLayout({
      host,
      top: box(70),
      bottom: box(210),
      env: { ResizeObserver: RO, visualViewport: vv },
      onViewport: (w, h) => seen.push([w, h]),
    });
    expect(host.props.get(INSET_TOP_VAR)).toBe("70px");
    expect(host.props.get(INSET_BOTTOM_VAR)).toBe("210px");
    expect(host.props.get(VIEWPORT_W_VAR)).toBe("390px");
    expect(host.props.get(VIEWPORT_H_VAR)).toBe("844px");
    expect(seen).toEqual([[390, 844]]);
  });

  it("updates when a panel resizes, and skips writes for unchanged values", () => {
    const host = fakeHost();
    const bottom = box(200);
    const { RO, state } = fakeRo();
    watchLayout({
      host,
      top: box(60),
      bottom,
      env: { ResizeObserver: RO },
    });
    expect(state.observed).toHaveLength(2);
    const before = host.sets;
    state.cb();
    expect(host.sets).toBe(before);
    bottom.h = 120;
    bottom.getBoundingClientRect = () => ({ height: 120 });
    state.cb();
    expect(host.props.get(INSET_BOTTOM_VAR)).toBe("120px");
    expect(host.sets).toBe(before + 1);
  });

  it("follows the visual viewport when the keyboard opens", () => {
    const host = fakeHost();
    const f = fakeVv(390, 844);
    watchLayout({
      host,
      top: box(60),
      bottom: box(200),
      env: { visualViewport: f.vv },
    });
    f.vv.height = 420;
    f.fire();
    expect(host.props.get(VIEWPORT_H_VAR)).toBe("420px");
  });

  it("publishes the visual viewport's top offset and follows its scroll (iOS keyboard)", () => {
    const host = fakeHost();
    const f = fakeVv(390, 844);
    const stop = watchLayout({
      host,
      top: box(60),
      bottom: box(200),
      env: { visualViewport: f.vv },
    });
    expect(host.props.get(VIEWPORT_T_VAR)).toBe("0px");
    f.vv.offsetTop = 128.4;
    f.fire();
    expect(host.props.get(VIEWPORT_T_VAR)).toBe("128px");
    stop();
    expect(host.props.has(VIEWPORT_T_VAR)).toBe(false);
  });

  it("pinch zoom publishes no offset, so the hero stays on screen (failure path)", () => {
    const host = fakeHost();
    const f = fakeVv(195, 422, 2);
    f.vv.offsetTop = 90;
    watchLayout({
      host,
      top: null,
      bottom: null,
      env: { visualViewport: f.vv },
    });
    expect(host.props.get(VIEWPORT_T_VAR)).toBe("0px");
  });

  it("a negative or missing offset reads as zero (failure path)", () => {
    const host = fakeHost();
    const f = fakeVv(390, 844);
    f.vv.offsetTop = -20;
    watchLayout({
      host,
      top: null,
      bottom: null,
      env: { visualViewport: f.vv },
    });
    expect(host.props.get(VIEWPORT_T_VAR)).toBe("0px");
  });

  it("multiplies by the pinch scale so zoom does not shrink the sizes", () => {
    const host = fakeHost();
    const f = fakeVv(195, 422, 2);
    watchLayout({
      host,
      top: null,
      bottom: null,
      env: { visualViewport: f.vv },
    });
    expect(host.props.get(VIEWPORT_W_VAR)).toBe("390px");
  });

  it("does not throw without ResizeObserver or visualViewport, and publishes zero for missing panels", () => {
    const host = fakeHost();
    const env: LayoutEnv<Measurable> = {};
    const stop = watchLayout({ host, top: null, bottom: null, env });
    expect(host.props.get(INSET_TOP_VAR)).toBe("0px");
    expect(host.props.has(VIEWPORT_W_VAR)).toBe(false);
    stop();
  });

  it("ignores a zero or broken viewport and bad panel heights", () => {
    const host = fakeHost();
    const f = fakeVv(0, 0);
    watchLayout<Measurable>({
      host,
      top: { getBoundingClientRect: () => ({ height: Number.NaN }) },
      bottom: box(-20),
      env: { visualViewport: f.vv },
    });
    expect(host.props.get(INSET_TOP_VAR)).toBe("0px");
    expect(host.props.get(INSET_BOTTOM_VAR)).toBe("0px");
    expect(host.props.has(VIEWPORT_H_VAR)).toBe(false);
  });

  it("cleans up: disconnects, removes listeners and removes the properties", () => {
    const host = fakeHost();
    const f = fakeVv(390, 844);
    const { RO, state } = fakeRo();
    const stop = watchLayout({
      host,
      top: box(60),
      bottom: box(200),
      env: { ResizeObserver: RO, visualViewport: f.vv },
    });
    stop();
    expect(state.closed).toBe(true);
    expect(f.listeners.size).toBe(0);
    expect(host.props.size).toBe(0);
  });
});

describe("viewport meta", () => {
  it("asks the keyboard to resize the page and covers the safe areas", () => {
    expect(VIEWPORT_META).toContain("interactive-widget=resizes-content");
    expect(VIEWPORT_META).toContain("viewport-fit=cover");
    expect(VIEWPORT_META).toContain("width=device-width");
  });
});

/**
 * Layout helpers for the floating interface: measured insets for the renderer, and the visual
 * viewport size. Pure functions and a small watcher with an injectable environment, so tests
 * need no browser.
 */

/**
 * The viewport meta the page must carry (P1-14 owns the page). Without it, env(safe-area-inset-*)
 * is 0 and Android does not shrink the layout when the on-screen keyboard opens.
 * `interactive-widget=resizes-content` makes the keyboard resize the page, so the input row and
 * the Send button stay above it.
 */
export const VIEWPORT_META =
  "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content";

export const INSET_TOP_VAR = "--hb-inset-top";
export const INSET_BOTTOM_VAR = "--hb-inset-bottom";
export const VIEWPORT_W_VAR = "--hb-vw";
export const VIEWPORT_H_VAR = "--hb-vh";
/** The visual viewport's top offset: iOS shifts it when the keyboard opens (UI v2 stage 3). */
export const VIEWPORT_T_VAR = "--hb-vt";

/** At or below this visual height on a phone-width screen, the layout switches to its compact form. */
export const COMPACT_MAX_HEIGHT = 560;
export const PHONE_MAX_WIDTH = 760;

/** Whole pixels, never negative or non-finite. */
export function wholePx(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

export function isCompact(width: number, height: number): boolean {
  return (
    wholePx(width) > 0 &&
    wholePx(width) <= PHONE_MAX_WIDTH &&
    wholePx(height) > 0 &&
    wholePx(height) <= COMPACT_MAX_HEIGHT
  );
}

export interface StyleHost {
  style: {
    setProperty(name: string, value: string): void;
    removeProperty(name: string): unknown;
  };
}
export interface Measurable {
  getBoundingClientRect(): { height: number };
}
export interface ObserverLike<T> {
  observe(target: T): void;
  disconnect(): void;
}
export interface VisualViewportLike {
  width: number;
  height: number;
  scale: number;
  /** Top offset of the visual viewport inside the layout viewport; absent in old fakes. */
  offsetTop?: number;
  addEventListener(type: "resize" | "scroll", listener: () => void): void;
  removeEventListener(type: "resize" | "scroll", listener: () => void): void;
}
export interface LayoutEnv<T extends Measurable> {
  ResizeObserver?: new (callback: () => void) => ObserverLike<T>;
  visualViewport?: VisualViewportLike | null;
}
export interface WatchOptions<T extends Measurable> {
  host: StyleHost;
  top: T | null;
  bottom: T | null;
  env: LayoutEnv<T>;
  /** Called with the visual viewport size in CSS pixels. */
  onViewport?: (width: number, height: number) => void;
}

/** Measures the border box (padding and safe-area included), rounded to whole pixels. */
export function measureHeight(el: Measurable | null): number {
  return el ? wholePx(el.getBoundingClientRect().height) : 0;
}

/**
 * Publishes --hb-inset-top and --hb-inset-bottom (and the visual viewport size as --hb-vw and
 * --hb-vh) on the host, and keeps them current. The renderer reads the insets to keep the network
 * clear of the panels. Returns a function that stops watching and removes the properties.
 * Without ResizeObserver or visualViewport it publishes once and does not throw.
 */
export function watchLayout<T extends Measurable>(
  opts: WatchOptions<T>,
): () => void {
  const { host, top, bottom, env } = opts;
  const last = new Map<string, string>();
  const set = (name: string, value: string) => {
    if (last.get(name) === value) return;
    last.set(name, value);
    host.style.setProperty(name, value);
  };
  const publishInsets = () => {
    set(INSET_TOP_VAR, `${measureHeight(top)}px`);
    set(INSET_BOTTOM_VAR, `${measureHeight(bottom)}px`);
  };
  const vv = env.visualViewport ?? null;
  const publishViewport = () => {
    if (!vv) return;
    // Scale is applied so pinch zoom does not shrink the sizes the interface derives from this.
    const scale = Number.isFinite(vv.scale) && vv.scale > 0 ? vv.scale : 1;
    const w = wholePx(vv.width * scale);
    const h = wholePx(vv.height * scale);
    if (w === 0 || h === 0) return;
    set(VIEWPORT_W_VAR, `${w}px`);
    set(VIEWPORT_H_VAR, `${h}px`);
    // Pinch zoom: the hero keeps the top of the layout viewport, as the size does above.
    set(VIEWPORT_T_VAR, `${scale > 1.01 ? 0 : wholePx(vv.offsetTop ?? 0)}px`);
    opts.onViewport?.(w, h);
  };
  const update = () => {
    publishInsets();
    publishViewport();
  };
  update();
  let observer: ObserverLike<T> | null = null;
  if (env.ResizeObserver) {
    observer = new env.ResizeObserver(update);
    if (top) observer.observe(top);
    if (bottom) observer.observe(bottom);
  }
  vv?.addEventListener("resize", update);
  vv?.addEventListener("scroll", update);
  return () => {
    observer?.disconnect();
    vv?.removeEventListener("resize", update);
    vv?.removeEventListener("scroll", update);
    for (const name of last.keys()) host.style.removeProperty(name);
    last.clear();
  };
}

/**
 * A tiny fake browser for renderer tests: a host element, canvases with a recording 2D context,
 * and a manual animation clock. No DOM library needed.
 */

export interface DrawCall {
  name: string;
  args: unknown[];
}

export interface FakeContext2D {
  calls: DrawCall[];
  [key: string]: unknown;
}

/** A 2D context that records every method call and keeps every property it is given. */
export function createFakeContext(): FakeContext2D {
  const calls: DrawCall[] = [];
  const props: Record<string, unknown> = {};
  return new Proxy({ calls } as FakeContext2D, {
    get: (target, prop) => {
      if (typeof prop !== "string") return undefined;
      if (prop === "calls") return target.calls;
      if (prop in props) return props[prop];
      if (prop === "createRadialGradient" || prop === "createLinearGradient") {
        return (...args: unknown[]) => {
          calls.push({ name: prop, args });
          return { addColorStop: () => {} };
        };
      }
      return (...args: unknown[]) => {
        calls.push({ name: prop, args });
      };
    },
    set: (_target, prop, value) => {
      if (typeof prop === "string") props[prop] = value;
      return true;
    },
  });
}

export class FakeCanvas {
  width = 300;
  height = 150;
  style: Record<string, string> = {};
  removed = false;
  readonly context = createFakeContext();
  /** Set to false to simulate a browser that cannot give a 2D context. */
  has2d = true;
  /** Set to true to simulate toBlob failing. */
  failBlob = false;

  getContext(kind: string): FakeContext2D | null {
    return kind === "2d" && this.has2d ? this.context : null;
  }

  toBlob(callback: (blob: Blob | null) => void, type?: string): void {
    callback(
      this.failBlob ? null : new Blob(["png"], { type: type ?? "image/png" }),
    );
  }

  remove(): void {
    this.removed = true;
  }
}

export interface FakeHostOptions {
  width?: number;
  height?: number;
  has2d?: boolean;
}

export class FakeHost {
  clientWidth: number;
  clientHeight: number;
  readonly children: FakeCanvas[] = [];
  readonly created: FakeCanvas[] = [];
  readonly has2d: boolean;
  readonly ownerDocument = {
    createElement: (tag: string): FakeCanvas => {
      if (tag !== "canvas")
        throw new Error(`fake document cannot create <${tag}>`);
      const c = new FakeCanvas();
      c.has2d = this.has2d;
      this.created.push(c);
      return c;
    },
  };

  constructor(options: FakeHostOptions = {}) {
    this.clientWidth = options.width ?? 390;
    this.clientHeight = options.height ?? 844;
    this.has2d = options.has2d ?? true;
  }

  appendChild(child: FakeCanvas): FakeCanvas {
    this.children.push(child);
    return child;
  }

  /** The host as the renderer sees it. The fake only implements what renderers use. */
  asElement(): HTMLElement {
    return this as unknown as HTMLElement;
  }
}

/** Manual requestAnimationFrame. Time only moves when a test says so. */
export class ManualClock {
  private time = 0;
  private nextId = 1;
  private callbacks = new Map<number, (t: number) => void>();

  readonly raf = (callback: (t: number) => void): number => {
    const id = this.nextId++;
    this.callbacks.set(id, callback);
    return id;
  };

  readonly caf = (id: number): void => {
    this.callbacks.delete(id);
  };

  get now(): number {
    return this.time;
  }

  /** Frames waiting to run. Zero after dispose means the loop is released. */
  get pending(): number {
    return this.callbacks.size;
  }

  /** Run one frame, then let promise continuations settle. */
  async frame(stepMs = 16): Promise<void> {
    this.time += stepMs;
    const due = [...this.callbacks.entries()];
    this.callbacks.clear();
    for (const [, cb] of due) cb(this.time);
    for (let i = 0; i < 20; i++) await Promise.resolve();
  }

  async frames(count: number, stepMs = 16): Promise<void> {
    for (let i = 0; i < count; i++) await this.frame(stepMs);
  }

  /** Run frames until the check passes. Returns how many frames it took, or null at the limit. */
  async until(
    check: () => boolean,
    maxFrames = 3000,
    stepMs = 16,
  ): Promise<number | null> {
    for (let i = 0; i < maxFrames; i++) {
      if (check()) return i;
      await this.frame(stepMs);
    }
    return check() ? maxFrames : null;
  }
}

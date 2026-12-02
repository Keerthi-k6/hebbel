// Test helper: a fake AudioContext that records what the engine does, so no browser is needed.

export interface Fake {
  Ctor: new () => AudioContext;
  instances: FakeCtx[];
  freqs: { f: number; t: number }[];
}

export interface FakeCtx {
  state: string;
  currentTime: number;
  closed: boolean;
  resumeCalls: number;
  setState(s: string): void;
}

// Any property of the fake is a callable node; sets are stored. A generic stand-in for audio nodes and params.
function node(): unknown {
  const store = new Map<string | symbol, unknown>();
  const target = (() => node()) as unknown as object;
  return new Proxy(target, {
    get(_t, key) {
      if (key === "then") return undefined;
      if (!store.has(key)) store.set(key, node());
      return store.get(key);
    },
    set(_t, key, value) {
      store.set(key, value);
      return true;
    },
    apply() {
      return node();
    },
  });
}

export interface FakeOptions {
  resume?: "ok" | "reject" | "throw";
  noPanner?: boolean;
  closeRejects?: boolean;
  startState?: string;
}

export function makeFake(opts: FakeOptions = {}): Fake {
  const fake: Fake = {
    Ctor: null as unknown as Fake["Ctor"],
    instances: [],
    freqs: [],
  };
  class FakeAudioContext {
    state = opts.startState ?? "suspended";
    currentTime = 0;
    sampleRate = 8000;
    destination = node();
    closed = false;
    resumeCalls = 0;
    private listeners: (() => void)[] = [];
    constructor() {
      fake.instances.push(this as unknown as FakeCtx);
      if (opts.noPanner)
        (this as Record<string, unknown>).createStereoPanner = undefined;
    }
    createStereoPanner() {
      return node();
    }
    createBuffer(ch: number, n: number) {
      const data = new Float32Array(n);
      return { getChannelData: () => data, numberOfChannels: ch, length: n };
    }
    createOscillator() {
      const o = node() as Record<string, unknown>;
      o.frequency = {
        value: 0,
        setValueAtTime: (f: number, t: number) => fake.freqs.push({ f, t }),
        exponentialRampToValueAtTime: () => undefined,
      };
      return o;
    }
    createGain() {
      return node();
    }
    createBiquadFilter() {
      return node();
    }
    createDynamicsCompressor() {
      return node();
    }
    createConvolver() {
      return node();
    }
    createBufferSource() {
      return node();
    }
    addEventListener(_: string, fn: () => void) {
      this.listeners.push(fn);
    }
    removeEventListener() {}
    setState(s: string) {
      this.state = s;
      for (const fn of this.listeners) fn();
    }
    resume() {
      this.resumeCalls++;
      if (opts.resume === "throw") throw new Error("resume threw");
      if (opts.resume === "reject") return Promise.reject(new Error("no"));
      this.setState("running");
      return Promise.resolve();
    }
    close() {
      this.closed = true;
      return opts.closeRejects
        ? Promise.reject(new Error("close"))
        : Promise.resolve();
    }
  }
  fake.Ctor = FakeAudioContext as unknown as Fake["Ctor"];
  return fake;
}

export function memoryStorage(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    map: m,
  };
}

export const throwingStorage = {
  getItem(): string | null {
    throw new Error("denied");
  },
  setItem(): void {
    throw new Error("denied");
  },
};

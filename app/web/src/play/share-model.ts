import { safeImageSrc } from "../components/ShareCard";
import { copyWithFallback, type ShareEnv } from "./share-env";

export type Step = "idle" | "copied" | "manual";

export interface ShareState {
  text: Step;
  link: Step;
  /** The native share sheet: shown only when it exists. */
  shared: "idle" | "done" | "failed";
  picture:
    | { status: "loading" }
    | { status: "none" }
    | { status: "ready"; src: string };
}

export const SNAPSHOT_TIMEOUT_MS = 8000;

export const INITIAL_SHARE_STATE: ShareState = {
  text: "idle",
  link: "idle",
  shared: "idle",
  picture: { status: "loading" },
};

export interface ShareModelOptions {
  env: ShareEnv;
  /** The renderer's snapshot(). May reject or return junk: the card works without it. */
  loadSnapshot: () => Promise<Blob>;
  timeoutMs?: number;
}

/**
 * The state behind the share section: copy with fallbacks, the optional native share sheet and
 * the snapshot picture. It owns the object URL and releases it on `dispose`.
 */
export class ShareModel {
  private state: ShareState = INITIAL_SHARE_STATE;
  private readonly listeners = new Set<() => void>();
  private url: string | null = null;
  private disposed = false;
  private token = 0;

  constructor(private readonly o: ShareModelOptions) {}

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  getState = (): ShareState => this.state;

  get canShare(): boolean {
    return typeof this.o.env.nativeShare === "function";
  }

  private set(patch: Partial<ShareState>): void {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }

  async copyText(text: string): Promise<boolean> {
    const out = await copyWithFallback(this.o.env, text);
    this.set({ text: out });
    return out === "copied";
  }

  async copyLink(link: string): Promise<boolean> {
    const out = await copyWithFallback(this.o.env, link);
    this.set({ link: out });
    return out === "copied";
  }

  /** Does nothing when the API is missing. A cancelled sheet is not an error. */
  async share(data: {
    title: string;
    text: string;
    url?: string;
  }): Promise<void> {
    const fn = this.o.env.nativeShare;
    if (!fn) return;
    try {
      await fn(data);
      this.set({ shared: "done" });
    } catch (e) {
      const cancelled =
        typeof e === "object" && e !== null && "name" in e
          ? (e as { name: unknown }).name === "AbortError"
          : false;
      this.set({
        shared: cancelled ? "idle" : "failed",
        text: cancelled ? this.state.text : "manual",
      });
    }
  }

  /** Takes the picture. Any failure leaves the card without one. */
  async takeSnapshot(): Promise<void> {
    const run = ++this.token;
    this.release();
    this.set({ picture: { status: "loading" } });
    const none = () => {
      if (run === this.token) this.set({ picture: { status: "none" } });
    };
    const { env } = this.o;
    if (!env.createObjectURL) return none();
    let blob: unknown;
    try {
      blob = await withTimeout(
        this.o.loadSnapshot(),
        this.o.timeoutMs ?? SNAPSHOT_TIMEOUT_MS,
      );
    } catch {
      return none();
    }
    if (run !== this.token || this.disposed) return;
    if (
      !(blob instanceof Blob) ||
      !/^image\/(png|jpeg|webp)$/.test(blob.type) ||
      blob.size === 0
    ) {
      return none();
    }
    let url: string;
    try {
      url = env.createObjectURL(blob);
    } catch {
      return none();
    }
    if (safeImageSrc(url) === null) {
      this.revoke(url);
      return none();
    }
    this.url = url;
    this.set({ picture: { status: "ready", src: url } });
  }

  private revoke(url: string): void {
    try {
      this.o.env.revokeObjectURL?.(url);
    } catch {
      // Nothing more to release.
    }
  }

  private release(): void {
    if (this.url) this.revoke(this.url);
    this.url = null;
  }

  /** Releases the object URL. Late results are dropped. */
  dispose(): void {
    this.disposed = true;
    this.token++;
    this.release();
    this.listeners.clear();
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error("timeout")), ms);
    Promise.resolve(p).then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (e) => {
        clearTimeout(id);
        reject(e);
      },
    );
  });
}

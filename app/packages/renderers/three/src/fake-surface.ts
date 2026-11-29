import type { Surface, SurfaceFactory } from "./surface";

/** A recording 3D surface for tests. Counts what a frame drew. */
export class FakeSurface implements Surface {
  frames = 0;
  boards = 0;
  destroyed = false;
  quality: "high" | "low" | null = null;
  /** True when the surface would run its bloom pass: high quality only. */
  get bloom(): boolean {
    return this.quality === "high";
  }
  size = { width: 0, height: 0, dpr: 0 };
  camera = { yaw: 0, pitch: 0, shakeX: 0, shakeY: 0 };
  mascotKeys: string[] = [];
  lastFrame: Record<string, number> = {};
  private current: Record<string, number> = {};

  private count(name: string): void {
    this.current[name] = (this.current[name] ?? 0) + 1;
  }

  resize(width: number, height: number, dpr: number): void {
    this.size = { width, height, dpr };
  }
  setBoard(): void {
    this.boards++;
  }
  setQuality(quality: "high" | "low"): void {
    this.quality = quality;
  }
  begin(shakeX: number, shakeY: number, yaw: number, pitch: number): void {
    this.current = {};
    this.camera = { yaw, pitch, shakeX, shakeY };
  }
  edge(): void {
    this.count("edge");
  }
  node(): void {
    this.count("node");
  }
  glow(): void {
    this.count("glow");
  }
  dot(): void {
    this.count("dot");
  }
  ring(): void {
    this.count("ring");
  }
  mark(): void {
    this.count("mark");
  }
  mascot(key: string): void {
    this.count("mascot");
    if (this.mascotKeys[this.mascotKeys.length - 1] !== key)
      this.mascotKeys.push(key);
  }
  text(): void {
    this.count("text");
  }
  end(): void {
    this.frames++;
    this.lastFrame = this.current;
  }
  async snapshot(): Promise<Blob> {
    if (this.destroyed) throw new Error("renderer is not mounted");
    return new Blob(["png"], { type: "image/png" });
  }
  destroy(): void {
    this.destroyed = true;
  }
}

export function fakeSurfaceFactory(): {
  factory: SurfaceFactory;
  made: FakeSurface[];
} {
  const made: FakeSurface[] = [];
  return {
    made,
    factory: async (_host, size) => {
      const s = new FakeSurface();
      s.size = { ...size };
      made.push(s);
      return s;
    },
  };
}

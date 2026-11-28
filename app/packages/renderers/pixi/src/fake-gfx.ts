import type { Gfx, GfxFactory } from "./gfx";

/** A recording drawing surface for tests. Counts what a frame drew. */
export class FakeGfx implements Gfx {
  frames = 0;
  boards = 0;
  destroyed = false;
  size = { width: 0, height: 0, dpr: 0 };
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
  begin(): void {
    this.current = {};
  }
  line(): void {
    this.count("line");
  }
  disc(): void {
    this.count("disc");
  }
  ring(): void {
    this.count("ring");
  }
  rect(): void {
    this.count("rect");
  }
  poly(): void {
    this.count("poly");
  }
  glow(): void {
    this.count("glow");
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

export function fakeGfxFactory(): { factory: GfxFactory; made: FakeGfx[] } {
  const made: FakeGfx[] = [];
  return {
    made,
    factory: async (_host, size) => {
      const g = new FakeGfx();
      g.size = { ...size };
      made.push(g);
      return g;
    },
  };
}

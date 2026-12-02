import { describe, expect, it } from "vitest";
import { createFakeContext, FakeHost } from "../../conformance/src";
import {
  FILAMENT_RGB,
  generateWorld,
  MAX_DUST,
  MAX_FAR,
  MAX_STARS,
  MOTE_RGB,
  NEBULA,
  StageBlend,
  WorldArt,
  worldParams,
} from "./world";

describe("worldParams", () => {
  it("fills in as the stage rises", () => {
    const rows = [0, 1, 2, 3, 4].map((s) => worldParams(s, false));
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1];
      const b = rows[i];
      if (!a || !b) throw new Error("missing row");
      expect(b.stars).toBeGreaterThan(a.stars);
      expect(b.dust).toBeGreaterThan(a.dust);
      expect(b.far).toBeGreaterThan(a.far);
      expect(b.motes).toBeGreaterThanOrEqual(a.motes);
      expect(b.nebulaAlpha).toBeGreaterThan(a.nebulaAlpha);
      expect(b.mascotScale).toBeGreaterThan(a.mascotScale);
    }
    expect(rows[4]?.stars).toBe(MAX_STARS);
    expect(rows[4]?.dust).toBe(MAX_DUST);
    expect(rows[4]?.far).toBe(MAX_FAR);
    expect(new Set(rows.map((r) => r.tint)).size).toBe(5);
  });

  it("drops nebula, dust, motes and glow at low quality", () => {
    for (const s of [0, 2, 4]) {
      const low = worldParams(s, true);
      const high = worldParams(s, false);
      expect(low.nebulaAlpha).toBe(0);
      expect(low.dust).toBe(0);
      expect(low.motes).toBe(0);
      expect(low.glow).toBe(false);
      expect(low.stars).toBeLessThan(high.stars);
      expect(low.far).toBeLessThan(high.far);
    }
  });

  it("fades the tint between stages instead of snapping", () => {
    const a = worldParams(1, false).tint.split(",").map(Number);
    const mid = worldParams(1.5, false).tint.split(",").map(Number);
    const b = worldParams(2, false).tint.split(",").map(Number);
    expect(mid).not.toEqual(a);
    expect(mid).not.toEqual(b);
    mid.forEach((c, i) => {
      expect(c).toBeGreaterThanOrEqual(Math.min(a[i] ?? 0, b[i] ?? 0));
      expect(c).toBeLessThanOrEqual(Math.max(a[i] ?? 0, b[i] ?? 0));
    });
  });

  it("clamps a stage outside 0 to 4 and survives NaN", () => {
    expect(worldParams(9, false)).toEqual(worldParams(4, false));
    expect(worldParams(-3, false)).toEqual(worldParams(0, false));
    expect(worldParams(Number.NaN, false).stars).toBe(
      worldParams(0, false).stars,
    );
  });
});

describe("StageBlend", () => {
  it("shows the first stage at once, then cross-fades later changes", () => {
    const b = new StageBlend();
    b.set(1, 0, 2600);
    expect(b.value(0)).toBe(1);
    b.set(3, 1000, 2600);
    expect(b.value(1000)).toBe(1);
    const mid = b.value(2300);
    expect(mid).toBeGreaterThan(1.5);
    expect(mid).toBeLessThan(2.5);
    const samples = [1000, 1500, 2000, 2500, 3000, 3500].map((t) => b.value(t));
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]).toBeGreaterThanOrEqual(samples[i - 1] ?? 0);
    }
    expect(b.value(3600)).toBe(3);
    expect(b.value(99999)).toBe(3);
  });

  it("starts a new fade from where the last one had got to", () => {
    const b = new StageBlend();
    b.set(0, 0, 1000);
    b.set(4, 0, 1000);
    const half = b.value(500);
    b.set(0, 500, 1000);
    expect(b.value(500)).toBeCloseTo(half);
    expect(b.value(1500)).toBe(0);
  });

  it("rounds and clamps a bad stage", () => {
    const b = new StageBlend();
    b.set(7, 0, 100);
    expect(b.to).toBe(4);
    b.set(-5, 10, 100);
    expect(b.to).toBe(0);
  });
});

describe("generateWorld", () => {
  it("is repeatable and keeps every position on screen", () => {
    expect(generateWorld(5)).toEqual(generateWorld(5));
    const w = generateWorld();
    for (const f of [...w.stars, ...w.dust, ...w.far, ...w.motes]) {
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.x).toBeLessThanOrEqual(1);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeLessThanOrEqual(1);
    }
    w.far.forEach((f, i) => {
      for (const j of f.link) expect(j).toBeLessThan(i);
    });
  });
});

describe("WorldArt.draw", () => {
  function run(low: boolean, stage: number) {
    const host = new FakeHost();
    const art = new WorldArt(host.ownerDocument as unknown as Document);
    const ctx = createFakeContext();
    art.draw(
      ctx as unknown as CanvasRenderingContext2D,
      390,
      844,
      1000,
      0.1,
      0,
      worldParams(stage, low),
      1,
    );
    return ctx.calls;
  }

  it("blits nebula and glows at high quality only", () => {
    const high = run(false, 4).filter((c) => c.name === "drawImage").length;
    const low = run(true, 4).filter((c) => c.name === "drawImage").length;
    expect(high).toBeGreaterThan(10);
    expect(low).toBe(0);
  });

  it("curves its filaments and never draws a straight filament", () => {
    const calls = run(false, 4);
    expect(calls.some((c) => c.name === "quadraticCurveTo")).toBe(true);
    expect(calls.some((c) => c.name === "lineTo")).toBe(false);
  });

  it("draws less at the first stage than at the last", () => {
    expect(run(false, 0).length).toBeLessThan(run(false, 4).length);
  });
});

describe("the world backdrop's palette (D-089 item 1)", () => {
  it("pins the nebula clouds to the page's NEBULA table (T:1313), value for value", () => {
    // var NEBULA = [[.22,.3,.7,"40,200,170",0], [.8,.72,.75,"60,170,255",1],
    //   [.55,.12,.5,"140,110,255",2], [.12,.85,.6,"61,255,122",3],
    //   [.9,.2,.55,"77,226,255",4], [.45,.6,.9,"30,120,140",2]];
    const page: readonly (readonly [number, number, number, string, number])[] =
      [
        [0.22, 0.3, 0.7, "40,200,170", 0],
        [0.8, 0.72, 0.75, "60,170,255", 1],
        [0.55, 0.12, 0.5, "140,110,255", 2],
        [0.12, 0.85, 0.6, "61,255,122", 3],
        [0.9, 0.2, 0.55, "77,226,255", 4],
        [0.45, 0.6, 0.9, "30,120,140", 2],
      ];
    expect(NEBULA).toEqual(page);
  });

  it("pins the drifting motes to the page's three colours (T:1061)", () => {
    // var motes = ... c: ["77,226,255", "61,255,122", "157,230,255"][i % 3];
    expect([...MOTE_RGB]).toEqual(["77,226,255", "61,255,122", "157,230,255"]);
  });

  it("pins the distant filaments to the page's colour (T:1360)", () => {
    // bAdd("77,226,255", (.03 + .04 * w) * fade, 1, ...);
    expect(FILAMENT_RGB).toBe("77,226,255");
  });
});

import type { MascotMood, SceneRenderer } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  type CreateRenderer,
  checkDispose,
  checkHookOrder,
  checkMethods,
  checkSpeedScaling,
  checkSurface,
  MOODS,
} from "./checks";
import type { ManualClock } from "./fake-dom";

/**
 * A fake renderer that does the least it can. `flaws` switch on the bugs
 * the kit exists to catch.
 */
interface Flaws {
  hooksBackwards?: boolean;
  ignoreSpeed?: boolean;
  leakLoop?: boolean;
  missingSnapshot?: boolean;
  badId?: boolean;
  moods?: MascotMood[];
  oldMoodsOnly?: boolean;
}

function fake(flaws: Flaws): CreateRenderer {
  return ({ clock }) => {
    let speed = 1;
    let loop: number | null = null;
    let disposed = false;
    let tick = 0;
    const waiters: { at: number; fn: () => void }[] = [];
    const frame = (c: ManualClock) => (t: number) => {
      tick += 16 * (flaws.ignoreSpeed ? 1 : speed);
      for (const w of waiters.splice(0)) {
        if (w.at <= tick) w.fn();
        else waiters.push(w);
      }
      void t;
      loop = clock.raf(frame(c));
    };
    const sleep = (ms: number) =>
      disposed
        ? Promise.resolve()
        : new Promise<void>((res) => waiters.push({ at: tick + ms, fn: res }));
    const r: Partial<SceneRenderer> & Record<string, unknown> = {
      id: (flaws.badId ? "three" : "canvas") as "canvas",
      mount: async () => {
        loop = clock.raf(frame(clock));
      },
      resize: () => {},
      setNetwork: () => {},
      setMascot: (m) => {
        const old = ["awake", "meh", "sad", "sleep", "happy"];
        if (flaws.oldMoodsOnly && !old.includes(m.mood)) {
          throw new RangeError(`unknown mood ${m.mood}`);
        }
        flaws.moods?.push(m.mood);
      },
      playBatch: async (plan, hooks) => {
        if (plan.path.some((n) => n.layer > 10)) {
          throw new RangeError("path outside the network");
        }
        await sleep(600);
        if (flaws.hooksBackwards) hooks?.onBackwardDone?.();
        else hooks?.onRouteLaid?.();
        await sleep(400);
        hooks?.onSignalArrived?.();
        await sleep(400);
        if (flaws.hooksBackwards) hooks?.onRouteLaid?.();
        else hooks?.onBackwardDone?.();
      },
      playEpochEnd: async () => {},
      setSpeed: (m: number) => {
        if (m <= 0) throw new RangeError("bad");
        speed = m;
      },
      setQuality: () => {},
      snapshot: async () => new Blob(["x"]),
      dispose: () => {
        disposed = true;
        if (!flaws.leakLoop && loop !== null) clock.caf(loop);
        for (const w of waiters.splice(0)) w.fn();
      },
    };
    if (flaws.missingSnapshot) delete r.snapshot;
    return r as unknown as SceneRenderer;
  };
}

describe("conformance checks", () => {
  it("pass for a well-behaved renderer", async () => {
    const make = fake({});
    expect(await checkMethods(make)).toEqual([]);
    expect(await checkHookOrder(make)).toEqual([]);
    expect(await checkDispose(make)).toEqual([]);
  });

  it("flag a missing method", async () => {
    const problems = await checkMethods(fake({ missingSnapshot: true }));
    expect(problems).toContain("missing method snapshot");
  });

  it("accept the canvas id and reject any other id", async () => {
    expect(await checkMethods(fake({}))).toEqual([]);
    const problems = await checkMethods(fake({ badId: true }));
    expect(problems).toContain('id "three" is not canvas');
  });

  it("reject pixi, which was dropped", async () => {
    const make: CreateRenderer = async (env) => {
      const r = await fake({})(env);
      (r as { id: string }).id = "pixi";
      return r;
    };
    expect(await checkMethods(make)).toContain('id "pixi" is not canvas');
  });

  it("accept every mood in setMascot", async () => {
    const moods: MascotMood[] = [];
    await checkSurface(fake({ moods }));
    for (const mood of MOODS) expect(moods).toContain(mood);
    expect(MOODS).toHaveLength(10);
  });

  it("surface a renderer that only knows the old moods", async () => {
    await expect(checkSurface(fake({ oldMoodsOnly: true }))).rejects.toThrow(
      "unknown mood listen",
    );
  });

  it("flag hooks that fire in the wrong order", async () => {
    const problems = await checkHookOrder(fake({ hooksBackwards: true }));
    expect(
      problems.some((p) => p.includes("expected [route,signal,backward]")),
    ).toBe(true);
  });

  it("flag a renderer that ignores setSpeed", async () => {
    const problems = await checkSpeedScaling(fake({ ignoreSpeed: true }));
    expect(problems.some((p) => p.includes("speed 3 took"))).toBe(true);
  });

  it("flag a dispose that leaks the loop", async () => {
    const problems = await checkDispose(fake({ leakLoop: true }));
    expect(
      problems.some((p) => p.includes("still scheduled after dispose")),
    ).toBe(true);
  });
});

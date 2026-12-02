import type { MascotMood, SceneRenderer } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  type CreateRenderer,
  checkDispose,
  checkDrag,
  checkHookOrder,
  checkInsets,
  checkLayerLit,
  checkMethods,
  checkOneBatchAtATime,
  checkSpeedScaling,
  checkSurface,
  checkTraceHooks,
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
  noBusyGuard?: boolean;
  lateResolve?: boolean;
  missingSnapshot?: boolean;
  badId?: boolean;
  moods?: MascotMood[];
  oldMoodsOnly?: boolean;
  leakListeners?: boolean;
  noPanY?: boolean;
  throwOnBadInsets?: boolean;
  dragThrows?: boolean;
  /** Draw only the last mood of a burst, so earlier faces are never painted. */
  drawnMoods?: MascotMood[];
  /** Fire the optional layer hook the wrong number of times, out of order, with a bad count. */
  layerLitWrong?: boolean;
  /** Fire the optional trace hooks correctly, between the arrival and the backward done. */
  traceRight?: boolean;
  /** Fire the optional trace hooks wrong: out of order, bad pan, a fizzle on a success. */
  traceWrong?: boolean;
}

function fake(flaws: Flaws): CreateRenderer {
  return ({ clock }) => {
    let speed = 1;
    let current: MascotMood = "awake";
    let teardown: (() => void) | null = null;
    let loop: number | null = null;
    let disposed = false;
    let tick = 0;
    let busy = false;
    const waiters: { at: number; fn: () => void }[] = [];
    const frame = (c: ManualClock) => (t: number) => {
      tick += 16 * (flaws.ignoreSpeed ? 1 : speed);
      flaws.drawnMoods?.push(current);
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
      mount: async (host: HTMLElement) => {
        const doc = host.ownerDocument;
        const canvas = doc.createElement("canvas");
        canvas.style.cssText = flaws.noPanY
          ? "display:block"
          : "display:block;touch-action:pan-y";
        host.appendChild(canvas);
        const onDown = () => {
          if (flaws.dragThrows) throw new Error("drag broke");
        };
        canvas.addEventListener("pointerdown", onDown);
        if (!flaws.leakListeners)
          teardown = () => canvas.removeEventListener("pointerdown", onDown);
        loop = clock.raf(frame(clock));
        const raw =
          doc.defaultView
            ?.getComputedStyle(host)
            .getPropertyValue("--hb-inset-top") ?? "";
        if (
          flaws.throwOnBadInsets &&
          raw !== "" &&
          !/^\d+(\.\d+)?px$/.test(raw)
        )
          throw new Error(`bad inset "${raw}"`);
      },
      resize: () => {},
      setNetwork: () => {},
      setMascot: (m) => {
        current = m.mood;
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
        if (busy && !flaws.noBusyGuard) throw new Error("already playing");
        busy = true;
        try {
          await playSteps(plan, hooks);
        } finally {
          busy = false;
        }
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
        teardown?.();
        if (!flaws.leakLoop && loop !== null) clock.caf(loop);
        for (const w of waiters.splice(0)) w.fn();
      },
    };
    const playSteps = async (
      _plan: unknown,
      hooks: import("@hebbel/contracts").BatchHooks | undefined,
    ) => {
      await sleep(600);
      if (flaws.layerLitWrong) {
        hooks?.onLayerLit?.(1, 5);
        hooks?.onLayerLit?.(0, 5);
      }
      if (flaws.hooksBackwards) hooks?.onBackwardDone?.();
      else hooks?.onRouteLaid?.();
      await sleep(400);
      hooks?.onSignalArrived?.();
      if (flaws.traceRight || flaws.traceWrong) {
        const fail =
          (_plan as { reachesOutput?: boolean }).reachesOutput === false;
        if (flaws.traceWrong) {
          hooks?.onTraceNode?.(1, 2, 0);
          hooks?.onTraceNode?.(0, 2, 5);
          if (!fail) hooks?.onTraceFizzle?.();
          hooks?.onTraceDone?.();
          hooks?.onTraceDone?.();
        } else {
          const count = 3;
          const last = fail ? count - 1 : count;
          for (let i = 0; i < last; i++)
            hooks?.onTraceNode?.(i, count, (i / (count - 1)) * 2 - 1);
          if (fail) hooks?.onTraceFizzle?.();
          hooks?.onTraceDone?.();
        }
      }
      await sleep(400);
      if (flaws.hooksBackwards) hooks?.onRouteLaid?.();
      else hooks?.onBackwardDone?.();
      if (flaws.lateResolve) await sleep(2000);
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

  it("skip the layer-hook check for a renderer that never calls it", async () => {
    expect(await checkLayerLit(fake({}))).toEqual([]);
  });

  it("flag a layer hook with the wrong count, order and steps (failure path)", async () => {
    const problems = await checkLayerLit(fake({ layerLitWrong: true }));
    expect(
      problems.some((p) => p.includes("onLayerLit fired 2 times, expected 4")),
    ).toBe(true);
    expect(problems.some((p) => p.includes("carried step 1"))).toBe(true);
    expect(problems.some((p) => p.includes("carried steps 5"))).toBe(true);
  });

  it("skip the trace-hook check for a renderer that never calls them", async () => {
    expect(await checkTraceHooks(fake({}))).toEqual([]);
  });

  it("pass the trace-hook check when the hooks are well behaved", async () => {
    expect(await checkTraceHooks(fake({ traceRight: true }))).toEqual([]);
  });

  it("flag trace hooks out of order, out of range, or fizzling a success (failure path)", async () => {
    const problems = await checkTraceHooks(fake({ traceWrong: true }));
    expect(problems.some((p) => p.includes("not strictly increasing"))).toBe(
      true,
    );
    expect(problems.some((p) => p.includes("expected -1 to 1"))).toBe(true);
    expect(
      problems.some((p) =>
        p.includes("onTraceFizzle fired for a batch that reaches the output"),
      ),
    ).toBe(true);
    expect(problems.some((p) => p.includes("onTraceDone fired 2 times"))).toBe(
      true,
    );
  });

  it("pass the one-batch-at-a-time check for a well-behaved renderer", async () => {
    expect(await checkOneBatchAtATime(fake({}))).toEqual([]);
  });

  it("flag a renderer that accepts a second batch while one runs", async () => {
    const problems = await checkOneBatchAtATime(fake({ noBusyGuard: true }));
    expect(problems.some((p) => p.includes("must reject with an Error"))).toBe(
      true,
    );
  });

  it("flag a playBatch that resolves long after onBackwardDone", async () => {
    const problems = await checkHookOrder(fake({ lateResolve: true }));
    expect(problems.some((p) => p.includes("expected right after"))).toBe(true);
  });

  it("flag a renderer that ignores setSpeed", async () => {
    const problems = await checkSpeedScaling(fake({ ignoreSpeed: true }));
    expect(problems.some((p) => p.includes("speed 3 took"))).toBe(true);
  });

  it("pass the inset and drag checks for a well-behaved renderer", async () => {
    expect(await checkInsets(fake({}))).toEqual([]);
    expect(await checkDrag(fake({}))).toEqual([]);
  });

  it("flag a renderer that breaks on garbage insets", async () => {
    const problems = await checkInsets(fake({ throwOnBadInsets: true }));
    expect(problems.some((p) => p.includes("garbage insets"))).toBe(true);
    expect(problems.some((p) => p.includes("no insets"))).toBe(false);
  });

  it("flag a canvas without touch-action pan-y", async () => {
    const problems = await checkDrag(fake({ noPanY: true }));
    expect(problems.some((p) => p.includes("pan-y"))).toBe(true);
  });

  it("flag a drag handler that throws", async () => {
    const problems = await checkDrag(fake({ dragThrows: true }));
    expect(problems.some((p) => p.includes("drag threw"))).toBe(true);
  });

  it("flag listeners left attached after dispose", async () => {
    const problems = await checkDispose(fake({ leakListeners: true }));
    expect(problems.some((p) => p.includes("listener(s) still attached"))).toBe(
      true,
    );
    expect(await checkDispose(fake({}))).toEqual([]);
  });

  it("paint a frame for every mood at every stage", async () => {
    const drawnMoods: MascotMood[] = [];
    await checkSurface(fake({ drawnMoods }));
    for (const mood of MOODS) {
      expect(
        drawnMoods.filter((m) => m === mood).length,
      ).toBeGreaterThanOrEqual(5);
    }
  });

  it("flag a dispose that leaks the loop", async () => {
    const problems = await checkDispose(fake({ leakLoop: true }));
    expect(
      problems.some((p) => p.includes("still scheduled after dispose")),
    ).toBe(true);
  });
});

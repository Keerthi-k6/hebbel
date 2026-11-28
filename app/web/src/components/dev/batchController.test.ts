import type { BatchHooks, BatchPlan } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  BatchController,
  batchStatus,
  type LogLine,
  PAUSE_MS,
  WATCHDOG_MS,
} from "./batchController";

type Fire = (hooks: BatchHooks, plan: BatchPlan) => Promise<void> | void;

/** Test harness. Sleeps are manual timers, so nothing really waits. */
function setup(fire: Fire) {
  const plans: BatchPlan[] = [];
  const sleeps: { ms: number; resolve: () => void }[] = [];
  const logs: LogLine[][] = [];
  const statuses: string[] = [];
  const playing: boolean[] = [];
  let clock = 0;
  const renderer = {
    playBatch: async (plan: BatchPlan, hooks?: BatchHooks) => {
      plans.push(plan);
      await fire(hooks ?? {}, plan);
    },
  };
  const controller = new BatchController(renderer, {
    now: () => (clock += 10),
    sleep: (ms) => new Promise((resolve) => sleeps.push({ ms, resolve })),
    onLog: (l) => logs.push([...l]),
    onStatus: (s) => statuses.push(s),
    onPlaying: (p) => playing.push(p),
  });
  const lastLog = () => (logs[logs.length - 1] ?? []).map((l) => l.text);
  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  return { controller, plans, sleeps, statuses, playing, lastLog, flush };
}

const goodOrder: Fire = (h) => {
  h.onRouteLaid?.();
  h.onSignalArrived?.();
  h.onBackwardDone?.();
};

describe("BatchController", () => {
  it("fills the readout with the hooks in order and says the order is ok", async () => {
    const t = setup(goodOrder);
    await t.controller.playOnce();
    expect(t.lastLog()).toEqual([
      "onRouteLaid",
      "onSignalArrived",
      "onBackwardDone",
      "playBatch resolved, order ok",
    ]);
    expect(t.plans).toHaveLength(1);
    expect(t.statuses[0]).toBe(
      "batch 1 of 7: route, then signal, then backward.",
    );
  });

  it("flags a wrong order", async () => {
    const t = setup((h) => {
      h.onSignalArrived?.();
      h.onRouteLaid?.();
      h.onBackwardDone?.();
    });
    await t.controller.playOnce();
    expect(t.lastLog().at(-1)).toMatch(
      /^order problem: call 1 was onSignalArrived/,
    );
  });

  it("says when hooks are missing", async () => {
    const t = setup((h) => h.onRouteLaid?.());
    await t.controller.playOnce();
    expect(t.lastLog().at(-1)).toBe("only 1 of 3 hooks fired");
  });

  it("shows a renderer error in the status line and stops", async () => {
    const t = setup(() => {
      throw new Error("plan edge 1:0:1 is not in the network");
    });
    const loop = t.controller.startLoop();
    await loop;
    expect(t.statuses.at(-1)).toBe(
      "playBatch failed: plan edge 1:0:1 is not in the network",
    );
    expect(t.lastLog().at(-1)).toMatch(/^playBatch failed/);
    expect(t.plans).toHaveLength(1); // no retry loop on failure
    expect(t.playing.at(-1)).toBe(false);
  });

  it("loops by itself with a pause between batches and cycles the position", async () => {
    const t = setup(goodOrder);
    void t.controller.startLoop();
    await t.flush();
    expect(t.plans.map((p) => p.position)).toEqual([1]);
    const pause = t.sleeps.find((s) => s.ms === PAUSE_MS);
    expect(pause).toBeDefined();
    pause?.resolve();
    await t.flush();
    expect(t.plans.map((p) => p.position)).toEqual([1, 2]);
    expect(t.statuses).toContain(
      "batch 2 of 7: route, then signal, then backward.",
    );
    t.controller.dispose();
  });

  it("stops looping after pause and runs one batch on playOnce", async () => {
    const t = setup(goodOrder);
    void t.controller.startLoop();
    await t.flush();
    t.controller.pause();
    t.sleeps.find((s) => s.ms === PAUSE_MS)?.resolve();
    await t.flush();
    expect(t.plans).toHaveLength(1);
    await t.controller.playOnce();
    expect(t.plans).toHaveLength(2);
    expect(t.statuses).toContain("Paused. Play batch runs one batch.");
  });

  it("drops the output of a run that was replaced", async () => {
    let release: () => void = () => {};
    let first = true;
    const t = setup((h) => {
      if (!first) return goodOrder(h, {} as BatchPlan);
      first = false;
      return new Promise<void>((r) => {
        release = () => {
          h.onRouteLaid?.();
          r();
        };
      });
    });
    const old = t.controller.playOnce();
    await t.flush();
    await t.controller.playOnce();
    release();
    await old;
    expect(t.lastLog().at(-1)).toBe("playBatch resolved, order ok");
    expect(t.lastLog()).toHaveLength(4);
  });

  it("warns when no hook arrives within the watchdog time", async () => {
    const t = setup(() => new Promise<void>(() => {}));
    void t.controller.playOnce();
    await t.flush();
    t.sleeps.find((s) => s.ms === WATCHDOG_MS)?.resolve();
    await t.flush();
    expect(t.statuses.at(-1)).toMatch(/^No hook calls after 5 seconds/);
  });

  it("says so when reduced motion is on", () => {
    expect(batchStatus(3, true)).toMatch(/Reduced motion is on/);
    expect(batchStatus(3, false)).not.toMatch(/Reduced motion/);
  });
});

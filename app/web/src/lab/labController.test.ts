import { describe, expect, it } from "vitest";
import { FAST_SPEED } from "../play/director";
import { type FakeLab, fakeLab } from "./fakeRenderer";
import { TIER_SCRIPT } from "./fixtures";
import { LabController, SKIP_SPEED } from "./labController";

function setup(): { r: FakeLab; c: LabController } {
  const r = fakeLab();
  let t = 0;
  const c = new LabController(r, { now: () => (t += 10) });
  return { r, c };
}

describe("LabController", () => {
  it("starts on prompt 1 with the network and mascot set", () => {
    const { r, c } = setup();
    expect(c.getSnapshot().position).toBe(1);
    expect(r.calls).toContain("setNetwork");
    expect(r.calls.some((x) => x.startsWith("setMascot:2:awake"))).toBe(true);
  });

  it("logs the three hooks in order and moves to the next prompt", async () => {
    const { r, c } = setup();
    const run = c.playBatch();
    expect(c.getSnapshot().playing).toBe(true);
    r.finish();
    const batch = await run;
    const snap = c.getSnapshot();
    expect(batch?.tier).toBe(TIER_SCRIPT[0]);
    expect(snap.playing).toBe(false);
    expect(snap.position).toBe(2);
    expect(snap.log.map((l) => l.text)).toEqual([
      "onRouteLaid",
      "onSignalArrived",
      "onBackwardDone",
      "playBatch resolved, order ok",
    ]);
  });

  it("reports an order problem and missing hooks", async () => {
    const { r, c } = setup();
    r.hooksToFire = ["onSignalArrived", "onRouteLaid"];
    const run = c.playBatch();
    r.finish();
    await run;
    expect(c.getSnapshot().log.at(-1)?.text).toContain("order problem");
    r.hooksToFire = ["onRouteLaid"];
    const again = c.playBatch();
    r.finish();
    await again;
    expect(c.getSnapshot().log.at(-1)?.text).toBe("only 1 of 3 hooks fired");
  });

  it("ignores a second play while one runs", async () => {
    const { r, c } = setup();
    const first = c.playBatch();
    expect(await c.playBatch()).toBeNull();
    r.finish();
    await first;
    expect(r.calls.filter((x) => x === "playBatch")).toHaveLength(1);
  });

  it("forces a tier and the dead end", async () => {
    const { r, c } = setup();
    c.setOptions({ tier: "frontier" });
    let run = c.playBatch();
    r.finish();
    expect((await run)?.tier).toBe("frontier");
    c.setOptions({ deadEnd: true });
    run = c.playBatch();
    r.finish();
    const dead = await run;
    expect(dead?.tier).toBe("hall");
    expect(dead?.plan.reachesOutput).toBe(false);
    expect(r.calls.at(-1)).toMatch(/^setMascot:\d:dizzy$/);
  });

  it("applies camera, quality, speed, stage and mood", () => {
    const { r, c } = setup();
    c.setOptions({
      camera: "chase",
      reduceEffects: true,
      fast: true,
      stage: 4,
      mood: "sleep",
    });
    expect(r.calls).toContain("setCamera:chase");
    expect(r.calls).toContain("setQuality:low");
    expect(r.speeds.at(-1)).toBe(FAST_SPEED);
    expect(r.calls.at(-1)).toBe("setMascot:4:sleep");
  });

  it("keeps a forced mood after a batch", async () => {
    const { r, c } = setup();
    c.setOptions({ mood: "dim" });
    const run = c.playBatch();
    r.finish();
    await run;
    expect(r.calls.at(-1)).toBe("setMascot:2:dim");
  });

  it("skips by speeding up, then restores the speed", async () => {
    const { r, c } = setup();
    c.skip();
    expect(r.speeds.includes(SKIP_SPEED)).toBe(false);
    const run = c.playBatch();
    c.skip();
    expect(r.speeds.at(-1)).toBe(SKIP_SPEED);
    r.finish();
    await run;
    expect(r.speeds.at(-1)).toBe(1);
  });

  it("replays the last batch without moving on", async () => {
    const { r, c } = setup();
    expect(await c.replay()).toBeNull();
    const run = c.playBatch();
    r.finish();
    await run;
    const again = c.replay();
    r.finish();
    expect((await again)?.position).toBe(1);
    expect(c.getSnapshot().position).toBe(2);
  });

  it("shows the failure and recovers when playBatch rejects", async () => {
    const { r, c } = setup();
    r.rejectBatch = new Error("no canvas");
    const result = await c.playBatch();
    const snap = c.getSnapshot();
    expect(result).toBeNull();
    expect(snap.playing).toBe(false);
    expect(snap.position).toBe(1);
    expect(snap.error).toBe("playBatch failed: no canvas");
  });

  it("keeps going when a dev-only call throws", () => {
    const { r, c } = setup();
    r.failOn = "setCamera";
    c.setOptions({ camera: "chase" });
    expect(c.getSnapshot().error).toBe("setCamera broke");
  });

  it("works with a renderer that has no dev-only methods", () => {
    const r = fakeLab();
    const plain = { ...r, setCamera: undefined, devShowExpressions: undefined };
    const c = new LabController(plain, { now: () => 0 });
    c.setOptions({ camera: "chase" });
    c.setSheet(true);
    expect(c.getSnapshot().error).toBeNull();
    expect(c.getSnapshot().sheetOn).toBe(true);
  });

  it("plays the epoch end and starts the day again", async () => {
    const { r, c } = setup();
    for (let i = 0; i < 7; i++) {
      const run = c.playBatch();
      r.finish();
      await run;
    }
    expect(c.getSnapshot().position).toBe(1);
    await c.playEpochEnd({
      epoch: 1,
      lossStart: 2,
      lossEnd: 1,
      points: 9,
      stageBefore: 2,
      stageAfter: 2,
    });
    expect(r.calls).toContain("playEpochEnd");
    expect(c.getSnapshot().last).toBeNull();
  });

  it("notifies subscribers, and a disposed run writes nothing", async () => {
    const { r, c } = setup();
    let n = 0;
    const off = c.subscribe(() => n++);
    c.setOptions({ fast: true });
    expect(n).toBe(1);
    off();
    c.setOptions({ fast: false });
    expect(n).toBe(1);
    const run = c.playBatch();
    c.dispose();
    r.finish();
    expect(await run).toBeNull();
  });
});

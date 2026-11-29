import { PLAYER_STATE_KEY, type TierId } from "@hebbel/contracts";
import { createMemoryStorage } from "@hebbel/game-core";
import { describe, expect, it, vi } from "vitest";
import { JUDGE_RESTING_MESSAGE } from "../game/session";
import {
  AUTO_CONTINUE_MS,
  FAST_SPEED,
  LOW_QUALITY_NOTE,
  TEXT_MODE_NOTE,
  TIER_MOOD,
} from "./director";
import {
  type FakeScene,
  fakeRenderer,
  flush,
  type Harness,
  scoredResp,
  setup,
} from "./harness";

async function toPrompt(t: Harness, withScene = true) {
  const scene = fakeRenderer();
  t.director.attach();
  if (withScene) t.director.setRenderer(scene.r);
  await t.controller.start();
  t.controller.continue();
  return scene;
}

async function answer(t: Harness, tier: TierId) {
  t.api.answer.mockResolvedValueOnce(scoredResp(tier));
  await t.controller.submit("my guess");
  await flush();
}

describe("scored answer order (D-032b)", () => {
  it("setNetwork(before), playBatch, then after only once the pull-out ended, then the card", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    scene.log.length = 0;
    const sees: string[] = [];
    t.director.subscribe(() => {
      const s = t.director.getView().snapshot;
      if (s.phase === "scored") sees.push(`${s.step}:${scene.log.join(",")}`);
    });
    await answer(t, "fine");
    const before = scene.networks[scene.networks.length - 1];
    expect(t.controller.getSnapshot()).toMatchObject({
      phase: "scored",
      step: "animating",
      after: null,
    });
    // The scene is playing: the card has not been published, `after` has not been passed.
    expect(scene.log).toEqual(["setMascot:think", "setNetwork", "playBatch"]);
    const view = t.director.getView().snapshot;
    expect(view).toMatchObject({ phase: "scored", step: "animating" });
    scene.finish();
    await flush();
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
    expect(scene.log).toEqual([
      "setMascot:think",
      "setNetwork",
      "playBatch",
      "playBatch:resolved",
      "setNetwork",
      "setMascot:happy",
    ]);
    // The card snapshot reached the interface only after setNetwork(after).
    const card = sees.find((x) => x.startsWith("card:"));
    expect(card).toContain("playBatch:resolved,setNetwork");
    const afterState = scene.networks[scene.networks.length - 1];
    expect(afterState).not.toBe(before);
  });

  it("works for a hallucination (dead end) the same way", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "hall");
    expect(scene.fake.playBatch).toHaveBeenCalledOnce();
    scene.finish();
    await flush();
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
    expect(scene.mascots.at(-1)?.mood).toBe(TIER_MOOD.hall);
  });

  it("skip cuts to the end: after is passed once, the card shows, and nothing hangs", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "emergent");
    t.controller.skipAnimation();
    await flush();
    expect(t.controller.getSnapshot()).toMatchObject({
      step: "card",
      skipped: true,
    });
    expect(scene.log.filter((c) => c === "setNetwork")).toHaveLength(3);
    expect(scene.playing).toBe(false);
    // The next prompt can start a play: nothing overlaps.
    t.controller.continue();
    await answer(t, "fine");
    expect(scene.fake.playBatch).toHaveBeenCalledTimes(2);
  });

  it("ticks and settings changes never repeat a setNetwork", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "slop");
    const n = scene.fake.setNetwork.mock.calls.length;
    t.controller.setSettings({ fastMode: true });
    t.controller.tick();
    t.controller.tick();
    expect(scene.fake.setNetwork.mock.calls.length).toBe(n);
    expect(scene.fake.playBatch).toHaveBeenCalledOnce();
  });

  it("a failed play still ends: the card comes and the game goes on (failure path)", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    scene.fake.playBatch.mockImplementationOnce(() =>
      Promise.reject(new RangeError("plan edge 9:0:0 is not in the network")),
    );
    await answer(t, "fine");
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
  });

  it("a renderer that throws on setMascot does not take the page down", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    scene.fake.setMascot.mockImplementation(() => {
      throw new RangeError("bad mascot");
    });
    await answer(t, "fine");
    scene.finish();
    await flush();
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
  });
});

describe("no scene", () => {
  it("hooks count as done at once and the game plays as text", async () => {
    const t = setup();
    await toPrompt(t, false);
    t.director.setSceneFailed();
    await answer(t, "fine");
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
    expect(t.director.getView().scene).toBe("text");
    expect(t.director.getView().notes).toEqual([TEXT_MODE_NOTE]);
    t.director.setSceneFailed();
    expect(t.director.getView().notes).toHaveLength(1);
  });

  it("a scene that arrives late draws the current state with no animation", async () => {
    const t = setup();
    await toPrompt(t, false);
    const scene = fakeRenderer();
    t.director.setRenderer(scene.r);
    expect(scene.fake.setNetwork).toHaveBeenCalledOnce();
    expect(scene.fake.playBatch).not.toHaveBeenCalled();
    expect(scene.mascots.at(-1)?.mood).toBe("listen");
  });
});

describe("phases and the mascot", () => {
  it("listen on a prompt, think while judging, the tier mood on the card", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    expect(scene.mascots.at(-1)?.mood).toBe("listen");
    let release: (v: unknown) => void = () => {};
    t.api.answer.mockReturnValueOnce(
      new Promise((res) => {
        release = res;
      }) as never,
    );
    const p = t.controller.submit("slow");
    await flush();
    expect(scene.mascots.at(-1)?.mood).toBe("think");
    release(scoredResp("frontier"));
    await p;
    await flush();
    scene.finish();
    await flush();
    expect(scene.mascots.at(-1)?.mood).toBe("smug");
  });

  it("no signal: no tunnel, no network call, field stays open", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    t.api.answer.mockResolvedValueOnce({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "unrecognised",
    });
    await t.controller.submit("hm");
    await flush();
    expect(t.controller.getSnapshot()).toMatchObject({
      phase: "no_signal",
      message: "no signal. try again",
    });
    expect(scene.fake.playBatch).not.toHaveBeenCalled();
  });

  it.each(["judge_unavailable", "budget_exhausted"] as const)(
    "judge resting (%s): message and Retry, no tunnel, no attempt used",
    async (reason) => {
      const t = setup();
      const scene = await toPrompt(t);
      t.api.answer.mockResolvedValueOnce({
        kind: "no_signal",
        attemptsLeft: 2,
        reason,
      });
      await t.controller.submit("hm");
      await flush();
      const s = t.director.getView().snapshot;
      expect(s).toMatchObject({
        phase: "prompt",
        hold: { kind: "judge_resting", message: JUDGE_RESTING_MESSAGE },
        attemptsLeft: 3,
      });
      expect(scene.fake.playBatch).not.toHaveBeenCalled();
      t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
      await t.controller.retry();
      await flush();
      expect(t.controller.getSnapshot()).toMatchObject({ phase: "scored" });
    },
  );

  it("timeout: sad mascot, no tunnel", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    t.advance(26_000);
    t.controller.tick();
    await flush();
    expect(t.controller.getSnapshot().phase).toBe("timeout");
    expect(scene.mascots.at(-1)?.mood).toBe("sad");
    expect(scene.fake.playBatch).not.toHaveBeenCalled();
  });
});

describe("settings", () => {
  it("fast mode sets the speed, reduce effects sets low quality, both persist", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    t.controller.setSettings({ fastMode: true, reduceEffects: true });
    expect(scene.log).toContain(`setSpeed:${FAST_SPEED}`);
    expect(scene.log).toContain("setQuality:low");
    expect(t.director.getView().reduceEffects).toBe(true);
    const saved = JSON.parse(t.storage.getItem(PLAYER_STATE_KEY) ?? "{}");
    expect(saved.settings).toMatchObject({
      fastMode: true,
      reduceEffects: true,
    });
    t.controller.setSettings({ reduceEffects: false, fastMode: false });
    expect(scene.log.at(-1)).toBe("setQuality:high");
    expect(scene.log).toContain("setSpeed:1");
  });

  it("the system reduced-motion preference reduces effects", async () => {
    const t = setup({ reducedMotion: true });
    await toPrompt(t);
    expect(t.director.getView().reduceEffects).toBe(true);
  });

  it("wait for continue off: the card moves on by itself after a pause, and Continue cancels it", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    t.controller.setSettings({ waitForContinue: false });
    await answer(t, "fine");
    scene.finish();
    await flush();
    expect(t.timers).toHaveLength(1);
    expect(t.timers[0]?.ms).toBe(AUTO_CONTINUE_MS);
    t.controller.tick();
    expect(t.timers).toHaveLength(1);
    t.timers[0]?.fn();
    expect(t.controller.getSnapshot().phase).toBe("prompt");
  });

  it("wait for continue on: no timer", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "fine");
    scene.finish();
    await flush();
    expect(t.timers).toHaveLength(0);
  });
});

describe("replay", () => {
  it("replays from a card, then shows the card again", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "fine");
    scene.finish();
    await flush();
    t.director.replay();
    expect(t.director.getView().replaying).toBe(true);
    expect(scene.fake.playBatch).toHaveBeenCalledTimes(2);
    scene.finish();
    await flush();
    expect(t.director.getView().replaying).toBe(false);
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
  });

  it("is ignored while a later batch animates, and that batch still reaches the card (failure path)", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "fine");
    scene.finish();
    await flush();
    t.controller.continue();
    await answer(t, "slop");
    t.director.replay();
    expect(t.director.getView().replaying).toBe(false);
    expect(scene.fake.playBatch).toHaveBeenCalledTimes(2);
    scene.finish();
    await flush();
    expect(t.controller.getSnapshot()).toMatchObject({
      phase: "scored",
      step: "card",
    });
  });

  it("pauses the auto-continue timer and starts it again afterwards", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    t.controller.setSettings({ waitForContinue: false });
    await answer(t, "fine");
    scene.finish();
    await flush();
    expect(t.timers).toHaveLength(1);
    t.director.replay();
    expect(t.timers[0]?.cancelled).toBe(true);
    scene.finish();
    await flush();
    expect(t.timers).toHaveLength(2);
    expect(t.timers[1]?.cancelled).toBe(false);
  });
});

describe("frame budget", () => {
  it("sustained slow frames switch to low quality once, with a notice", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    for (let i = 0; i < 12; i++) scene.stats(60);
    expect(scene.log.filter((c) => c === "setQuality:low")).toHaveLength(1);
    expect(t.director.getView().notes).toEqual([LOW_QUALITY_NOTE]);
  });
  it("healthy frames change nothing", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    for (let i = 0; i < 12; i++) scene.stats(16);
    expect(scene.log).not.toContain("setQuality:low");
    expect(t.director.getView().notes).toEqual([]);
  });
});

describe("epoch end and reload", () => {
  async function playDay(t: Harness, scene: FakeScene) {
    for (let i = 0; i < 7; i++) {
      await answer(t, "fine");
      scene.finish();
      await flush();
      t.controller.continue();
    }
  }

  it("plays the epoch end after the last card and awaits it", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await playDay(t, scene);
    expect(t.controller.getSnapshot().phase).toBe("epoch_end");
    await flush();
    expect(scene.fake.playEpochEnd).toHaveBeenCalledOnce();
    expect(scene.playing).toBe(true);
    const n = scene.fake.setNetwork.mock.calls.length;
    t.controller.tick();
    expect(scene.fake.setNetwork.mock.calls.length).toBe(n);
    scene.finish();
    await flush();
    expect(scene.log.at(-1)).toMatch(/^setMascot/);
  });

  it("reload mid-round resumes at the next prompt with no animation", async () => {
    const first = setup();
    const scene1 = await toPrompt(first);
    for (let i = 0; i < 3; i++) {
      await answer(first, "fine");
      scene1.finish();
      await flush();
      first.controller.continue();
    }
    const again = setup({ storage: first.storage });
    again.director.attach();
    const scene2 = fakeRenderer();
    again.director.setRenderer(scene2.r);
    await again.controller.start();
    const s = again.controller.getSnapshot();
    expect(s).toMatchObject({ phase: "intro", resumed: true, position: 4 });
    expect(scene2.fake.playBatch).not.toHaveBeenCalled();
    expect(scene2.fake.playEpochEnd).not.toHaveBeenCalled();
    expect(scene2.fake.setNetwork).toHaveBeenCalledOnce();
  });

  it("reload on a finished day shows the end with no animation", async () => {
    const first = setup();
    const scene1 = await toPrompt(first);
    await playDay(first, scene1);
    const again = setup({ storage: first.storage });
    again.director.attach();
    const scene2 = fakeRenderer();
    again.director.setRenderer(scene2.r);
    await again.controller.start();
    expect(again.controller.getSnapshot().phase).toBe("epoch_end");
    expect(scene2.fake.playEpochEnd).not.toHaveBeenCalled();
    expect(scene2.fake.setNetwork).toHaveBeenCalledOnce();
  });
});

describe("life cycle", () => {
  it("dispose stops reacting and never disposes the renderer", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "fine");
    t.director.dispose();
    scene.finish();
    await flush();
    expect(scene.fake.dispose).not.toHaveBeenCalled();
    expect(t.controller.getSnapshot()).toMatchObject({ step: "animating" });
  });
});

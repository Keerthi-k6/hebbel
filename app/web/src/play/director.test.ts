import { PLAYER_STATE_KEY, type TierId } from "@hebbel/contracts";
import { createMemoryStorage } from "@hebbel/game-core";
import { describe, expect, it } from "vitest";
import { JUDGE_RESTING_MESSAGE } from "../game/session";
import type { DirectorAudio } from "./audio-cues";
import {
  AUTO_CONTINUE_MS,
  FAST_SPEED,
  FIRST_RUN_CAPTION_MS,
  LOW_QUALITY_NOTE,
  PlayDirector,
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
import { readTotals } from "./saved";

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

/** The timers still scheduled: cancelled ones stay in the harness list. */
const liveTimers = (t: Harness) => t.timers.filter((x) => !x.cancelled);

/** A fake audio that records the calls the director makes, in order, with a logical clock. */
function fakeAudio(): {
  audio: DirectorAudio;
  calls: string[];
  times: number[];
  tick: (ms: number) => void;
} {
  const calls: string[] = [];
  const times: number[] = [];
  let now = 0;
  const audio: DirectorAudio = {
    cue: (name, o) => {
      calls.push(
        `cue:${name}${o?.tier ? `:${o.tier}` : ""}${o?.duration ? `:${o.duration}` : ""}${name === "neuron" ? `:${o?.index}:${o?.pan}` : ""}`,
      );
      times.push(now);
    },
    voice: (mood, o) => {
      calls.push(
        `voice:${mood}${o?.delay !== undefined ? `:d${o.delay}` : ""}${o?.paired ? ":paired" : ""}${o?.strong ? ":strong" : ""}`,
      );
      times.push(now);
    },
    unlock: () => Promise.resolve(true),
    setEnabled: (on) => calls.push(`enabled:${on}`),
    setStyle: () => {},
    setWhooshActive: (on) => calls.push(`whoosh:${on}`),
    cut: () => calls.push("cut"),
  };
  return { audio, calls, times, tick: (ms) => (now += ms) };
}

/** A fake audio whose every call throws: the game must play on in silence. */
function throwingAudio(): DirectorAudio {
  return {
    cue: () => {
      throw new RangeError("cue broke");
    },
    voice: () => {
      throw new RangeError("voice broke");
    },
    unlock: () => Promise.reject(new Error("unlock broke")),
    setEnabled: () => {
      throw new RangeError("setEnabled broke");
    },
    setStyle: () => {
      throw new RangeError("setStyle broke");
    },
    setWhooshActive: () => {
      throw new RangeError("setWhooshActive broke");
    },
    cut: () => {
      throw new RangeError("cut broke");
    },
  };
}

/** A director with the audio dependency, on the harness controller. */
async function toPromptWithAudio(
  t: Harness,
  audio: DirectorAudio,
  timer?: (fn: () => void, ms: number) => () => void,
) {
  const scene = fakeRenderer();
  const director = new PlayDirector({
    controller: t.controller,
    readTotals: () => readTotals(t.storage),
    audio,
    ...(timer ? { timer } : {}),
  });
  director.attach();
  director.setRenderer(scene.r);
  await t.controller.start();
  t.controller.continue();
  return { scene, director };
}

function hooksOf(scene: FakeScene, call = -1) {
  const hooks = scene.fake.playBatch.mock.calls.at(call)?.[1];
  if (!hooks) throw new Error("playBatch was not called with hooks");
  return hooks;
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

  it("voided: dim mascot, no tunnel, no auto-continue (P1-54)", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    t.api.answer.mockResolvedValue({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "judge_unavailable",
    });
    await t.controller.submit("hm");
    await flush();
    t.advance(25_000);
    t.controller.tick();
    await flush();
    expect(t.controller.getSnapshot().phase).toBe("voided");
    expect(scene.mascots.at(-1)?.mood).toBe("dim");
    expect(scene.fake.playBatch).not.toHaveBeenCalled();
    expect(t.timers.every((x) => x.cancelled)).toBe(true);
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
    expect(liveTimers(t)).toHaveLength(1);
    expect(liveTimers(t)[0]?.ms).toBe(AUTO_CONTINUE_MS);
    t.controller.tick();
    expect(liveTimers(t)).toHaveLength(1);
    liveTimers(t)[0]?.fn();
    expect(t.controller.getSnapshot().phase).toBe("prompt");
  });

  it("wait for continue on: no timer", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "fine");
    scene.finish();
    await flush();
    expect(liveTimers(t)).toHaveLength(0);
  });
});

describe("replay", () => {
  it("from the voided panel puts the same prompt back with a fresh timer (P1-54)", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    t.api.answer.mockResolvedValue({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "judge_unavailable",
    });
    await t.controller.submit("hm");
    await flush();
    t.advance(25_000);
    t.controller.tick();
    await flush();
    expect(t.controller.getSnapshot().phase).toBe("voided");
    t.director.replay();
    await flush();
    const p = t.controller.getSnapshot();
    expect(p).toMatchObject({
      phase: "prompt",
      position: 1,
      attemptsLeft: 3,
      remainingMs: 25_000,
    });
    // The batch replay never ran: the action went to the controller instead.
    expect(scene.fake.playBatch).not.toHaveBeenCalled();
    expect(t.director.getView().replaying).toBe(false);
  });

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
    // The replay's own think bloops (item 20) run on their own timers; the auto-continue
    // is what pauses here.
    const autoTimers = () =>
      liveTimers(t).filter((x) => x.ms === AUTO_CONTINUE_MS);
    expect(autoTimers()).toHaveLength(1);
    t.director.replay();
    expect(autoTimers()).toHaveLength(0);
    scene.finish();
    await flush();
    expect(autoTimers()).toHaveLength(1);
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
    // Every growth was shown during the day, so the epoch end only settles: nothing to evolve.
    expect(scene.log.at(-1)).toBe("playEpochEnd:resolved");
    const summary = scene.fake.playEpochEnd.mock.calls[0]?.[0];
    expect(summary?.stageBefore).toBe(summary?.stageAfter);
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

  it("reload on a finished day lands on home; the recap opens by choice with no animation (B-11)", async () => {
    const first = setup();
    const scene1 = await toPrompt(first);
    await playDay(first, scene1);
    const again = setup({ storage: first.storage });
    again.director.attach();
    const scene2 = fakeRenderer();
    again.director.setRenderer(scene2.r);
    await again.controller.start();
    // The failure path: the old restore re-entered the finished day and drew the recap.
    expect(again.controller.getSnapshot().phase).toBe("intro");
    expect(scene2.fake.playEpochEnd).not.toHaveBeenCalled();
    // The recap opens by choice and stays quiet: no celebration on a reopened day.
    again.controller.showRecap();
    expect(again.controller.getSnapshot().phase).toBe("epoch_end");
    expect(scene2.fake.playEpochEnd).not.toHaveBeenCalled();
    // Two stills: the home overview, then the end state behind the recap.
    expect(scene2.fake.setNetwork).toHaveBeenCalledTimes(2);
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

describe("growth during the day (D-048)", () => {
  const evolvingCalls = (scene: FakeScene) =>
    scene.fake.setMascot.mock.calls
      .map((c) => c[0])
      .filter((m) => m.evolving === true);

  async function card(t: Harness, scene: FakeScene, tier: TierId) {
    await answer(t, tier);
    scene.finish();
    await flush();
  }

  it("a threshold crossed on answer 3 grows the mascot once, on that card", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    for (const tier of ["hall", "hall"] as const) {
      await card(t, scene, tier);
      expect(t.director.getView().stage).toBe(0);
      t.controller.continue();
    }
    expect(evolvingCalls(scene)).toHaveLength(0);
    await card(t, scene, "baseline");
    expect(evolvingCalls(scene)).toEqual([
      { stage: 1, mood: "meh", evolving: true },
    ]);
    // The view carries the new stage with the card, so the status bar and the card use it.
    expect(t.director.getView().stage).toBe(1);
    expect(t.director.getView().snapshot).toMatchObject({ step: "card" });
    // The next prompts keep the stage and never evolve again.
    t.controller.continue();
    await card(t, scene, "fine");
    t.controller.continue();
    expect(evolvingCalls(scene)).toHaveLength(1);
    expect(scene.fake.setMascot.mock.calls.at(-1)?.[0].stage).toBe(1);
  });

  it("a day with no crossing never grows it (failure path: hallucinations only)", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    for (let i = 0; i < 7; i++) {
      await card(t, scene, "hall");
      t.controller.continue();
    }
    expect(evolvingCalls(scene)).toHaveLength(0);
    expect(t.director.getView().stage).toBe(0);
    await flush();
    const summary = scene.fake.playEpochEnd.mock.calls[0]?.[0];
    expect(summary?.stageBefore).toBe(0);
    expect(summary?.stageAfter).toBe(0);
  });

  it("a growth on answer 7 plays at the epoch end and not twice", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    for (let i = 0; i < 6; i++) {
      await card(t, scene, "hall");
      t.controller.continue();
    }
    await card(t, scene, "baseline");
    // Not on the card of the last answer.
    expect(evolvingCalls(scene)).toHaveLength(0);
    expect(t.director.getView().stage).toBe(0);
    t.controller.continue();
    await flush();
    expect(scene.fake.playEpochEnd).toHaveBeenCalledOnce();
    const summary = scene.fake.playEpochEnd.mock.calls[0]?.[0];
    expect(summary).toMatchObject({ stageBefore: 0, stageAfter: 1 });
    scene.finish();
    await flush();
    expect(t.director.getView().stage).toBe(1);
    expect(evolvingCalls(scene)).toHaveLength(0);
  });

  it("an epoch end after a mid-day growth does not celebrate it again", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    for (let i = 0; i < 7; i++) {
      await card(t, scene, i === 1 ? "fine" : "hall");
      t.controller.continue();
    }
    await flush();
    expect(evolvingCalls(scene)).toHaveLength(1);
    const summary = scene.fake.playEpochEnd.mock.calls[0]?.[0];
    expect(summary).toMatchObject({ stageBefore: 1, stageAfter: 1 });
  });

  it("replaying a batch does not replay the growth", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await card(t, scene, "baseline");
    expect(evolvingCalls(scene)).toHaveLength(1);
    t.director.replay();
    await flush();
    scene.finish();
    await flush();
    expect(evolvingCalls(scene)).toHaveLength(1);
    expect(t.director.getView().stage).toBe(1);
  });

  it("a reload mid-day keeps the stage that today's answers give", async () => {
    const first = setup();
    const scene1 = await toPrompt(first);
    for (const tier of ["hall", "baseline", "hall"] as const) {
      await card(first, scene1, tier);
      first.controller.continue();
    }
    const again = setup({ storage: first.storage });
    again.director.attach();
    const scene2 = fakeRenderer();
    again.director.setRenderer(scene2.r);
    await again.controller.start();
    expect(again.director.getView().stage).toBe(1);
    expect(scene2.fake.setMascot.mock.calls[0]?.[0]).toEqual({
      stage: 1,
      mood: "awake",
    });
    expect(evolvingCalls(scene2)).toHaveLength(0);
  });
});

describe("audio cues (P1-58)", () => {
  it("the prompt voices listen and judging voices think", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    expect(calls).toEqual(["enabled:true", "voice:listen"]);
    t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
    await t.controller.submit("my guess");
    await flush();
    expect(calls).toEqual(["enabled:true", "voice:listen", "voice:think"]);
    scene.finish();
  });

  it("onRouteLaid starts the whoosh; arrival ends it with boing and voice; the chord waits for the trace end", async () => {
    const t = setup();
    const { audio, calls, times, tick } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    t.api.answer.mockResolvedValueOnce(scoredResp("fine"));
    await t.controller.submit("my guess");
    await flush();
    calls.length = 0;
    hooksOf(scene).onRouteLaid?.();
    // The whoosh lasts the flight time scaled by the route-length clamp: 5 gaps of 135
    // units against the reference's 700 (item 19).
    expect(calls).toEqual(["whoosh:true", "cue:whoosh:3857"]);
    calls.length = 0;
    times.length = 0;
    hooksOf(scene).onSignalArrived?.();
    expect(calls).toEqual([
      "whoosh:false",
      "cue:boing",
      "voice:happy:d0.3:paired",
    ]);
    // No chord before the voice, so the voice is never inside the 1500 ms duck window
    // and the controller would play it at gain 1.
    expect(calls.some((c) => c.startsWith("cue:chord"))).toBe(false);
    // Offsets in logical ms from the arrival: boing 0, the voice call 0 (its .3 s delay
    // lands the sound at 300 ms). Only cue and voice record a time, so boing is
    // times[0] and the voice times[1].
    const [boingAt, atArrival] = times;
    if (boingAt === undefined || atArrival === undefined)
      throw new Error("the arrival cues were not timed");
    expect(boingAt - atArrival).toBe(0);
    // The connect-back (contract change 5): one note per point of the reverse path,
    // panned from the point's screen position, then the chord when the pulse finishes.
    // The trace-start offset is the report's estimate for the old reveal; the assertion
    // is the equality with the ticks, not the number.
    const hooks = hooksOf(scene);
    const traceStart = 3920;
    tick(traceStart);
    const pans = [-0.8, -0.5, 0, 0.4, 0.7, 0.9] as const;
    pans.forEach((pan, i) => {
      tick(230);
      hooks.onTraceNode?.(i, 6, pan);
    });
    expect(calls.slice(3)).toEqual([
      "cue:neuron:fine:0:-0.8",
      "cue:neuron:fine:1:-0.5",
      "cue:neuron:fine:2:0",
      "cue:neuron:fine:3:0.4",
      "cue:neuron:fine:4:0.7",
      "cue:neuron:fine:5:0.9",
    ]);
    hooks.onTraceDone?.();
    expect(calls.at(-1)).toBe("cue:chord:fine");
    const chordAt = times.at(-1);
    if (chordAt === undefined) throw new Error("the chord was not timed");
    expect(chordAt - atArrival).toBe(traceStart + pans.length * 230);
    // The fallback stays quiet: the chord already played at the trace end.
    hooks.onBackwardDone?.();
    expect(calls.filter((c) => c.startsWith("cue:chord"))).toEqual([
      "cue:chord:fine",
    ]);
    scene.finish();
    await flush();
    // The published result is untouched by the sound change: same fixture, same points
    // and stage as before this task.
    expect(t.controller.getSnapshot()).toMatchObject({
      phase: "scored",
      step: "card",
      card: { tier: "fine", points: 45 },
    });
    expect(t.director.getView().stage).toBe(0);
  });

  it("a hallucination plays the dizzy voice at once, the falling notes, and the dead-end cue at the fizzle", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    await answer(t, "hall");
    calls.length = 0;
    const hooks = hooksOf(scene);
    hooks.onSignalArrived?.();
    // No boing on a dead end, the dizzy voice unpaired with no delay (T:2548), and no
    // dead-end cue at arrival.
    expect(calls).toEqual(["whoosh:false", "voice:dizzy:d0"]);
    calls.length = 0;
    // The reverse pulse announces the points it reaches, on the hall ladder; the last
    // index of a dead end is never called (T:2364).
    hooks.onTraceNode?.(0, 3, -0.6);
    hooks.onTraceNode?.(1, 3, 0.2);
    expect(calls).toEqual(["cue:neuron:hall:0:-0.6", "cue:neuron:hall:1:0.2"]);
    calls.length = 0;
    hooks.onTraceFizzle?.();
    expect(calls).toEqual(["cue:deadend"]);
    calls.length = 0;
    // The pulse's end and the reveal stay quiet: the cue already played at the fizzle.
    hooks.onTraceDone?.();
    hooks.onBackwardDone?.();
    expect(calls).toEqual([]);
    scene.finish();
  });

  it("a strong tier uses the strong voice and plays its chord at the trace end", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    await answer(t, "frontier");
    calls.length = 0;
    hooksOf(scene).onSignalArrived?.();
    expect(calls).toContain("voice:smug:d0.3:paired:strong");
    expect(calls.some((c) => c.startsWith("cue:chord"))).toBe(false);
    hooksOf(scene).onTraceDone?.();
    expect(calls).toContain("cue:chord:frontier");
    scene.finish();
  });

  it("emergent arrives happy with the excited voice, as the v8 demo maps it (D-061)", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    await answer(t, "emergent");
    calls.length = 0;
    hooksOf(scene).onSignalArrived?.();
    // The mood is the contract's happy; the strength is what makes it the excited voice.
    expect(calls).toContain("voice:happy:d0.3:paired:strong");
    expect(calls.some((c) => c.startsWith("cue:chord"))).toBe(false);
    hooksOf(scene).onTraceDone?.();
    expect(calls).toContain("cue:chord:emergent");
    scene.finish();
  });

  it("weak tiers keep the voice unstrong (slop, baseline)", async () => {
    for (const tier of ["slop", "baseline"] as const) {
      const t = setup();
      const { audio, calls } = fakeAudio();
      const { scene } = await toPromptWithAudio(t, audio);
      await answer(t, tier);
      calls.length = 0;
      hooksOf(scene).onSignalArrived?.();
      expect(calls).toContain("voice:meh:d0.3:paired");
      expect(calls.some((c) => c.includes(":strong"))).toBe(false);
      scene.finish();
    }
  });

  it("the reveal chord plays once even when onBackwardDone fires twice (failure path)", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    await answer(t, "fine");
    const hooks = hooksOf(scene);
    hooks.onBackwardDone?.();
    hooks.onBackwardDone?.();
    expect(calls.filter((c) => c.startsWith("cue:chord"))).toEqual([
      "cue:chord:fine",
    ]);
    scene.finish();
  });

  it("a renderer that only emits the old hooks still plays its reveal cue at onBackwardDone (fallback)", async () => {
    for (const tier of ["fine", "hall"] as const) {
      const t = setup();
      const { audio, calls } = fakeAudio();
      const { scene } = await toPromptWithAudio(t, audio);
      await answer(t, tier);
      calls.length = 0;
      const hooks = hooksOf(scene);
      hooks.onSignalArrived?.();
      // No trace hooks at all: the chord or the dead-end cue waits for onBackwardDone
      // and plays once there (contract change 5). No per-neuron notes either.
      expect(calls.some((c) => c.startsWith("cue:neuron"))).toBe(false);
      hooks.onBackwardDone?.();
      const want = tier === "hall" ? "cue:deadend" : "cue:chord:fine";
      const revealCues = () =>
        calls.filter(
          (c) =>
            c.startsWith("cue:chord") ||
            c.startsWith("cue:deadend") ||
            c.startsWith("cue:neuron"),
        );
      expect(revealCues()).toEqual([want]);
      // A second reveal, or the trace hooks arriving late, plays nothing more.
      hooks.onBackwardDone?.();
      hooks.onTraceDone?.();
      hooks.onTraceFizzle?.();
      expect(revealCues()).toEqual([want]);
      scene.finish();
    }
  });

  it("the trace notes play per point and the chord follows the sixth, with onBackwardDone quiet", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    await answer(t, "fine");
    calls.length = 0;
    const hooks = hooksOf(scene);
    for (const [i, pan] of [
      [0, -1],
      [1, -0.6],
      [2, -0.2],
      [3, 0.2],
      [4, 0.6],
      [5, 1],
    ] as const)
      hooks.onTraceNode?.(i, 6, pan);
    expect(calls).toEqual([
      "cue:neuron:fine:0:-1",
      "cue:neuron:fine:1:-0.6",
      "cue:neuron:fine:2:-0.2",
      "cue:neuron:fine:3:0.2",
      "cue:neuron:fine:4:0.6",
      "cue:neuron:fine:5:1",
    ]);
    hooks.onTraceDone?.();
    expect(calls.at(-1)).toBe("cue:chord:fine");
    // The chord keeps its meaning but plays once: the reveal is quiet after it.
    hooks.onBackwardDone?.();
    expect(calls.filter((c) => c.startsWith("cue:chord"))).toHaveLength(1);
    scene.finish();
  });

  it("the forward notes run 0 to 5 on a success and 0 to 2 on a dead end, panned 0 then +.3/-.3 (item 11)", async () => {
    for (const [tier, fail, steps] of [
      ["fine", false, 4],
      ["hall", true, 2],
    ] as const) {
      const t = setup();
      const { audio, calls } = fakeAudio();
      const { scene } = await toPromptWithAudio(t, audio);
      await answer(t, tier);
      calls.length = 0;
      const hooks = hooksOf(scene);
      // One note per layer with edges, at the reference's pan rule: 0, then +.3/-.3.
      for (let i = 0; i < steps; i++) hooks.onLayerLit?.(i, steps);
      expect(calls, tier).toEqual(
        Array.from(
          { length: steps },
          (_, i) =>
            `cue:neuron:${tier}:${i}:${i === 0 ? 0 : i % 2 === 1 ? 0.3 : -0.3}`,
        ),
      );
      // The route is laid: the top of the ladder plays here — the two notes a success is
      // short (880 and 1046.5 Hz), the one a dead end is short.
      calls.length = 0;
      hooks.onRouteLaid?.();
      const tops = fail ? [2] : [4, 5];
      expect(calls.slice(0, tops.length), `${tier} top notes`).toEqual(
        tops.map((i) => `cue:neuron:${tier}:${i}:${i % 2 === 1 ? 0.3 : -0.3}`),
      );
      scene.finish();
    }
  });

  it("a renderer that never lights layers gets no top notes at the route (failure path)", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    await answer(t, "fine");
    calls.length = 0;
    hooksOf(scene).onRouteLaid?.();
    expect(calls.some((c) => c.startsWith("cue:neuron"))).toBe(false);
    scene.finish();
  });

  it("think bloops blip every 420 ms while the tunnel plays, and stop at the route (item 20)", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    // A recorded timer, so the blips can be fired and counted like the harness's own.
    const timers: { fn: () => void; ms: number; cancelled: boolean }[] = [];
    const timer = (fn: () => void, ms: number) => {
      const x = { fn, ms, cancelled: false };
      timers.push(x);
      return () => {
        x.cancelled = true;
      };
    };
    const { scene } = await toPromptWithAudio(t, audio, timer);
    // No bloops before a batch plays: the judging think stays a single voice.
    expect(timers).toHaveLength(0);
    await answer(t, "fine");
    const blips = () => timers.filter((x) => x.ms === 420 && !x.cancelled);
    const thinks = () => calls.filter((c) => c === "voice:think").length;
    expect(thinks()).toBe(1); // the judging voice alone
    expect(blips()).toHaveLength(1);
    // Firing a blip takes it off the clock, like a real setTimeout, and plays the voice.
    const fire = (x: { fn: () => void; cancelled: boolean }) => {
      x.cancelled = true;
      x.fn();
    };
    const first = blips()[0];
    if (!first) throw new Error("no blip scheduled");
    fire(first);
    await flush();
    expect(thinks()).toBe(2); // the blip
    // Each blip schedules the next, 420 ms on.
    expect(blips()).toHaveLength(1);
    // The route is laid: the pending blip is cancelled, the whoosh takes over.
    scene.finish();
    await flush();
    expect(blips()).toHaveLength(0);
  });

  it("a batch cancelled before the reveal plays no chord (failure path)", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    await answer(t, "fine");
    hooksOf(scene).onSignalArrived?.();
    expect(calls.some((c) => c.startsWith("cue:chord"))).toBe(false);
    t.controller.skipAnimation();
    await flush();
    expect(calls.some((c) => c.startsWith("cue:chord"))).toBe(false);
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
  });

  it("fast mode and reduce effects speed the whoosh up, and neither mutes", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    t.controller.setSettings({ fastMode: true, reduceEffects: true });
    await answer(t, "emergent");
    calls.length = 0;
    hooksOf(scene).onRouteLaid?.();
    // 3300 ms flight, clamped by the route, then the .35 fast factor and the calm half.
    expect(calls).toEqual(["whoosh:true", "cue:whoosh:557"]);
    expect(calls).not.toContain("enabled:false");
    scene.finish();
  });

  it("skip cuts the whoosh and any queued cue", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    await answer(t, "fine");
    hooksOf(scene).onRouteLaid?.();
    expect(calls).toContain("cue:whoosh:3857");
    t.controller.skipAnimation();
    await flush();
    expect(calls).toContain("cut");
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
    scene.finish();
  });

  it("a timeout plays lost once, and ticks never repeat it", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    t.advance(26_000);
    t.controller.tick();
    await flush();
    expect(calls.filter((c) => c === "cue:lost")).toHaveLength(1);
    t.controller.tick();
    t.controller.tick();
    expect(calls.filter((c) => c === "cue:lost")).toHaveLength(1);
    expect(scene.fake.playBatch).not.toHaveBeenCalled();
  });

  it("a no-signal reply and a judge-resting hold make no sound", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    t.api.answer.mockResolvedValueOnce({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "unrecognised",
    });
    await t.controller.submit("hm");
    await flush();
    // Only the judging think: the reply itself is silent.
    expect(calls).toEqual(["enabled:true", "voice:listen", "voice:think"]);
    t.api.answer.mockResolvedValueOnce({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "judge_unavailable",
    });
    await t.controller.submit("hm");
    await flush();
    // The second judging voices think again; the judge-resting hold adds nothing.
    expect(calls).toEqual([
      "enabled:true",
      "voice:listen",
      "voice:think",
      "voice:think",
    ]);
    expect(scene.fake.playBatch).not.toHaveBeenCalled();
  });

  it("replay plays the same cues again", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene, director } = await toPromptWithAudio(t, audio);
    await answer(t, "fine");
    scene.finish();
    await flush();
    calls.length = 0;
    director.replay();
    expect(scene.fake.playBatch).toHaveBeenCalledTimes(2);
    hooksOf(scene).onRouteLaid?.();
    expect(calls).toEqual(["whoosh:true", "cue:whoosh:3857"]);
    scene.finish();
    await flush();
  });

  it("a growth at the epoch end plays the frontier chord and the happy voice", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    for (let i = 0; i < 6; i++) {
      await answer(t, "hall");
      scene.finish();
      await flush();
      t.controller.continue();
    }
    await answer(t, "baseline");
    calls.length = 0;
    scene.finish();
    await flush();
    // The batch's own reveal chord plays at onBackwardDone, after the boing and the voice.
    expect(calls).toEqual([
      "whoosh:true",
      "cue:whoosh:4532",
      "whoosh:false",
      "cue:boing",
      "voice:meh:d0.3:paired",
      "cue:chord:baseline",
    ]);
    t.controller.continue();
    await flush();
    expect(scene.fake.playEpochEnd).toHaveBeenCalledOnce();
    calls.length = 0;
    scene.finish();
    await flush();
    // The finish also replays the stale batch hooks; the reveal chord stays guarded to
    // once per batch, and the growth cues come last, each once.
    expect(calls.slice(-2)).toEqual([
      "cue:chord:frontier",
      "voice:happy:strong",
    ]);
    expect(calls.filter((c) => c === "cue:chord:frontier")).toHaveLength(1);
    expect(calls.filter((c) => c === "voice:happy:strong")).toHaveLength(1);
    expect(calls.filter((c) => c === "cue:chord:baseline")).toHaveLength(0);
  });

  it("a failing audio never takes the game down (failure path)", async () => {
    const t = setup();
    const { scene } = await toPromptWithAudio(t, throwingAudio());
    await answer(t, "fine");
    expect(() => hooksOf(scene).onRouteLaid?.()).not.toThrow();
    expect(() => hooksOf(scene).onSignalArrived?.()).not.toThrow();
    scene.finish();
    await flush();
    expect(t.controller.getSnapshot()).toMatchObject({
      phase: "scored",
      step: "card",
    });
    t.controller.continue();
    t.advance(26_000);
    t.controller.tick();
    await flush();
    expect(t.controller.getSnapshot().phase).toBe("timeout");
  });

  it("no audio dependency: the game runs with no sound and no error", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "fine");
    scene.finish();
    await flush();
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
  });
});

describe("per-neuron notes (P1-59)", () => {
  it("plays whoosh, then one note per lit layer, then boing and voice, with the chord at the reveal", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    await answer(t, "fine");
    calls.length = 0;
    const hooks = hooksOf(scene);
    for (const step of [0, 1, 2, 3]) hooks.onLayerLit?.(step, 4);
    hooks.onRouteLaid?.();
    hooks.onSignalArrived?.();
    expect(calls).toEqual([
      // One note per lit layer, at the reference's pan rule (item 11)...
      "cue:neuron:fine:0:0",
      "cue:neuron:fine:1:0.3",
      "cue:neuron:fine:2:-0.3",
      "cue:neuron:fine:3:0.3",
      // ...then the route is laid: the top of the ladder, then the whoosh (item 19).
      "cue:neuron:fine:4:-0.3",
      "cue:neuron:fine:5:0.3",
      "whoosh:true",
      "cue:whoosh:3857",
      "whoosh:false",
      "cue:boing",
      "voice:happy:d0.3:paired",
    ]);
    hooks.onBackwardDone?.();
    expect(calls.at(-1)).toBe("cue:chord:fine");
    scene.finish();
  });

  it("a hallucination passes tier hall and stops at the dead layer", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    await answer(t, "hall");
    calls.length = 0;
    const hooks = hooksOf(scene);
    // The dead end lights two segments, so only two notes, on the dead-end ladder (tier hall).
    hooks.onLayerLit?.(0, 2);
    hooks.onLayerLit?.(1, 2);
    expect(calls).toEqual(["cue:neuron:hall:0:0", "cue:neuron:hall:1:0.3"]);
    // The route is laid: the dead end's third note, then the whoosh.
    calls.length = 0;
    hooks.onRouteLaid?.();
    expect(calls.slice(0, 3)).toEqual([
      "cue:neuron:hall:2:-0.3",
      "whoosh:true",
      "cue:whoosh:2365",
    ]);
    scene.finish();
  });

  it("a renderer that never calls onLayerLit plays no notes and the game goes on", async () => {
    const t = setup();
    const { audio, calls } = fakeAudio();
    const { scene } = await toPromptWithAudio(t, audio);
    await answer(t, "fine");
    scene.finish();
    await flush();
    expect(calls.filter((c) => c.startsWith("cue:neuron"))).toEqual([]);
    expect(t.controller.getSnapshot()).toMatchObject({
      phase: "scored",
      step: "card",
    });
  });

  it("a failing audio never takes the batch down through the new hook (failure path)", async () => {
    const t = setup();
    const { scene } = await toPromptWithAudio(t, throwingAudio());
    await answer(t, "fine");
    expect(() => hooksOf(scene).onLayerLit?.(0, 4)).not.toThrow();
    scene.finish();
    await flush();
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
  });
});

describe("first-run caption (D-085)", () => {
  it("shows on the first arrival of a first run, and the card closes it", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    expect(t.director.getView().arrivalCaption).toBe(false);
    await answer(t, "fine");
    // Not before the arrival: the signal has not reached the mascot yet.
    expect(t.director.getView().arrivalCaption).toBe(false);
    scene.finish();
    expect(t.director.getView().arrivalCaption).toBe(true);
    await flush();
    // The card opens: the caption goes at once, timer or not.
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
    expect(t.director.getView().arrivalCaption).toBe(false);
  });

  it("clears by its fixed duration when the card has not opened yet (estimate)", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "fine");
    scene.finish();
    expect(t.director.getView().arrivalCaption).toBe(true);
    const caption = t.timers
      .filter((x) => x.ms === FIRST_RUN_CAPTION_MS && !x.cancelled)
      .at(-1);
    expect(caption).toBeDefined();
    caption?.fn();
    expect(t.director.getView().arrivalCaption).toBe(false);
  });

  it("never shows again on a later arrival (failure path)", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "fine");
    scene.finish();
    await flush();
    expect(t.director.getView().arrivalCaption).toBe(false);
    t.controller.continue();
    await answer(t, "emergent");
    scene.finish();
    await flush();
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
    expect(t.director.getView().arrivalCaption).toBe(false);
  });

  it("never shows for a player with a stored result", async () => {
    const storage = createMemoryStorage();
    storage.setItem(
      PLAYER_STATE_KEY,
      JSON.stringify({
        version: 1,
        sessionId: "123e4567-e89b-42d3-a456-426614174000",
        createdAt: "2026-12-01T09:00:00Z",
        history: [],
        totals: { pointsAllTime: 45, epochs: 0, stage: 0 },
        streak: { current: 0, best: 0, lastDayId: null },
        today: {
          dayId: "2026-12-01",
          results: [
            { tier: "fine", display: null, points: 45 },
            null,
            null,
            null,
            null,
            null,
            null,
          ],
          currentPosition: 2,
        },
        settings: {
          renderer: "auto",
          fastMode: false,
          reduceEffects: false,
          waitForContinue: false,
          sound: true,
        },
      }),
    );
    const t = setup({ storage });
    const scene = await toPrompt(t);
    await answer(t, "fine");
    scene.finish();
    await flush();
    expect(t.controller.getSnapshot()).toMatchObject({ step: "card" });
    expect(t.director.getView().arrivalCaption).toBe(false);
  });

  it("a replay of the first answer does not bring the caption back", async () => {
    const t = setup();
    const scene = await toPrompt(t);
    await answer(t, "fine");
    scene.finish();
    await flush();
    t.director.replay();
    await flush();
    scene.finish();
    await flush();
    expect(t.director.getView().arrivalCaption).toBe(false);
  });
});

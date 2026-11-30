import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { NetworkVisualState } from "@hebbel/contracts";
import { type BatchHooks, PLAYER_STATE_KEY } from "@hebbel/contracts";
import { createMemoryStorage } from "@hebbel/game-core";
import { describe, expect, it, vi } from "vitest";
import { validPlan } from "./director";
import { type FakeScene, fakeRenderer, flush } from "./harness";
import type { SampleBatch, SampleRestore } from "./sample-run";
import {
  playSampleRun,
  SAMPLE_CARD_MS,
  SAMPLE_DAY,
  SAMPLE_ROUNDS,
  SAMPLE_SKIP_SPEED,
  SAMPLE_START_MASCOT,
  sampleBatches,
  sampleNetworkBefore,
  skipSampleAnimation,
} from "./sample-run";

/** Plays the whole fly-through on the fake scene: one finish() per batch. */
async function playThrough(
  options: Parameters<typeof playSampleRun>[1] = {},
): Promise<FakeScene> {
  const scene = fakeRenderer();
  const run = playSampleRun(scene.r, { wait: async () => {}, ...options });
  for (let i = 0; i < 7; i++) {
    await flush();
    expect(scene.playing, `batch ${i + 1} in flight`).toBe(true);
    scene.finish();
  }
  await flush();
  await run;
  return scene;
}

describe("the scripted batches", () => {
  it("are the brief's first playable set, seven rounds in order", () => {
    expect(SAMPLE_ROUNDS).toHaveLength(7);
    expect(SAMPLE_ROUNDS.map((r) => r.answer)).toEqual([
      "Elm",
      "Qdrant",
      "GPQA",
      "Cerebras",
      "Qwen",
      "Zed",
      "Triton",
    ]);
    expect(SAMPLE_ROUNDS.map((r) => r.prompt)).toEqual([
      "Name a programming language.",
      "Name a vector database.",
      "Name an AI benchmark.",
      "Name a company that makes AI chips.",
      "Name an open-weight model family.",
      "Name a developer tool that uses AI.",
      "Name a GPU programming framework.",
    ]);
    // The design page's tiers for these answers (docs/demo/hebbel-v9-design.html).
    expect(SAMPLE_ROUNDS.map((r) => r.tier)).toEqual([
      "frontier",
      "fine",
      "frontier",
      "emergent",
      "baseline",
      "emergent",
      "frontier",
    ]);
  });

  it("plans every batch with planBatch on the fixture network, drawable by the renderer", () => {
    const batches = sampleBatches();
    expect(batches.map((b) => b.position)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const batch of batches) {
      expect(validPlan(batch.plan, batch.before)).toBe(true);
      expect(batch.card).toEqual({
        kind: "scored",
        tier: batch.tier,
        display: batch.answer,
      });
    }
    // Failure path: a plan pointing past the topology is not drawable.
    const first = batches[0] as SampleBatch | undefined;
    expect(first, "the first batch exists").toBeDefined();
    if (!first) return;
    const broken = { ...first.plan, position: 99 };
    expect(validPlan(broken, first.before)).toBe(false);
  });

  it("is deterministic: the same script every call, on a fixed day id", () => {
    const a = JSON.stringify(sampleBatches());
    const b = JSON.stringify(sampleBatches());
    expect(a).toBe(b);
    expect(SAMPLE_DAY).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("builds each before-state by applying the earlier script batches", () => {
    const batches = sampleBatches();
    for (const batch of batches) {
      const before = sampleNetworkBefore(batch.position);
      expect(JSON.stringify(before.loss)).toBe(
        JSON.stringify(batch.before.loss),
      );
      expect(before.epoch).toBe(batch.before.epoch);
    }
  });
});

describe("playing the fly-through on the renderer", () => {
  it("plays seven batches in order, with the usual hook order in each", async () => {
    const hookLog: string[] = [];
    const hooks: BatchHooks = {
      onRouteLaid: () => hookLog.push("onRouteLaid"),
      onSignalArrived: () => hookLog.push("onSignalArrived"),
      onBackwardDone: () => hookLog.push("onBackwardDone"),
    };
    const scene = await playThrough({ hooks });
    const calls = scene.fake.playBatch.mock.calls;
    expect(calls).toHaveLength(7);
    expect(calls.map((c) => c[0].position)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(calls.map((c) => c[0].tier)).toEqual(
      SAMPLE_ROUNDS.map((r) => r.tier),
    );
    // The usual order, seven times: the route is laid, the signal arrives, the lesson
    // flows backward (the locked theme's rule: the route first, then the signal).
    expect(hookLog).toEqual(
      Array.from({ length: 7 }, () => [
        "onRouteLaid",
        "onSignalArrived",
        "onBackwardDone",
      ]).flat(),
    );
  });

  it("keeps the game's call order: before, play, then after and the mascot", async () => {
    const scene = await playThrough();
    // Per batch: setNetwork(before), playBatch, resolved, setNetwork(after), setMascot.
    expect(scene.log.filter((c) => c === "playBatch")).toHaveLength(7);
    expect(scene.log[0]).toBe("setNetwork");
    expect(scene.log.slice(0, 5)).toEqual([
      "setNetwork",
      "playBatch",
      "playBatch:resolved",
      "setNetwork",
      "setMascot:smug",
    ]);
    // The mascot grows with the sample total and reacts to the tier, as in the game.
    expect(scene.mascots[0]).toEqual({ stage: 1, mood: "smug" });
    expect(scene.mascots[6]).toEqual({ stage: 2, mood: "smug" });
  });

  it("restores the board and the mascot afterwards", async () => {
    const scene = await playThrough();
    // The last network set is the one the fly-through started from.
    expect(scene.networks.at(-1)).toEqual(scene.networks[0]);
    expect(scene.mascots.at(-1)).toEqual(SAMPLE_START_MASCOT);
    // A shared scene can ask for the player's own state instead.
    const own: SampleRestore = {
      network: scene.networks[0] as NetworkVisualState,
      mascot: { stage: 3, mood: "awake" },
    };
    const passed = await playThrough({ restore: own });
    expect(passed.mascots.at(-1)).toEqual(own.mascot);
    expect(passed.networks.at(-1)).toEqual(own.network);
  });

  it("restores at once when the player leaves mid-run, and never reports done", async () => {
    const scene = fakeRenderer();
    const onDone = vi.fn();
    let cancelled = false;
    const run = playSampleRun(scene.r, {
      wait: async () => {},
      onDone,
      aborted: () => cancelled,
    });
    await flush();
    expect(scene.playing, "batch 1 in flight").toBe(true);
    scene.finish();
    // Set before the runner's continuation runs: the leave wins over the next batch.
    cancelled = true;
    await run;
    expect(scene.fake.playBatch.mock.calls).toHaveLength(1);
    expect(scene.mascots.at(-1)).toEqual(SAMPLE_START_MASCOT);
    expect(scene.networks.at(-1)).toEqual(scene.networks[0]);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("plays the script without a scene, as the text mode does", async () => {
    const cards: string[] = [];
    let done = false;
    await playSampleRun(null, {
      wait: async () => {},
      onCard: (b) => cards.push(b.answer),
      onDone: () => {
        done = true;
      },
    });
    expect(cards).toEqual(SAMPLE_ROUNDS.map((r) => r.answer));
    expect(done).toBe(true);
  });
});

describe("no score entry", () => {
  it("never writes storage, never fetches, never touches the player state", async () => {
    const setItem = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem,
      removeItem: vi.fn(),
      clear: vi.fn(),
      key: () => null,
      length: 0,
    });
    vi.stubGlobal("fetch", fetchMock);
    try {
      const storage = createMemoryStorage();
      const stored = JSON.stringify({
        schema: "hebbel.player-state.v1",
        note: "the player's own state, untouched",
      });
      storage.setItem(PLAYER_STATE_KEY, stored);
      await playThrough();
      expect(setItem).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(storage.getItem(PLAYER_STATE_KEY)).toBe(stored);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stays out of the game's scoring path: no controller, no storage, no lab", () => {
    for (const file of ["sample-run.ts", "SampleRun.tsx"]) {
      const src = readFileSync(
        fileURLToPath(new URL(`./${file}`, import.meta.url)),
        "utf8",
      );
      // The lab is dev-only (D-017); the scoring path lives in ../game and ./saved.
      expect(src, file).not.toMatch(/from "\.\.\/lab\//);
      expect(src, file).not.toMatch(/from "\.\.\/game\//);
      expect(src, file).not.toMatch(/from "\.\/saved"/);
      expect(src, file).not.toMatch(/from "\.\/harness"/);
      expect(src, file).not.toContain("localStorage");
      expect(src, file).not.toContain("fetch(");
    }
  });
});

describe("skip animation", () => {
  it("sets the renderer's skip speed for the rest of the fly-through", () => {
    const scene = fakeRenderer();
    skipSampleAnimation(scene.r);
    expect(scene.log).toEqual([`setSpeed:${SAMPLE_SKIP_SPEED}`]);
    expect(SAMPLE_SKIP_SPEED).toBeGreaterThan(1000);
  });

  it("a refusing renderer never takes the fly-through down (failure path)", () => {
    const scene = fakeRenderer();
    scene.fake.setSpeed.mockImplementation(() => {
      throw new Error("setSpeed broke");
    });
    expect(() => skipSampleAnimation(scene.r)).not.toThrow();
  });
});

describe("card pacing", () => {
  it("the card pause is an estimate, short enough to stay a fly-through", () => {
    expect(SAMPLE_CARD_MS).toBeGreaterThan(0);
    expect(SAMPLE_CARD_MS).toBeLessThan(5000);
  });
});

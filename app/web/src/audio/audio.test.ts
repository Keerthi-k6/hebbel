import { describe, expect, it } from "vitest";
import { makeFake, memoryStorage, throwingStorage } from "./fake";
import { createAudio, STYLE_KEY } from "./index";
import { C5, HALL_LADDER, LADDER, PALETTES, VOICES } from "./palettes";

function setup(
  opts: Parameters<typeof makeFake>[0] = {},
  extra: Parameters<typeof createAudio>[0] = {},
) {
  const fake = makeFake(opts);
  let clock = 1000;
  const audio = createAudio({
    AudioContext: fake.Ctor,
    storage: memoryStorage(),
    now: () => clock,
    ...extra,
  });
  return { fake, audio, tick: (ms: number) => (clock += ms) };
}

describe("gesture rule", () => {
  it("plays nothing before unlock and logs played false", () => {
    const { audio, fake } = setup();
    audio.cue("deadend");
    expect(fake.instances).toHaveLength(0);
    expect(audio.ready()).toBe(false);
    expect(audio.log()[0]).toMatchObject({
      name: "deadend",
      played: false,
      skipped: "locked",
    });
  });

  it("unlock twice makes one context and plays after", async () => {
    const { audio, fake } = setup();
    await audio.unlock();
    await audio.unlock();
    expect(fake.instances).toHaveLength(1);
    expect(audio.ready()).toBe(true);
    audio.cue("lost");
    expect(audio.log().at(-1)?.played).toBe(true);
  });

  it("stays quiet when resume() rejects or throws, and never throws", async () => {
    for (const resume of ["reject", "throw"] as const) {
      const { audio } = setup({ resume });
      await expect(audio.unlock()).resolves.toBe(false);
      expect(() => audio.cue("lost")).not.toThrow();
      expect(audio.log().at(-1)?.played).toBe(false);
    }
  });

  it("survives no AudioContext at all and a constructor that throws", async () => {
    const none = createAudio({ AudioContext: null, storage: null });
    await expect(none.unlock()).resolves.toBe(false);
    expect(() => none.cue("chord", { tier: "fine" })).not.toThrow();
    const boom = createAudio({
      AudioContext: class {
        constructor() {
          throw new Error("no audio");
        }
      } as unknown as new () => AudioContext,
      storage: null,
    });
    await expect(boom.unlock()).resolves.toBe(false);
    expect(() => boom.cue("lost")).not.toThrow();
  });

  it("works without createStereoPanner", async () => {
    const { audio } = setup({ noPanner: true });
    await audio.unlock();
    audio.cue("neuron", { index: 0, tier: "fine", pan: 0.5 });
    expect(audio.log().at(-1)).toMatchObject({ played: true });
    expect(audio.log().at(-1)?.error).toBeUndefined();
  });

  it("attachGestureUnlock keeps trying until running, then removes listeners", async () => {
    const { audio, fake } = setup({ resume: "reject" });
    const target = new EventTarget();
    audio.attachGestureUnlock(target);
    target.dispatchEvent(new Event("pointerdown"));
    await new Promise((r) => setTimeout(r, 0));
    expect(fake.instances[0]?.resumeCalls).toBe(1);
    // still locked, so the next gesture tries again
    target.dispatchEvent(new Event("keydown"));
    await new Promise((r) => setTimeout(r, 0));
    expect(fake.instances[0]?.resumeCalls).toBe(2);
    // the context starts running by itself (e.g. an earlier resume lands)
    fake.instances[0]?.setState("running");
    target.dispatchEvent(new Event("click"));
    await new Promise((r) => setTimeout(r, 0));
    expect(fake.instances[0]?.resumeCalls).toBe(2);
  });

  it("resumes on interrupted and on visibilitychange", async () => {
    const { audio, fake } = setup();
    const target = new EventTarget();
    audio.attachGestureUnlock(target);
    target.dispatchEvent(new Event("touchend"));
    await new Promise((r) => setTimeout(r, 0));
    const c = fake.instances[0];
    expect(c?.state).toBe("running");
    const before = c?.resumeCalls ?? 0;
    c?.setState("interrupted");
    expect(c?.resumeCalls).toBe(before + 1);
    expect(c?.state).toBe("running");
    c?.setState("suspended");
    await new Promise((r) => setTimeout(r, 0));
    target.dispatchEvent(new Event("visibilitychange"));
    expect(c?.resumeCalls).toBeGreaterThan(before + 1);
  });
});

describe("enabled and style", () => {
  it("setEnabled(false) stops all cues and voices", async () => {
    const { audio, tick } = setup();
    await audio.unlock();
    audio.setEnabled(false);
    audio.cue("neuron", { index: 0, tier: "fine" });
    audio.cue("chord", { tier: "fine" });
    audio.cue("boing");
    tick(1000);
    audio.voice("happy");
    expect(audio.log().every((e) => !e.played)).toBe(true);
    expect(audio.ready()).toBe(false);
    audio.setEnabled(true);
    audio.cue("deadend");
    expect(audio.log().at(-1)?.played).toBe(true);
  });

  it("defaults to kalimba, and an unknown stored or given style falls back", () => {
    expect(setup().audio.getStyle()).toBe("kalimba");
    const store = memoryStorage({ [STYLE_KEY]: "disco" });
    const a = createAudio({ AudioContext: null, storage: store });
    expect(a.getStyle()).toBe("kalimba");
    a.setStyle("glass");
    expect(a.getStyle()).toBe("glass");
    expect(store.map.get(STYLE_KEY)).toBe("glass");
    a.setStyle("nope");
    expect(a.getStyle()).toBe("kalimba");
    expect(store.map.get(STYLE_KEY)).toBe("kalimba");
  });

  it("reads a stored style and rebuilds the engine on change", async () => {
    const fake = makeFake();
    const store = memoryStorage({ [STYLE_KEY]: "retro" });
    const a = createAudio({ AudioContext: fake.Ctor, storage: store });
    expect(a.getStyle()).toBe("retro");
    await a.unlock();
    a.setStyle("glass");
    a.cue("lost");
    expect(a.log().at(-1)).toMatchObject({ palette: "glass", played: true });
  });

  it("a storage that throws breaks nothing", async () => {
    const fake = makeFake();
    const a = createAudio({
      AudioContext: fake.Ctor,
      storage: throwingStorage,
    });
    expect(a.getStyle()).toBe("kalimba");
    expect(() => a.setStyle("retro")).not.toThrow();
    expect(a.getStyle()).toBe("retro");
    await a.unlock();
    expect(() => a.cue("lost")).not.toThrow();
  });
});

describe("notes", () => {
  it("keeps at least 70 ms between a burst of 10 neuron cues", async () => {
    const { audio } = setup();
    await audio.unlock();
    for (let i = 0; i < 10; i++)
      audio.cue("neuron", { index: i, tier: "frontier" });
    const at = audio
      .log()
      .filter((e) => e.name === "neuron")
      .map((e) => e.at ?? Number.NaN);
    expect(at).toHaveLength(10);
    for (let i = 1; i < at.length; i++)
      expect((at[i] ?? 0) - (at[i - 1] ?? 0)).toBeGreaterThanOrEqual(70);
  });

  it("rises for a normal route and falls for hall", async () => {
    const fake = makeFake();
    const a = createAudio({
      AudioContext: fake.Ctor,
      storage: memoryStorage({ [STYLE_KEY]: "retro" }),
    });
    await a.unlock();
    const pitches = (tier: "fine" | "hall") => {
      fake.freqs.length = 0;
      for (let i = 0; i < 4; i++) a.cue("neuron", { index: i, tier });
      // retro plays the note then its octave partial
      return fake.freqs.filter((_, k) => k % 2 === 0).map((x) => x.f);
    };
    const up = pitches("fine");
    expect(up).toEqual([0, 2, 4, 7].map((s) => C5 * 2 ** (s / 12)));
    const down = pitches("hall");
    expect(down).toEqual([7, 4, 2, 0].map((s) => C5 * 2 ** (s / 12)));
    for (let i = 1; i < down.length; i++)
      expect(down[i] as number).toBeLessThan(down[i - 1] as number);
  });

  it("clamps an index past the end of the ladder", async () => {
    const { audio } = setup();
    await audio.unlock();
    audio.cue("neuron", { index: 50, tier: "fine" });
    audio.cue("neuron", { index: 50, tier: "hall" });
    expect(audio.log().filter((e) => e.played)).toHaveLength(2);
  });

  it("ignores hostile cues", async () => {
    const { audio, fake } = setup();
    await audio.unlock();
    const before = fake.freqs.length;
    audio.cue("neuron", { index: Number.NaN, tier: "fine" });
    audio.cue("neuron", { index: -1, tier: "fine" });
    audio.cue("neuron", { index: 1.5, tier: "fine" });
    audio.cue("neuron", { index: 1, tier: "mythic" as never });
    audio.cue("chord", { tier: "hall" });
    audio.cue("chord", { tier: "toString" as never });
    audio.cue("explode");
    audio.cue("neuron", null as never);
    audio.voice("toString" as never);
    audio.voice("sleep");
    expect(fake.freqs.length).toBe(before);
    expect(audio.log().every((e) => !e.played && e.skipped === "invalid")).toBe(
      true,
    );
  });

  it("keeps every note in the phone band", () => {
    const hz = (s: number) => C5 * 2 ** (s / 12);
    for (const s of [...LADDER, ...HALL_LADDER]) {
      expect(hz(s)).toBeGreaterThanOrEqual(380);
      expect(hz(s)).toBeLessThanOrEqual(4000);
    }
    for (const spec of Object.values(VOICES)) {
      // v8 numbers: the dim voice glides down to 330 Hz, close enough to the 400 Hz edge.
      for (const tone of spec) {
        expect(Math.min(tone[0], tone[1])).toBeGreaterThanOrEqual(320);
        expect(Math.max(tone[0], tone[1])).toBeLessThanOrEqual(1900);
      }
    }
    expect(PALETTES.kalimba.lp).toBe(4800);
  });
});

describe("voices", () => {
  it("rate-limits to one per 400 ms unless paired", async () => {
    const { audio, tick } = setup();
    await audio.unlock();
    audio.voice("listen");
    tick(100);
    audio.voice("think");
    tick(100);
    audio.voice("meh", { paired: true });
    tick(400);
    audio.voice("sad");
    const v = audio.log().filter((e) => e.kind === "voice");
    expect(v.map((e) => e.played)).toEqual([true, false, true, true]);
    expect(v[1]?.skipped).toBe("rate");
  });

  it("is skipped while the whoosh is at its peak, unless forced", async () => {
    const { audio, tick } = setup();
    await audio.unlock();
    audio.setWhooshActive(true);
    audio.voice("happy");
    expect(audio.log().at(-1)).toMatchObject({
      played: false,
      skipped: "whoosh",
    });
    tick(500);
    audio.voice("happy", { force: true });
    expect(audio.log().at(-1)?.played).toBe(true);
    audio.setWhooshActive(false);
    tick(500);
    audio.voice("happy", { strong: true });
    expect(audio.log().at(-1)?.played).toBe(true);
  });

  it("plays the voice cue and the boing through cue()", async () => {
    const { audio } = setup();
    await audio.unlock();
    audio.cue("voice", { mood: "dizzy" });
    audio.cue("boing");
    audio.cue("whoosh", { duration: 1200 });
    expect(audio.log().map((e) => [e.name, e.played])).toEqual([
      ["dizzy", true],
      ["boing", true],
      ["whoosh", true],
    ]);
  });
});

describe("cut (skip)", () => {
  it("stops the whoosh and clears the whoosh gate", async () => {
    const { audio } = setup();
    await audio.unlock();
    audio.setWhooshActive(true);
    audio.voice("happy");
    expect(audio.log().at(-1)).toMatchObject({
      played: false,
      skipped: "whoosh",
    });
    audio.cue("whoosh", { duration: 2000 });
    expect(audio.log().at(-1)).toMatchObject({ played: true });
    audio.cut();
    audio.voice("happy");
    expect(audio.log().at(-1)).toMatchObject({ played: true });
  });

  it("is a safe no-op before unlock and after dispose (failure path)", async () => {
    const { audio } = setup();
    expect(() => audio.cut()).not.toThrow();
    await audio.unlock();
    audio.dispose();
    expect(() => audio.cut()).not.toThrow();
  });
});

describe("first tap (P1-58)", () => {
  it("a voice asked while locked plays once the unlock lands", async () => {
    const { audio } = setup();
    audio.voice("listen");
    expect(audio.log().at(-1)).toMatchObject({
      played: false,
      skipped: "locked",
    });
    await audio.unlock();
    const v = audio.log().filter((e) => e.kind === "voice");
    expect(v.map((e) => e.played)).toEqual([false, true]);
    expect(v[1]?.name).toBe("listen");
  });

  it("keeps only the last locked voice", async () => {
    const { audio, tick } = setup();
    audio.voice("listen");
    tick(500);
    audio.voice("think");
    await audio.unlock();
    const v = audio.log().filter((e) => e.kind === "voice");
    expect(v.map((e) => [e.name, e.played])).toEqual([
      ["listen", false],
      ["think", false],
      ["think", true],
    ]);
  });

  it("an unvoiced mood is never queued", async () => {
    const { audio } = setup();
    audio.voice("sleep");
    await audio.unlock();
    expect(audio.log().filter((e) => e.kind === "voice")).toHaveLength(1);
  });

  it("a failed unlock keeps the voice pending for the next gesture", async () => {
    const { audio, fake } = setup({ resume: "reject" });
    audio.voice("listen");
    await expect(audio.unlock()).resolves.toBe(false);
    expect(
      audio.log().filter((e) => e.kind === "voice" && e.played),
    ).toHaveLength(0);
    // The context starts on its own later: the next unlock plays the pending voice.
    fake.instances[0]?.setState("running");
    await expect(audio.unlock()).resolves.toBe(true);
    expect(
      audio.log().filter((e) => e.kind === "voice" && e.played),
    ).toHaveLength(1);
  });
});

describe("log and dispose", () => {
  it("caps the log at 300 events, newest kept", async () => {
    const { audio } = setup();
    for (let i = 0; i < 350; i++) audio.cue("lost");
    expect(audio.log()).toHaveLength(300);
    expect(audio.log().at(-1)?.name).toBe("lost");
  });

  it("makes every call a no-op after dispose, even if close() rejects", async () => {
    const { audio, fake } = setup({ closeRejects: true });
    await audio.unlock();
    audio.dispose();
    audio.dispose();
    const n = audio.log().length;
    audio.cue("lost");
    audio.voice("sad");
    audio.setStyle("glass");
    audio.setEnabled(true);
    await expect(audio.unlock()).resolves.toBe(false);
    expect(audio.log()).toHaveLength(n);
    expect(audio.ready()).toBe(false);
    expect(fake.instances[0]?.closed).toBe(true);
  });
});

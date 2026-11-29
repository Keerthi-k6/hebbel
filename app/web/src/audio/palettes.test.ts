import { describe, expect, it } from "vitest";
import {
  C5,
  CHORD,
  CHORD_DECAY,
  HALL_LADDER,
  LADDER,
  PALETTES,
  VOICES,
  voiceFor,
} from "./palettes";

/**
 * Table test for the mascot voices (D-060, D-061): the owner's "they do not sound right" is
 * answered by matching the v8 demo's design, not by inventing new voices. Every number here is
 * copied from docs/demo/hebbel-v8-fly-through.html (PALETTES, LADDER, CHORD, VOICES). If this
 * test fails, someone has drifted from the demo's Kalimba design.
 */
describe("v8 Kalimba voice design", () => {
  it("uses the demo's kalimba palette", () => {
    expect(PALETTES.kalimba).toEqual({
      label: "Kalimba",
      voice: "pluck",
      lp: 4800,
      verb: 1.1,
      verbDecay: 3.2,
      wet: 0.15,
      note: 0.26,
      decay: 0.26,
    });
  });

  it("climbs the demo's pentatonic ladder, and steps down for a dead end", () => {
    expect(C5).toBe(523.25);
    expect(LADDER).toEqual([0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24]);
    expect(HALL_LADDER).toEqual([7, 4, 2, 0, -3, -5]);
  });

  it("plays the demo's tier chords and decay multipliers", () => {
    expect(CHORD).toEqual({
      slop: [7],
      baseline: [0, 7],
      fine: [0, 4, 7],
      emergent: [0, 4, 7, 12],
      frontier: [0, 7, 12, 16, 19],
    });
    expect(CHORD_DECAY).toEqual({
      slop: 1.5,
      baseline: 2.5,
      fine: 3,
      emergent: 3.2,
      frontier: 4,
    });
  });

  it("pins every mood voice to the demo's notes and tempo", () => {
    // One tone: [f0, f1, duration s, level, delay s, vibrato Hz, vibrato depth Hz].
    expect(VOICES.listen).toEqual([[600, 900, 0.12, 0.5, 0]]);
    expect(VOICES.think).toEqual([[523, 587, 0.1, 0.32, 0]]);
    expect(VOICES.joy).toEqual([
      [784, 880, 0.08, 0.5, 0, 16, 10],
      [988, 1109, 0.11, 0.5, 0.09, 16, 12],
    ]);
    // Excited: four quick rising tines, faster and higher than joy.
    expect(VOICES.excited).toEqual([
      [880, 920, 0.07, 0.45, 0],
      [1109, 1150, 0.07, 0.45, 0.065],
      [1319, 1370, 0.08, 0.45, 0.13],
      [1760, 1740, 0.12, 0.2, 0.2],
    ]);
    expect(VOICES.smug).toEqual([
      [494, 466, 0.13, 0.5, 0],
      [392, 415, 0.2, 0.5, 0.15],
    ]);
    expect(VOICES.meh).toEqual([[392, 384, 0.17, 0.45, 0]]);
    // Dizzy: one long fall with a deep wobble; sad and dim fall more gently.
    expect(VOICES.dizzy).toEqual([[880, 440, 1.0, 0.42, 0, 8, 30]]);
    expect(VOICES.sad).toEqual([[660, 440, 0.45, 0.42, 0, 6, 8]]);
    expect(VOICES.dim).toEqual([[523, 330, 0.5, 0.32, 0, 5, 6]]);
  });

  it("maps the game moods onto the demo voices, and stays quiet otherwise", () => {
    expect(voiceFor("happy", false)).toBe("joy");
    expect(voiceFor("happy", true)).toBe("excited");
    for (const mood of [
      "listen",
      "think",
      "smug",
      "meh",
      "dizzy",
      "sad",
      "dim",
    ] as const) {
      expect(voiceFor(mood, false)).toBe(mood);
    }
    // Failure path: the idle and sleeping mascot has no voice.
    expect(voiceFor("awake", false)).toBeNull();
    expect(voiceFor("sleep", true)).toBeNull();
  });
});

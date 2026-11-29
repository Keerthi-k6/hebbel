import type { MascotMood } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  Blinker,
  IDENTITY_POSE,
  mascotCells,
  mascotPose,
  TRAVELLER_SPAN,
  twinkle,
} from "./mascot";

const MOODS: MascotMood[] = [
  "awake",
  "meh",
  "sad",
  "sleep",
  "happy",
  "listen",
  "think",
  "smug",
  "dizzy",
  "dim",
];
const STAGES = [0, 1, 2, 3, 4] as const;

describe("mascotCells", () => {
  it("gives a face at every stage: two eyes, and a mouth for every mood that has one", () => {
    const dark = (stage: 0 | 1 | 2 | 3 | 4, mood: MascotMood) =>
      mascotCells(stage, mood).filter((c) => c.fill === "#07100b");
    for (const stage of STAGES) {
      for (const mood of MOODS) {
        const marks = dark(stage, mood);
        // Dark marks that are the eyes alone: happy has six, dizzy has four, the rest two.
        const eyes = mood === "happy" ? 6 : mood === "dizzy" ? 4 : 2;
        expect(marks.length).toBeGreaterThanOrEqual(eyes);
        if (mood !== "sleep") expect(marks.length).toBeGreaterThan(eyes);
      }
    }
  });

  it("keeps stage 0 a small body, not one cell", () => {
    const body = mascotCells(0, "awake").filter((c) => c.fill !== "#07100b");
    expect(body.length).toBeGreaterThan(1);
    const width = (stage: 0 | 1 | 2 | 3 | 4) => {
      const b = mascotCells(stage, "awake").filter((c) => c.fill !== "#07100b");
      return (
        Math.max(...b.map((c) => c.x + c.w)) - Math.min(...b.map((c) => c.x))
      );
    };
    expect(width(0)).toBeLessThan(width(1));
    expect(width(1)).toBeLessThan(width(2));
    expect(width(2)).toBeLessThan(width(3));
  });

  it("draws every stage, mood, blink and sparkle size inside the 9 by 9 grid", () => {
    for (const stage of STAGES) {
      for (const mood of MOODS) {
        for (const blink of [false, true, "half"] as const) {
          for (const strong of [false, true]) {
            for (const tw of [0, 0.5, 1, 4]) {
              const cells = mascotCells(stage, mood, {
                blink,
                strong,
                twinkle: tw,
              });
              expect(cells.length).toBeGreaterThan(0);
              for (const c of cells) {
                expect(c.x).toBeGreaterThanOrEqual(0);
                expect(c.y).toBeGreaterThanOrEqual(0);
                expect(c.x + c.w).toBeLessThanOrEqual(9.0001);
                expect(c.y + c.h).toBeLessThanOrEqual(9.0001);
                expect(c.w).toBeGreaterThan(0);
                expect(c.h).toBeGreaterThan(0);
              }
            }
          }
        }
      }
    }
  });

  it("gives all ten expressions a different picture at every stage", () => {
    for (const stage of STAGES) {
      const key = (m: MascotMood) => JSON.stringify(mascotCells(stage, m));
      expect(new Set(MOODS.map(key)).size).toBe(MOODS.length);
    }
  });

  it("sizes the traveller's face grid so every stage is about as wide as the old square", () => {
    for (const stage of STAGES) {
      const body = mascotCells(stage, "awake").filter(
        (c) => c.fill !== "#07100b",
      );
      const w =
        Math.max(...body.map((c) => c.x + c.w)) -
        Math.min(...body.map((c) => c.x));
      const half = (w / 9) * (TRAVELLER_SPAN[stage] ?? 0);
      expect(half).toBeGreaterThan(0.8);
      expect(half).toBeLessThan(1.25);
    }
  });

  it("grows through five stages", () => {
    const counts = STAGES.map((s) => mascotCells(s, "awake").length);
    expect(counts[2]).toBeGreaterThan(counts[1] ?? 0);
  });

  it("keeps the two-argument call and the old details", () => {
    expect(mascotCells(4, "awake").some((c) => c.fill === "#ffe9a0")).toBe(
      true,
    );
    expect(mascotCells(3, "sad").some((c) => c.fill === "#4de2ff")).toBe(true);
    expect(mascotCells(3, "awake").some((c) => c.fill === "#4de2ff")).toBe(
      false,
    );
  });

  it("closes the eyes for a blink and adds sparkles only for a strong happy", () => {
    expect(JSON.stringify(mascotCells(3, "awake", { blink: true }))).not.toBe(
      JSON.stringify(mascotCells(3, "awake")),
    );
    expect(mascotCells(3, "happy", { strong: true }).length).toBeGreaterThan(
      mascotCells(3, "happy").length,
    );
  });
});

describe("mascotPose", () => {
  const base = { t: 5000, moodT: 4800, popT: 4900 };
  it("gives the resting pose with reduced motion, for every mood", () => {
    for (const mood of MOODS) {
      expect(mascotPose({ ...base, mood, reducedMotion: true })).toEqual(
        IDENTITY_POSE,
      );
    }
  });

  it("moves with motion on, and squashes right after a hop", () => {
    const moving = MOODS.filter((mood) => {
      const p = mascotPose({ ...base, mood, reducedMotion: false });
      return (
        p.ox !== 0 || p.oy !== 0 || p.rot !== 0 || p.sx !== 1 || p.sy !== 1
      );
    });
    expect(moving).toHaveLength(MOODS.length);
    const land = mascotPose({
      mood: "awake",
      t: 1000 + 130,
      moodT: 0,
      popT: 1000,
      reducedMotion: false,
    });
    expect(land.sy).toBeLessThan(1);
  });

  it("settles: a hop long ago leaves only the calm loop", () => {
    const p = mascotPose({
      mood: "awake",
      t: 60000,
      moodT: 0,
      popT: 1000,
      reducedMotion: false,
    });
    expect(p.sx).toBe(1);
    expect(p.sy).toBe(1);
    expect(Math.abs(p.oy)).toBeLessThan(0.1);
  });

  it("wobbles a dizzy mascot more than a calm one", () => {
    const at = (mood: MascotMood) =>
      Math.max(
        ...Array.from({ length: 60 }, (_, i) =>
          Math.abs(
            mascotPose({
              mood,
              t: 300 + i * 20,
              moodT: 0,
              popT: -9999,
              reducedMotion: false,
            }).rot,
          ),
        ),
      );
    expect(at("dizzy")).toBeGreaterThan(at("awake") + 0.05);
  });
});

describe("Blinker", () => {
  it("blinks now and then, is repeatable, and never in reduced motion or while asleep", () => {
    const run = (mood: MascotMood, reduced: boolean) => {
      const b = new Blinker(3);
      const seen = new Set<string>();
      for (let t = 0; t < 30000; t += 16)
        seen.add(String(b.look(t, mood, reduced)));
      return [...seen].sort();
    };
    expect(run("awake", false)).toEqual(["false", "half", "true"]);
    expect(run("awake", false)).toEqual(run("awake", false));
    expect(run("awake", true)).toEqual(["false"]);
    expect(run("sleep", false)).toEqual(["false"]);
    expect(run("dizzy", false)).toEqual(["false"]);
  });
});

describe("twinkle", () => {
  it("stays between 0.4 and 1, and holds still for reduced motion", () => {
    for (let t = 0; t < 3000; t += 37) {
      expect(twinkle(t, false)).toBeGreaterThanOrEqual(0.4);
      expect(twinkle(t, false)).toBeLessThanOrEqual(1);
    }
    expect(twinkle(123, true)).toBe(1);
  });
});

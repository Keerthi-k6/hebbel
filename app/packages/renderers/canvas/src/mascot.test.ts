import type { MascotMood } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  Blinker,
  type Cell,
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

const DARK = "#07100b";

/** The sprite painted onto its 9 by 9 grid: a cell holds the last rectangle that covers it. */
function rasterize(cells: readonly Cell[]): (string | null)[] {
  const g: (string | null)[] = new Array(81).fill(null);
  for (const c of cells) {
    for (let y = 0; y < 9; y++) {
      for (let x = 0; x < 9; x++) {
        if (c.x < x + 1 && c.x + c.w > x && c.y < y + 1 && c.y + c.h > y)
          g[y * 9 + x] = c.fill;
      }
    }
  }
  return g;
}

const lit = (g: readonly (string | null)[]) =>
  g.reduce((n, v) => (v === null ? n : n + 1), 0);

const diff = (a: readonly (string | null)[], b: readonly (string | null)[]) =>
  a.reduce((n, v, i) => (v === b[i] ? n : n + 1), 0);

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

  it("keeps the v8 sprite's features at every stage: head, two eyes, a mouth, and the sprout or crown", () => {
    // The v8 sprite grows the antenna (the stage 3 sprout, the stage 4 crown) only from
    // stage 3; the smaller stages keep the head, the eyes and the mouth, scaled down.
    // Body width from the rectangles, in grid cells: stage 0 is the stage 1 face two thirds
    // as big. (The raster below is for the features: at stage 1 the eyes reach into the
    // second row, so the painted body alone is a thinner cross there.)
    const bodyWidth = [2, 3, 5, 7, 7];
    for (const stage of STAGES) {
      const cells = mascotCells(stage, "awake");
      const g = rasterize(cells);
      const row = (y: number) => g.slice(y * 9, y * 9 + 9);
      const darkIn = (cells: readonly (string | null)[]) =>
        cells.filter((v) => v === DARK).length;
      // Head: the body rectangles span the stage's width, centred on the grid.
      const body = cells.filter((c) => c.fill !== DARK);
      const width =
        Math.max(...body.map((c) => c.x + c.w)) -
        Math.min(...body.map((c) => c.x));
      expect(width, `stage ${stage} head width`).toBe(bodyWidth[stage]);
      // Two eyes: dark cells left and right of the centre, in the eye band (rows 2 to 4).
      const eyeBand = [...row(2), ...row(3), ...row(4)];
      const darkCols = eyeBand.filter((v) => v === DARK).length;
      const leftEye = eyeBand.some((v, i) => v === DARK && i % 9 <= 3);
      const rightEye = eyeBand.some((v, i) => v === DARK && i % 9 >= 5);
      expect(leftEye, `stage ${stage} left eye (${darkCols} dark)`).toBe(true);
      expect(rightEye, `stage ${stage} right eye`).toBe(true);
      // A mouth below the eyes.
      expect(darkIn([...row(5)]), `stage ${stage} mouth`).toBeGreaterThan(0);
      // Antenna: the sprout at stage 3, the crown at stage 4, nothing before.
      const top = row(0);
      if (stage === 3) {
        expect(top.filter((v) => v !== null && v !== DARK)).toHaveLength(1);
      } else if (stage === 4) {
        expect(top.filter((v) => v === "#ffe9a0")).toHaveLength(3);
      } else {
        expect(top.every((v) => v === null)).toBe(true);
      }
    }
  });

  it("gives every answer mood a clearly different face, pairwise (D-061)", () => {
    // The moods an answer can show, as the v8 demo maps them: slop and baseline meh,
    // fine-tuned happy, emergent excited (the strong happy), frontier smug, hallucination
    // dizzy, signal lost sad or dim. Threshold, named: every pair differs in more than
    // max(4, a tenth of the lit grid cells) cells. Stages 2 to 4, where the v8 face reads;
    // the tiny stages 0 and 1 stay covered by the uniqueness test above.
    for (const stage of [2, 3, 4] as const) {
      const moods: [string, (string | null)[]][] = [
        ["meh", rasterize(mascotCells(stage, "meh"))],
        ["happy", rasterize(mascotCells(stage, "happy"))],
        ["excited", rasterize(mascotCells(stage, "happy", { strong: true }))],
        ["smug", rasterize(mascotCells(stage, "smug"))],
        ["dizzy", rasterize(mascotCells(stage, "dizzy"))],
        ["sad", rasterize(mascotCells(stage, "sad"))],
        ["dim", rasterize(mascotCells(stage, "dim"))],
      ];
      for (let i = 0; i < moods.length; i++) {
        for (let k = i + 1; k < moods.length; k++) {
          const [a, ga] = moods[i] as [string, (string | null)[]];
          const [b, gb] = moods[k] as [string, (string | null)[]];
          const threshold = Math.max(4, 0.1 * Math.min(lit(ga), lit(gb)));
          expect(diff(ga, gb), `${stage} ${a} vs ${b}`).toBeGreaterThan(
            threshold,
          );
        }
      }
    }
    // Control for the comparator itself: identical grids differ in nothing.
    expect(
      diff(rasterize(mascotCells(3, "meh")), rasterize(mascotCells(3, "meh"))),
    ).toBe(0);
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

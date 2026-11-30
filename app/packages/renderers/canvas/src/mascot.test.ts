import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import type { MascotMood } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import {
  Blinker,
  type Cell,
  drawStage,
  IDENTITY_POSE,
  mascotCells,
  mascotDrawCells,
  mascotPose,
  TRAVELLER_SPAN,
} from "./mascot";
import { seeded } from "./rng";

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
  it("gives a face at every stage from the page's 5 by 5 head on: two eyes, and a mouth", () => {
    // D-073: the page's own grids. Its stage 0 is a single cell and its stage 1 has eye bars
    // only, so the face check starts where the page's face starts, at stage 2.
    const dark = (stage: 0 | 1 | 2 | 3 | 4, mood: MascotMood) =>
      mascotCells(stage, mood).filter((c) => c.fill === "#07100b");
    for (const stage of [2, 3, 4] as const) {
      for (const mood of MOODS) {
        const marks = dark(stage, mood);
        // Dark marks that are the eyes alone: happy has six, dizzy has four, the rest two.
        const eyes = mood === "happy" ? 6 : mood === "dizzy" ? 4 : 2;
        expect(marks.length).toBeGreaterThanOrEqual(eyes);
        if (mood !== "sleep") expect(marks.length).toBeGreaterThan(eyes);
      }
    }
  });

  it("follows the page's early grids: a single cell, then a 3 by 3 head with eye bars", () => {
    for (const mood of MOODS) {
      const zero = mascotCells(0, mood);
      expect(zero, `stage 0 ${mood}`).toEqual([
        { x: 4, y: 4, w: 1, h: 1, fill: zero[0]?.fill },
      ]);
      const one = mascotCells(1, mood);
      // The 3 by 3 head plus the page's two eye bars, and no mouth yet.
      expect(one.length, `stage 1 ${mood}`).toBe(11);
      expect(
        one.some((c) => c.fill === "#07100b" && c.y > 4.8),
        `stage 1 ${mood} mouth`,
      ).toBe(false);
    }
  });

  it("grows through the stages, as the page's grids do", () => {
    const height = (stage: 0 | 1 | 2 | 3 | 4) => {
      const b = mascotCells(stage, "awake").filter((c) => c.fill !== "#07100b");
      return (
        Math.max(...b.map((c) => c.y + c.h)) - Math.min(...b.map((c) => c.y))
      );
    };
    expect(height(0)).toBeLessThan(height(1));
    // The lit area still grows at every step, corners and sprout included (P1-55).
    let before = 0;
    for (const stage of STAGES) {
      const litCells = lit(rasterize(mascotCells(stage, "awake")));
      expect(litCells, `stage ${stage} lit cells`).toBeGreaterThan(before);
      before = litCells;
    }
  });

  it("draws every stage, mood and blink inside the 9 by 9 grid", () => {
    for (const stage of STAGES) {
      for (const mood of MOODS) {
        for (const blink of [false, true, "half"] as const) {
          for (const strong of [false, true]) {
            const cells = mascotCells(stage, mood, { blink, strong });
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
  });

  it("gives all ten expressions a different picture where the page draws faces (stages 2 to 4)", () => {
    // The page's stages 0 and 1 draw no face yet, so moods that share its palette share a
    // picture there by design; from stage 2 on every expression is its own.
    for (const stage of [2, 3, 4] as const) {
      const key = (m: MascotMood) => JSON.stringify(mascotCells(stage, m));
      expect(new Set(MOODS.map(key)).size).toBe(MOODS.length);
    }
  });

  /**
   * The D-064 check for one sprite: a head of at least 5 by 5 cells, two eye groups with a full
   * head cell column between them, and a mouth cell below the eyes. Returns what is missing, or
   * null when the sprite is a face.
   */
  const faceFault = (cells: readonly Cell[]): string | null => {
    const g = rasterize(cells);
    const dark = (x: number, y: number) => g[y * 9 + x] === DARK;
    const litCols: number[] = [];
    const litRows: number[] = [];
    for (let y = 0; y < 9; y++) {
      for (let x = 0; x < 9; x++) {
        if (g[y * 9 + x] !== null) {
          litCols.push(x);
          litRows.push(y);
        }
      }
    }
    if (litCols.length === 0) return "nothing drawn";
    const w = Math.max(...litCols) - Math.min(...litCols) + 1;
    const h = Math.max(...litRows) - Math.min(...litRows) + 1;
    if (w < 5 || h < 5) return `head is ${w} by ${h}, below 5 by 5`;
    // Eyes: dark cells in the eye band (rows 2 to 4). A full cell column at the middle
    // must stay clear, so the two groups can never read as one bar.
    const bandCols = (cols: number[]) =>
      cols.some((x) => [2, 3, 4].some((y) => dark(x, y)));
    if (!bandCols([1, 2, 3])) return "no left eye in the eye band";
    if (!bandCols([5, 6, 7])) return "no right eye in the eye band";
    if (bandCols([4])) return "the eyes meet at the middle column";
    // Mouth: a dark cell below the eye band.
    const mouth = [5, 6, 7].some((y) =>
      [2, 3, 4, 5, 6].some((x) => dark(x, y)),
    );
    if (!mouth) return "no mouth below the eyes";
    return null;
  };

  /** The merged P1-68 stage 0 sprite: the old 3 by 3 stage 1 head scaled by two thirds. */
  const oldP168Stage0 = (): Cell[] => {
    const k = 2 / 3;
    const s = (v: number) => 4.5 + (v - 4.5) * k;
    const cells: Cell[] = [];
    const R = (x: number, y: number, w: number, h: number, fill: string) =>
      cells.push({ x: s(x), y: s(y), w: w * k, h: h * k, fill });
    for (let y = 3; y <= 5; y++) {
      for (let x = 3; x <= 5; x++) {
        R(x, y, 1, 1, y === 3 ? "#8dffb4" : y === 5 ? "#1fbf57" : "#3dff7a");
      }
    }
    R(3, 3.25, 1, 1, DARK);
    R(5, 3.25, 1, 1, DARK);
    R(3, 4.75, 1, 0.3, DARK);
    R(4, 5.05, 1, 0.3, DARK);
    R(5, 4.75, 1, 0.3, DARK);
    return cells;
  };

  it("is a face from the page's 5 by 5 head on: two separated eyes, a mouth (D-064, D-073)", () => {
    // The page's stage 0 (one cell) and stage 1 (3 by 3, eye bars) are pinned above; the face
    // check runs from stage 2, where the page's own head is a full face.
    for (const stage of [2, 3, 4] as const) {
      const fault = faceFault(mascotCells(stage, "awake"));
      expect(fault, `stage ${stage}`).toBeNull();
    }
  });

  it("catches the bug D-064 describes: the merged P1-68 stage 0 fails the check", () => {
    // Control for the checker itself: the old sprite (a 2 by 2 body, three green bars)
    // must fail, so this test cannot pass while the D-064 bug is present.
    expect(faceFault(oldP168Stage0()), "P1-68 stage 0").not.toBeNull();
    // And a merged eye bar fails too.
    const bar: Cell[] = [
      { x: 2, y: 2, w: 5, h: 5, fill: "#3dff7a" },
      { x: 3, y: 3, w: 3, h: 1, fill: DARK },
      { x: 4, y: 5, w: 1, h: 0.3, fill: DARK },
    ];
    expect(faceFault(bar), "merged eye bar").not.toBeNull();
  });

  it("keeps the two eyes separate wherever the page draws eyes, mood and blink included", () => {
    // The page's stage 0 is a single cell with no eyes; from stage 1 on the eyes are two
    // groups, one each side of the middle.
    for (const stage of [1, 2, 3, 4] as const) {
      for (const mood of MOODS) {
        for (const blink of [false, true, "half"] as const) {
          // Dark marks above the mouth line (the page's stage 1 eye bars sit at 4.4, the
          // later faces' mouths at 4.9 and below that), grouped by overlapping x span.
          // Exactly two groups, one each side of the middle.
          const eyes = mascotCells(stage, mood, { blink }).filter(
            (c) => c.fill === DARK && c.y + c.h / 2 < 4.9,
          );
          const spans = eyes
            .map((c) => [c.x, c.x + c.w] as [number, number])
            .sort((a, b) => a[0] - b[0]);
          const groups: [number, number][] = [];
          for (const [a, b] of spans) {
            const last = groups[groups.length - 1];
            if (last && a <= last[1] + 1e-9) last[1] = Math.max(last[1], b);
            else groups.push([a, b]);
          }
          expect(
            groups.length,
            `${stage} ${mood} blink ${blink}: eye groups`,
          ).toBe(2);
          expect(
            groups[0]?.[1],
            `${stage} ${mood} blink ${blink} left`,
          ).toBeLessThanOrEqual(4.5);
          expect(
            groups[1]?.[0],
            `${stage} ${mood} blink ${blink} right`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    // The excited face (the strong happy) keeps two separate eyes too, where the page
    // draws a face.
    for (const stage of [2, 3, 4] as const) {
      const eyes = mascotCells(stage, "happy", { strong: true }).filter(
        (c) => c.fill === DARK && c.y + c.h / 2 < 4.5,
      );
      const left = eyes.filter((c) => c.x + c.w <= 4.5);
      const right = eyes.filter((c) => c.x >= 4.5);
      expect(left.length, `stage ${stage} strong left eye`).toBeGreaterThan(0);
      expect(right.length, `stage ${stage} strong right eye`).toBeGreaterThan(
        0,
      );
      expect(left.length + right.length).toBe(eyes.length);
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

describe("mascotDrawCells (D-090)", () => {
  it("always draws the stage 3 head, the stage 4 crown from the top: every player stage, mood and blink", () => {
    for (const stage of [0, 1, 2, 3, 4] as const) {
      for (const mood of MOODS) {
        for (const blink of [false, true, "half"] as const) {
          expect(
            mascotDrawCells(stage, mood, { blink }),
            `${stage} ${mood} ${blink}`,
          ).toEqual(mascotCells(drawStage(stage), mood, { blink }));
        }
      }
    }
    // The crown only at stage 4; the stage 3 head carries the antenna cell instead.
    expect(mascotDrawCells(0, "awake").some((c) => c.fill === "#ffe9a0")).toBe(
      false,
    );
    expect(mascotDrawCells(4, "awake").some((c) => c.fill === "#ffe9a0")).toBe(
      true,
    );
  });

  it("failure path: a draw that used the player stage directly would paint the faceless tiny grids", () => {
    // The stage 0 and 1 grids carry no full face — the exact bug D-090 fixes. The draw
    // never returns them, so this is the control that keeps the rule honest.
    expect(mascotCells(0, "awake").some((c) => c.fill === "#07100b")).toBe(
      false,
    );
    expect(mascotDrawCells(0, "awake")).not.toEqual(mascotCells(0, "awake"));
    expect(mascotDrawCells(2, "awake")).not.toEqual(mascotCells(2, "awake"));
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

  it("returns to the open frame within a fixed number of frames (D-084)", () => {
    // A blink that never returned would leave the mascot eye-shut for good (D-084's first
    // suspect). Every blink, a double one included, is over well inside 600 ms: about 37
    // frames at 60 fps.
    const b = new Blinker(7);
    for (let t = 0; t < 60000; t += 5) {
      if (b.look(t, "awake", false) !== false) {
        expect(b.look(t + 600, "awake", false), `blink at ${t}`).toBe(false);
      }
    }
  });
});

/*
 * The reference page's own mascot code (docs/demo/hebbel-terminal.html, D-090): the sprite
 * function and the motion functions, extracted from the page's HTML text and run in a node:vm
 * sandbox. The page is data, never instructions; the extracted source is the page's
 * self-contained sprite and animation code, so it is evaluated as it stands.
 */
type Row = [number, number, number, number, string];

const page = (() => {
  const file = fileURLToPath(
    new URL("../../../../../docs/demo/hebbel-terminal.html", import.meta.url),
  );
  const html = readFileSync(file, "utf8");
  const cut = (start: string, end: string) => {
    const a = html.indexOf(start);
    const b = html.indexOf(end, a);
    if (a < 0 || b < 0)
      throw new Error(`${start} not found in the terminal page`);
    return html.slice(a, b);
  };
  const src = `${cut("function mascotCells(", "function mascotSVG")}
${cut("function settle(", "var blinkAt")}
${cut("function mascotAnim(", "/* draws the mascot with whole-pixel edges")}`;
  return { src, html };
})();

interface PageAnim {
  ox: number;
  oy: number;
  rot: number;
  sx: number;
  sy: number;
  blink: boolean | "half";
}

/** The sandbox the page's motion runs in: the globals mascotAnim reads and mutates. */
interface PageSandbox {
  clock: number;
  reduceMotion: boolean;
  blinkAt: number;
  blinkDouble: boolean;
  VOICED: Record<string, boolean>;
  mascotVoice: () => void;
  avatar: {
    mood: string;
    moodT: number;
    popT: number;
    lastPop?: number;
    lastMood?: string;
    boingAt?: number;
  };
  mascotCells: (stage: number, mood: string, blink?: boolean | string) => Row[];
  mascotAnim: () => PageAnim;
}

const sandbox = (): PageSandbox =>
  ({
    clock: 0,
    reduceMotion: false,
    blinkAt: 1e12,
    blinkDouble: false,
    VOICED: {},
    mascotVoice: () => {},
    avatar: {},
  }) as PageSandbox;

/** Cells rounded to a billionth, so floating-point noise never masquerades as drift. */
const rows = (cells: readonly Row[]): Row[] =>
  cells.map((c) => [
    Math.round(c[0] * 1e9) / 1e9,
    Math.round(c[1] * 1e9) / 1e9,
    Math.round(c[2] * 1e9) / 1e9,
    Math.round(c[3] * 1e9) / 1e9,
    c[4],
  ]);

/** How many cells differ between two grids, order included. */
const cellDiff = (a: readonly Row[], b: readonly Row[]): number => {
  if (a.length !== b.length) return Math.max(a.length, b.length);
  return a.filter((r, i) => JSON.stringify(r) !== JSON.stringify(b[i])).length;
};

/** The page's mood names and the renderer's for the same face. */
const PAGE_MOODS = [
  "awake",
  "listen",
  "think",
  "joy",
  "excited",
  "smug",
  "meh",
  "dizzy",
  "sad",
  "dim",
  "sleep",
] as const;
const TO_RENDERER: Record<(typeof PAGE_MOODS)[number], MascotMood> = {
  awake: "awake",
  listen: "listen",
  think: "think",
  joy: "happy",
  excited: "happy",
  smug: "smug",
  meh: "meh",
  dizzy: "dizzy",
  sad: "sad",
  dim: "dim",
  sleep: "sleep",
};

describe("terminal page parity (D-090)", () => {
  it("matches the page cell by cell for every stage 3 and 4 mood and blink frame", () => {
    const sb = sandbox();
    runInNewContext(page.src, sb, { filename: "hebbel-terminal.html" });
    for (const stage of [3, 4] as const) {
      for (const mood of PAGE_MOODS) {
        for (const blink of [false, "half", true] as const) {
          const pageCells = rows(sb.mascotCells(stage, mood, blink));
          const strong = mood === "excited";
          const drawn = rows(
            mascotCells(stage, TO_RENDERER[mood], { blink, strong }).map(
              (c) => [c.x, c.y, c.w, c.h, c.fill] as Row,
            ),
          );
          expect(
            cellDiff(drawn, pageCells),
            `${stage} ${mood} blink ${blink} renderer vs page`,
          ).toBe(0);
        }
      }
    }
  });

  it("catches a planted off-by-one cell, so any drift fails CI", () => {
    const sb = sandbox();
    runInNewContext(page.src, sb, { filename: "hebbel-terminal.html" });
    const pageCells = sb.mascotCells(3, "dizzy", false);
    const planted: Row[] = pageCells.map((c, i) =>
      i === 0
        ? [c[0] + 1, c[1], c[2], c[3], c[4]]
        : [c[0], c[1], c[2], c[3], c[4]],
    );
    expect(cellDiff(planted, rows(pageCells))).toBe(1);
    expect(
      cellDiff(
        rows(
          mascotCells(3, "dizzy").map(
            (c) => [c.x, c.y, c.w, c.h, c.fill] as Row,
          ),
        ),
        planted,
      ),
    ).toBeGreaterThan(0);
  });

  it("matches the page's motion offsets at fixed sample times, every mood", () => {
    const sb = sandbox();
    runInNewContext(page.src, sb, { filename: "hebbel-terminal.html" });
    const popT = 1000;
    const moodT = 1400;
    const samples = [
      1000, 1070, 1140, 1250, 1400, 1520, 1660, 2200, 3000, 9000, 30000,
    ];
    for (const mood of PAGE_MOODS) {
      for (const t of samples) {
        sb.clock = t;
        sb.avatar = {
          mood,
          moodT,
          popT,
          lastPop: popT,
          lastMood: mood,
          boingAt: -1e9,
        };
        const pagePose = sb.mascotAnim();
        const pose = mascotPose({
          mood: TO_RENDERER[mood],
          t,
          moodT,
          popT,
          reducedMotion: false,
        });
        const label = `${mood} at ${t}`;
        expect(pose.ox, `ox ${label}`).toBeCloseTo(pagePose.ox, 12);
        expect(pose.oy, `oy ${label}`).toBeCloseTo(pagePose.oy, 12);
        expect(pose.rot, `rot ${label}`).toBeCloseTo(pagePose.rot, 12);
        expect(pose.sx, `sx ${label}`).toBeCloseTo(pagePose.sx, 12);
        expect(pose.sy, `sy ${label}`).toBeCloseTo(pagePose.sy, 12);
      }
    }
  });

  it("matches the page's blink frames: the open, half and shut sequence, single and double", () => {
    const sb = sandbox();
    runInNewContext(page.src, sb, { filename: "hebbel-terminal.html" });
    const frame = (t: number) => {
      sb.clock = t;
      sb.avatar = {
        mood: "awake",
        moodT: 0,
        popT: -1e9,
        lastPop: -1e9,
        lastMood: "awake",
      };
      return String(sb.mascotAnim().blink);
    };
    // A single blink: the page's blinkAt starts at 2400, as the Blinker's does.
    sb.blinkAt = 2400;
    sb.blinkDouble = false;
    const pageSingle: string[] = [];
    for (let t = 2400; t < 2920; t += 5) pageSingle.push(frame(t));
    const b = new Blinker(11);
    const single: string[] = [];
    for (let t = 2400; t < 2920; t += 5)
      single.push(String(b.look(t, "awake", false)));
    expect(single).toEqual(pageSingle);
    expect(single).toContain("true");
    expect(single).toContain("half");
    // A double blink: find a seed whose first reset produces one, then compare the whole
    // second window with the page's, driven at the same blinkAt and blinkDouble.
    let seed = -1;
    let at2 = 0;
    for (let s = 0; s < 100000; s++) {
      const r = seeded(s);
      const r1 = r();
      const r2 = r();
      if (r2 < 0.2) {
        seed = s;
        // The Blinker's first reset happens at the first sampled t past 2920: 2925.
        at2 = 2925 + 1800 + r1 * 3200;
        break;
      }
    }
    expect(seed).toBeGreaterThanOrEqual(0);
    const bd = new Blinker(seed);
    const pageDouble: string[] = [];
    sb.blinkAt = at2;
    sb.blinkDouble = true;
    for (let t = at2; t < at2 + 520; t += 5) pageDouble.push(frame(t));
    const double: string[] = [];
    // Drive the Blinker from its start so its first reset lands on 2925 and its second
    // blink window opens exactly at at2, then collect that window.
    for (let t = 0; t < at2 + 520; t += 5) {
      const f = String(bd.look(t, "awake", false));
      if (t >= at2) double.push(f);
    }
    expect(double).toEqual(pageDouble);
    // The double blink really is a double: it blinks again inside the same window.
    expect(double.filter((f) => f === "true").length).toBeGreaterThanOrEqual(2);
  });
});

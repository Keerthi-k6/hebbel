import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mascotCells as rendererCells } from "@hebbel/renderer-canvas";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  MASCOT_MOODS,
  Mascot,
  type MascotMood,
  type MascotStage,
  mascotCells,
  mascotDrawCells,
  TITLE_MASCOT_STAGE,
  tinyFaceCells,
  titleMascotCells,
} from "./Mascot";
import { ResultCard } from "./ResultCard";

const key = (stage: MascotStage, mood: MascotMood) =>
  JSON.stringify(mascotCells(stage, mood));

describe("mascot faces", () => {
  it("draws a different face for every mood where the page draws faces (stages 2 to 4)", () => {
    // The page's stages 0 and 1 draw no face yet, so moods that share its palette share a
    // picture there by design (D-073).
    for (const stage of [2, 3, 4] as const) {
      const seen = new Set(MASCOT_MOODS.map((m) => key(stage, m)));
      expect(seen.size).toBe(MASCOT_MOODS.length);
    }
  });
  it("follows the page's early grids: a single cell, then a 3 by 3 head with eye bars", () => {
    for (const mood of MASCOT_MOODS) {
      const zero = mascotCells(0, mood);
      expect(zero.length, `stage 0 ${mood}`).toBe(1);
      const one = mascotCells(1, mood);
      // The 3 by 3 head plus the page's two eye bars, and no mouth yet.
      expect(one.length, `stage 1 ${mood}`).toBe(11);
      expect(
        one.some((c) => c[4] === "#07100b" && c[1] > 4.8),
        `stage 1 ${mood} mouth`,
      ).toBe(false);
    }
  });
  it("blinks: a shut or half blink changes the eyes", () => {
    const open = JSON.stringify(mascotCells(3, "idle"));
    expect(JSON.stringify(mascotCells(3, "idle", "shut"))).not.toBe(open);
    expect(JSON.stringify(mascotCells(3, "meh", "half"))).not.toBe(
      JSON.stringify(mascotCells(3, "meh", "shut")),
    );
  });
  it("falls back to the idle face for a mood it does not know", () => {
    expect(key(3, "nonsense" as MascotMood)).toBe(key(3, "idle"));
  });
  it("marks the mood so the CSS can animate it, and hides it from screen readers", () => {
    const html = render(<Mascot stage={3} mood="dizzy" />);
    expect(html).toContain('data-mood="dizzy"');
    expect(html).toContain('class="hb-mascot"');
    expect(html).toContain('aria-hidden="true"');
  });
  it("is at least 56 CSS px by default at every stage, so the face reads on the card (D-059b finding 3, D-064)", () => {
    // The sheet layout only sizes the svg up from here (.hb-reveal .hb-mascot clamps it
    // to 64 to 96 px), so the attribute is the floor, not the drawn size.
    for (const stage of [0, 1, 2, 3, 4] as const) {
      const html = render(<Mascot stage={stage} mood="idle" />);
      const size = Number(/width="(\d+)"/.exec(html)?.[1]);
      expect(size, `stage ${stage}`).toBeGreaterThanOrEqual(56);
      expect(html).toContain(`height="${size}"`);
    }
  });
  it("scales the cell, not the grid: the viewBox is tight around the sprite's own cells", () => {
    // The page grids shrink with the stage, so the svg frames the lit cells and the drawn
    // mascot keeps its size at every stage (D-064, D-073). The tiny face sits inside the body
    // the grid already fills, so it never widens the frame.
    expect(render(<Mascot stage={0} mood="idle" />)).toContain(
      'viewBox="4 4 1 1"',
    );
    expect(render(<Mascot stage={1} mood="idle" />)).toContain(
      'viewBox="3 3 3 3"',
    );
    expect(render(<Mascot stage={2} mood="idle" />)).toContain(
      'viewBox="2 2 5 5"',
    );
    expect(render(<Mascot stage={3} mood="idle" />)).toContain(
      'viewBox="1 0 7 8"',
    );
  });
  it("shows the excited face for emergent and the plain happy for fine, as the v8 demo maps them", () => {
    const card = (tier: "fine" | "emergent") =>
      render(
        <ResultCard
          result={{ kind: "scored", tier, display: "example" }}
          mascotStage={3}
        />,
      );
    expect(card("emergent")).toContain('data-strong="true"');
    expect(card("fine")).not.toContain("data-strong");
    // And the excited grid is the strong happy, visibly apart from the plain happy.
    expect(mascotCells(3, "happy", undefined, true)).not.toEqual(
      mascotCells(3, "happy", undefined, false),
    );
  });
});

describe("card draw face at the tiny stages (D-085)", () => {
  const DARK = "#07100b";

  it("draws two separate dark eyes and a mouth at stages 0 and 1, every mood and blink", () => {
    for (const stage of [0, 1] as const) {
      for (const mood of MASCOT_MOODS) {
        for (const blink of [undefined, "half", "shut"] as const) {
          const dark = mascotDrawCells(stage, mood, blink).filter(
            (c) => c[4] === DARK,
          );
          if (stage === 0) {
            // Inside the single body cell: two eyes above the mouth line, with a gap.
            const eyes = dark.filter((c) => c[1] + c[3] / 2 < 4.55);
            const mouth = dark.filter((c) => c[1] + c[3] / 2 >= 4.55);
            expect(eyes.length, `stage 0 ${mood} ${blink} eyes`).toBe(2);
            expect(mouth.length, `stage 0 ${mood} ${blink} mouth`).toBe(1);
            expect(
              (eyes[0]?.[0] ?? 0) + (eyes[0]?.[2] ?? 0),
              `stage 0 ${mood} ${blink} eye gap`,
            ).toBeLessThanOrEqual(eyes[1]?.[0] ?? 0);
          } else {
            // The page's two eye bars, the mood's eyes laid over them, and the mouth the
            // grid leaves out (D-089 item 5).
            const mouth = dark.filter((c) => c[1] > 4.7);
            expect(mouth.length, `stage 1 ${mood} ${blink} mouth`).toBe(1);
            const shut = mood === "sleep" || mood === "dim" || blink === "shut";
            if (shut) {
              // Shut eyes are the page's bars alone.
              expect(dark.length, `stage 1 ${mood} ${blink}`).toBe(3);
            } else {
              // Awake: the mood's eyes reach above the bars' top edge (y 4.4), so the face
              // never reads as the thick shut-eye bars.
              expect(dark.length, `stage 1 ${mood} ${blink}`).toBe(5);
              expect(
                dark.some((c) => c[1] < 4.4),
                `stage 1 ${mood} ${blink} open eyes`,
              ).toBe(true);
            }
          }
        }
      }
    }
  });

  it("shuts the tiny eyes for a blink, asleep and dim, half-open mid-blink", () => {
    const open = tinyFaceCells(0, "idle");
    const shut = tinyFaceCells(0, "idle", "shut");
    const half = tinyFaceCells(0, "idle", "half");
    expect(JSON.stringify(shut)).not.toBe(JSON.stringify(open));
    expect(JSON.stringify(tinyFaceCells(0, "sleep"))).not.toBe(
      JSON.stringify(open),
    );
    expect(JSON.stringify(tinyFaceCells(0, "dim"))).not.toBe(
      JSON.stringify(open),
    );
    expect(half[0]?.[3] ?? 0).toBeLessThan(open[0]?.[3] ?? 0);
    expect(half[0]?.[3] ?? 0).toBeGreaterThan(shut[0]?.[3] ?? 0);
  });

  it("carries the mood's eyes at the tiny stages: half for meh and smug, open otherwise (D-089 item 5)", () => {
    // The face cells only: the body palette already differs per mood.
    const face = (stage: 0 | 1, mood: MascotMood) =>
      JSON.stringify(
        mascotDrawCells(stage, mood).filter((c) => c[4] === "#07100b"),
      );
    for (const stage of [0, 1] as const) {
      // The awake open-eyed moods share the open tiny face; meh and smug the half one.
      for (const m of [
        "listening",
        "thinking",
        "happy",
        "sad",
        "dizzy",
      ] as const) {
        expect(face(stage, m), `stage ${stage} ${m}`).toBe(face(stage, "idle"));
      }
      expect(face(stage, "smug")).toBe(face(stage, "meh"));
      expect(face(stage, "meh")).not.toBe(face(stage, "idle"));
      // An awake mood is never drawn with the shut-eye face at the result.
      expect(face(stage, "happy")).not.toBe(face(stage, "sleep"));
      expect(face(stage, "happy")).not.toBe(face(stage, "dim"));
    }
  });

  it("is the page's exact grid from stage 2 on, where the page draws a face", () => {
    for (const stage of [2, 3, 4] as const) {
      for (const mood of MASCOT_MOODS) {
        for (const blink of [undefined, "half", "shut"] as const) {
          for (const strong of [true, false]) {
            expect(
              mascotDrawCells(stage, mood, blink, strong),
              `${stage} ${mood} ${blink} ${strong}`,
            ).toEqual(mascotCells(stage, mood, blink, strong));
          }
        }
      }
    }
  });

  it("failure path: the bare page grid carries no face, so the draw layer carries it", () => {
    // Reverting the draw to the bare grid leaves the stage 0 sprite without a single dark
    // cell, the stage 1 sprite without a mouth, and the stage 1 bars reading as shut eyes
    // (no cell above their top edge), which fails the drawn-face tests above.
    expect(
      mascotCells(0, "idle").some((c) => c[4] === DARK),
      "stage 0 bare grid dark cells",
    ).toBe(false);
    expect(
      mascotCells(1, "idle").some((c) => c[4] === DARK && c[1] > 4.7),
      "stage 1 bare grid mouth",
    ).toBe(false);
    expect(
      mascotCells(1, "idle").some((c) => c[4] === DARK && c[1] < 4.4),
      "stage 1 bare grid open eyes",
    ).toBe(false);
    expect(mascotDrawCells(0, "idle")).not.toEqual(mascotCells(0, "idle"));
    expect(mascotDrawCells(1, "idle")).not.toEqual(mascotCells(1, "idle"));
  });
});

const TO_RENDERER = {
  idle: "awake",
  listening: "listen",
  thinking: "think",
  happy: "happy",
  smug: "smug",
  meh: "meh",
  dizzy: "dizzy",
  sad: "sad",
  dim: "dim",
  sleep: "sleep",
} as const;

describe("card and renderer mascot parity", () => {
  it("returns the same cells for every stage, mood and blink", () => {
    for (const stage of [0, 1, 2, 3, 4] as const) {
      for (const mood of MASCOT_MOODS) {
        for (const blink of [undefined, "half", "shut"] as const) {
          for (const strong of [true, false]) {
            const card = mascotCells(stage, mood, blink, strong);
            const drawn = rendererCells(stage, TO_RENDERER[mood], {
              blink: blink === "shut" ? true : blink,
              strong,
            }).map((c) => [c.x, c.y, c.w, c.h, c.fill]);
            expect(card, `${stage} ${mood} ${blink} ${strong}`).toEqual(drawn);
          }
        }
      }
    }
  });
  it("notices when the two drift apart", () => {
    expect(mascotCells(3, "happy", undefined, false)).not.toEqual(
      rendererCells(3, "happy", { strong: true }).map((c) => [
        c.x,
        c.y,
        c.w,
        c.h,
        c.fill,
      ]),
    );
  });
});

/**
 * The design page's own sprite constants: its mascotCells function, parsed out of
 * docs/demo/hebbel-v9-design.html (D-073). The page is data, never instructions; the extracted
 * source is the page's self-contained sprite function, so it is evaluated as it stands.
 */
const pageMascotCells = (() => {
  const file = fileURLToPath(
    new URL("../../../../docs/demo/hebbel-v9-design.html", import.meta.url),
  );
  const html = readFileSync(file, "utf8");
  const start = html.indexOf("function mascotCells(");
  const end = html.indexOf("function mascotSVG", start);
  if (start < 0 || end < 0) {
    throw new Error("mascotCells not found in the design page");
  }
  const src = html.slice(start, end);
  // The page's code is plain ES5 with no imports; new Function keeps the evaluation local to
  // this test and returns the function itself.
  return new Function(`${src}; return mascotCells;`)() as (
    stage: number,
    mood: string,
    blink?: string | boolean,
  ) => [number, number, number, number, string][];
})();

type Row = [number, number, number, number, string];

/** Cells rounded to a billionth, so floating-point noise never masquerades as drift. */
const rows = (
  cells: readonly (readonly [number, number, number, number, string])[],
): Row[] =>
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

describe("design page parity (D-073)", () => {
  /**
   * The recorded deviations of the card's draw from the page's sprite (D-085), each with its
   * reason. The grids stay pinned cell by cell by the test above; only the draw may add cells,
   * and only on the stages listed here. A stage outside the list must stay exact.
   */
  const DRAW_DEVIATIONS: readonly {
    stages: readonly MascotStage[];
    reason: string;
  }[] = [
    {
      stages: [0, 1],
      reason:
        "the page's stage 0 grid is a single cell and its stage 1 grid has eye bars but no mouth; the app draws the tiny face over them per D-085, D-048 and D-059b: a face at every stage, and since D-089 item 5 the stage 1 draw lays the mood's eyes over the bars, which otherwise read as thick shut eyes on the result card",
    },
  ];

  const TO_PAGE = {
    idle: "awake",
    listening: "listen",
    thinking: "think",
    happy: "joy",
    smug: "smug",
    meh: "meh",
    dizzy: "dizzy",
    sad: "sad",
    dim: "dim",
    sleep: "sleep",
  } as const;

  it("matches the page cell by cell for every stage, mood, blink and strength", () => {
    for (const stage of [0, 1, 2, 3, 4] as const) {
      for (const mood of MASCOT_MOODS) {
        for (const blink of [undefined, "half", "shut"] as const) {
          for (const strong of [false, true]) {
            const page = rows(
              pageMascotCells(
                stage,
                strong && mood === "happy" ? "excited" : TO_PAGE[mood],
                blink,
              ),
            );
            const card = rows(mascotCells(stage, mood, blink, strong));
            const drawn = rows(
              rendererCells(stage, TO_RENDERER[mood], {
                blink: blink === "shut" ? true : blink,
                strong,
              }).map((c) => [c.x, c.y, c.w, c.h, c.fill] as const),
            );
            expect(
              cellDiff(card, page),
              `${stage} ${mood} ${blink} ${strong} card vs page`,
            ).toBe(0);
            expect(
              cellDiff(drawn, page),
              `${stage} ${mood} ${blink} ${strong} renderer vs page`,
            ).toBe(0);
          }
        }
      }
    }
  });

  it("draws the page's grid plus only the recorded tiny-face deviation (D-085)", () => {
    for (const stage of [0, 1, 2, 3, 4] as const) {
      const allowed = DRAW_DEVIATIONS.some((d) => d.stages.includes(stage));
      for (const mood of MASCOT_MOODS) {
        for (const blink of [undefined, "half", "shut"] as const) {
          for (const strong of [false, true]) {
            const page = rows(
              pageMascotCells(
                stage,
                strong && mood === "happy" ? "excited" : TO_PAGE[mood],
                blink,
              ),
            );
            const drawn = rows(mascotDrawCells(stage, mood, blink, strong));
            if (allowed) {
              // The deviation is additive only: the page's grid is still in there exactly,
              // and the extra cells are the tiny face and nothing else.
              const face = rows(tinyFaceCells(stage as 0 | 1, mood, blink));
              expect(drawn.length, `${stage} ${mood} ${blink} ${strong}`).toBe(
                page.length + face.length,
              );
              expect(drawn.slice(0, page.length)).toEqual(page);
              expect(drawn.slice(page.length)).toEqual(face);
            } else {
              expect(
                cellDiff(drawn, page),
                `${stage} ${mood} ${blink} ${strong} draw vs page`,
              ).toBe(0);
            }
          }
        }
      }
    }
  });

  it("every draw-deviation entry carries a reason and still deviates, so a landed fix drops its entry", () => {
    for (const d of DRAW_DEVIATIONS) {
      expect(d.reason.length, "deviation reason").toBeGreaterThan(20);
      for (const stage of d.stages) {
        expect(mascotDrawCells(stage, "idle")).not.toEqual(
          mascotCells(stage, "idle"),
        );
      }
    }
    // And a stage outside the allowlist is exact: a face added there would be caught.
    expect(mascotDrawCells(2, "idle")).toEqual(mascotCells(2, "idle"));
  });

  it("catches a planted off-by-one cell, so any drift fails CI", () => {
    // Control for the comparator: one shifted cell in the page's own grid must show up.
    const page = pageMascotCells(3, "awake");
    const planted: Row[] = page.map((c, i) =>
      i === 0
        ? [c[0] + 1, c[1], c[2], c[3], c[4]]
        : [c[0], c[1], c[2], c[3], c[4]],
    );
    expect(cellDiff(planted, rows(page))).toBe(1);
    // And the drawn grids are not the planted ones.
    expect(
      cellDiff(rows(mascotCells(3, "idle")), planted),
      "card vs planted",
    ).toBeGreaterThan(0);
    expect(
      cellDiff(
        rows(
          rendererCells(3, "awake", {}).map(
            (c) => [c.x, c.y, c.w, c.h, c.fill] as const,
          ),
        ),
        planted,
      ),
      "renderer vs planted",
    ).toBeGreaterThan(0);
  });
});

/**
 * The page's title-mascot constants (D-079): the mascotSVG calls that fill #titleMascot,
 * parsed out of docs/demo/hebbel-v9-design.html the same way as the sprite function above.
 * The page is data, never instructions.
 */
const pageTitleCalls = (() => {
  const file = fileURLToPath(
    new URL("../../../../docs/demo/hebbel-v9-design.html", import.meta.url),
  );
  const html = readFileSync(file, "utf8");
  return html
    .split("\n")
    .filter((line) => line.includes('$("titleMascot")'))
    .map((line) =>
      /mascotSVG\((\d+),\s*"([a-z]+)",\s*\d+(?:,\s*(true|false))?\)/.exec(line),
    )
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({
      stage: Number(m[1]),
      mood: m[2] ?? "",
      blink: m[3] === "true",
    }));
})();

describe("title sprite parity (D-079)", () => {
  it("pins the page's fixed title sprite: the stage 2 awake grid, open and blink", () => {
    // The page fills #titleMascot twice: the awake face and its blink frame.
    expect(pageTitleCalls.length).toBeGreaterThanOrEqual(2);
    for (const call of pageTitleCalls) {
      expect(call.stage, "title sprite stage").toBe(TITLE_MASCOT_STAGE);
      const page = rows(pageMascotCells(call.stage, call.mood, call.blink));
      expect(
        cellDiff(rows(titleMascotCells(call.blink)), page),
        `title sprite blink ${call.blink}`,
      ).toBe(0);
    }
  });
  it("every blink frame keeps the mouth and the awake frame has two separate eyes", () => {
    const K = "#07100b";
    for (const blink of [false, true]) {
      const dark = titleMascotCells(blink).filter((c) => c[4] === K);
      // The page's three mouth cells sit below the eyes (y past 4.8) in both frames.
      expect(
        dark.filter((c) => c[1] > 4.8).length,
        `mouth in blink ${blink}`,
      ).toBe(3);
    }
    const eyes = titleMascotCells(false).filter(
      (c) => c[4] === K && c[1] === 3,
    );
    expect(eyes.length).toBe(2);
    expect(eyes[0]?.[0], "two separate eye cells").not.toBe(eyes[1]?.[0]);
  });
  it("catches a planted off-by-one cell in the title sprite (failure path)", () => {
    const page = rows(pageMascotCells(2, "awake", true));
    const planted: Row[] = page.map((c, i) =>
      i === 0
        ? [c[0] + 1, c[1], c[2], c[3], c[4]]
        : [c[0], c[1], c[2], c[3], c[4]],
    );
    expect(cellDiff(planted, page)).toBe(1);
    expect(cellDiff(rows(titleMascotCells(true)), planted)).toBeGreaterThan(0);
  });
});

describe("title and play scene share the sprite path (D-084)", () => {
  it("the play scene's grid at the title sprite's stage and mood is the title sprite", () => {
    // The title sprite is the stage 2 awake grid (D-079). The play scene's draw paints the
    // renderer grid builder's cells for the same inputs, so both surfaces render the same
    // sprite; the canvas package pins that its drawn cells equal this grid from stage 2 on,
    // where the page's own grid already carries the face.
    for (const blink of [false, true]) {
      expect(titleMascotCells(blink)).toEqual(
        rendererCells(TITLE_MASCOT_STAGE, "awake", { blink }).map((c) => [
          c.x,
          c.y,
          c.w,
          c.h,
          c.fill,
        ]),
      );
    }
  });
  it("failure path: a title sprite off the play scene's grid fails the check", () => {
    // Control: the comparator is not vacuous — a sprite from another stage drifts.
    expect(titleMascotCells(false)).not.toEqual(
      rendererCells(3 as MascotStage, "awake", {}).map((c) => [
        c.x,
        c.y,
        c.w,
        c.h,
        c.fill,
      ]),
    );
  });
});

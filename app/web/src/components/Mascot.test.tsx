import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import type { TierId } from "@hebbel/contracts";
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
    // mascot keeps its size at every stage (D-064, D-073). Since D-090 every player stage
    // draws the stage 3 head, so every stage frames the same lit cells; the stage 4 crown
    // sits inside them.
    for (const stage of [0, 1, 2, 3, 4] as const) {
      expect(
        render(<Mascot stage={stage} mood="idle" />),
        `stage ${stage}`,
      ).toContain('viewBox="1 0 7 8"');
    }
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

describe("card draw face at every player stage (D-090)", () => {
  const DARK = "#07100b";

  it("draws the stage 3 head at the tiny player stages too: two separate dark eyes and a mouth, every mood and blink", () => {
    for (const stage of [0, 1, 2] as const) {
      for (const mood of MASCOT_MOODS) {
        for (const blink of [undefined, "half", "shut"] as const) {
          const drawn = mascotDrawCells(stage, mood, blink);
          // The draw is the stage 3 head, never the player stage's tiny grid.
          expect(drawn, `${stage} ${mood} ${blink}`).toEqual(
            mascotCells(3, mood, blink),
          );
          const dark = drawn.filter((c) => c[4] === DARK);
          const eyes = dark.filter((c) => c[1] + c[3] / 2 < 4.9);
          const mouth = dark.filter((c) => c[1] + c[3] / 2 >= 4.9);
          expect(
            eyes.length,
            `stage ${stage} ${mood} ${blink} eye marks`,
          ).toBeGreaterThanOrEqual(2);
          // Sleep draws the shut eyes alone: the page gives it no mouth cell.
          if (mood !== "sleep") {
            expect(
              mouth.length,
              `stage ${stage} ${mood} ${blink} mouth marks`,
            ).toBeGreaterThanOrEqual(1);
          }
        }
      }
    }
  });

  it("carries the mood's eyes: never an awake mood with the shut-eye face", () => {
    // The face cells only: the body palette already differs per mood. At the effective
    // stage 3 the page's faces carry their own eyes (spiral for dizzy, arcs for happy,
    // half for meh and smug), so the moods that share the page's eye shape share the face.
    const face = (mood: MascotMood) =>
      JSON.stringify(mascotDrawCells(1, mood).filter((c) => c[4] === DARK));
    for (const m of [
      "idle",
      "listening",
      "thinking",
      "happy",
      "sad",
      "dizzy",
      "meh",
      "smug",
    ] as const) {
      expect(face(m), m).not.toBe(face("sleep"));
      expect(face(m), m).not.toBe(face("dim"));
    }
  });

  it("is the page's exact grid at the effective stage, every player stage, mood and blink", () => {
    for (const stage of [0, 1, 2, 3, 4] as const) {
      const effective = Math.max(stage, 3) as 3 | 4;
      for (const mood of MASCOT_MOODS) {
        for (const blink of [undefined, "half", "shut"] as const) {
          for (const strong of [true, false]) {
            expect(
              mascotDrawCells(stage, mood, blink, strong),
              `${stage} ${mood} ${blink} ${strong}`,
            ).toEqual(mascotCells(effective, mood, blink, strong));
          }
        }
      }
    }
  });

  it("failure path: the bare page grids carry no full face, so a draw that used them would fail", () => {
    // The stage 0 grid has no dark cell at all and the stage 1 grid no mouth: the exact
    // bug D-090 fixes. The draw never returns them.
    expect(
      mascotCells(0, "idle").some((c) => c[4] === DARK),
      "stage 0 bare grid dark cells",
    ).toBe(false);
    expect(
      mascotCells(1, "idle").some((c) => c[4] === DARK && c[1] > 4.7),
      "stage 1 bare grid mouth",
    ).toBe(false);
    expect(mascotDrawCells(0, "idle")).not.toEqual(mascotCells(0, "idle"));
    expect(mascotDrawCells(1, "idle")).not.toEqual(mascotCells(1, "idle"));
    expect(mascotDrawCells(2, "idle")).not.toEqual(mascotCells(2, "idle"));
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
 * The reference page's own sprite function (docs/demo/hebbel-terminal.html, mascotCells,
 * D-090), extracted from the page's HTML text and run in a node:vm sandbox. The page is data,
 * never instructions; the extracted source is the page's self-contained sprite function, so it
 * is evaluated as it stands.
 */
const pageMascotCells = (() => {
  const file = fileURLToPath(
    new URL("../../../../docs/demo/hebbel-terminal.html", import.meta.url),
  );
  const html = readFileSync(file, "utf8");
  const start = html.indexOf("function mascotCells(");
  const end = html.indexOf("function mascotSVG", start);
  if (start < 0 || end < 0) {
    throw new Error("mascotCells not found in the terminal page");
  }
  // vm.runInNewContext returns the script's completion value, so the trailing expression
  // hands the page's function over without a wrapper function.
  return runInNewContext(
    `${html.slice(start, end)}; mascotCells`,
    {},
    { filename: "hebbel-terminal.html" },
  ) as (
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

describe("terminal page parity (D-090)", () => {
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

  it("matches the page cell by cell for every stage 3 and 4 mood, blink frame and strength, card and renderer", () => {
    for (const stage of [3, 4] as const) {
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

  it("the draw is the page's grid at the effective stage, with no recorded deviation", () => {
    // D-090: the draw never paints the stage 0, 1 and 2 grids, so there is no tiny-face
    // deviation any more; every player stage draws the page's own stage 3 or 4 grid exactly.
    for (const stage of [0, 1, 2, 3, 4] as const) {
      const effective = Math.max(stage, 3) as 3 | 4;
      for (const mood of MASCOT_MOODS) {
        for (const blink of [undefined, "half", "shut"] as const) {
          for (const strong of [false, true]) {
            const page = rows(
              pageMascotCells(
                effective,
                strong && mood === "happy" ? "excited" : TO_PAGE[mood],
                blink,
              ),
            );
            const drawn = rows(mascotDrawCells(stage, mood, blink, strong));
            expect(
              cellDiff(drawn, page),
              `${stage} ${mood} ${blink} ${strong} draw vs page`,
            ).toBe(0);
          }
        }
      }
    }
  });

  // The page's TIERS.mood (T:608-614) per result card; the lost card uses dim, as the
  // page's lost card does.
  const TIER_FACE: Record<string, string> = {
    hall: "dizzy",
    slop: "meh",
    baseline: "meh",
    fine: "joy",
    emergent: "excited",
    frontier: "smug",
    lost: "dim",
  };

  /** The mascot svg's rect cells as the card really paints them. */
  const paintedCells = (html: string): Row[] =>
    [
      ...html
        .slice(html.indexOf('class="hb-mascot"'), html.indexOf("</svg>"))
        .matchAll(
          /<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)" fill="([^"]+)"/g,
        ),
    ].map(
      (m) =>
        [
          Number(m[1]),
          Number(m[2]),
          Number(m[3]),
          Number(m[4]),
          m[5] ?? "",
        ] as Row,
    );

  for (const [tier, pageMood] of Object.entries(TIER_FACE)) {
    it(`draws the ${tier} card face the page draws: the painted eye and mouth cells equal the page's`, () => {
      // A brand new player sits at stage 0: the card still draws the stage 3 head (D-090).
      const html = render(
        <ResultCard
          result={
            tier === "lost"
              ? { kind: "lost" }
              : { kind: "scored", tier: tier as TierId, display: "x" }
          }
          mascotStage={0}
        />,
      );
      const dark = paintedCells(html).filter((c) => c[4] === "#07100b");
      const pageDark = rows(pageMascotCells(3, pageMood, undefined)).filter(
        (c) => c[4] === "#07100b",
      );
      expect(dark, `${tier} painted eye and mouth cells`).toEqual(pageDark);
    });
  }

  it("catches a planted off-by-one cell, so any drift fails CI", () => {
    // Control for the comparator: one shifted cell in the page's own grid must show up.
    const page = pageMascotCells(3, "dizzy");
    const planted: Row[] = page.map((c, i) =>
      i === 0
        ? [c[0] + 1, c[1], c[2], c[3], c[4]]
        : [c[0], c[1], c[2], c[3], c[4]],
    );
    expect(cellDiff(planted, rows(page))).toBe(1);
    // And the drawn grids are not the planted ones.
    expect(
      cellDiff(rows(mascotCells(3, "dizzy")), planted),
      "card vs planted",
    ).toBeGreaterThan(0);
    expect(
      cellDiff(
        rows(
          rendererCells(3, "dizzy", {}).map(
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
 * The design page's title-mascot calls (D-079): the mascotSVG calls that fill #titleMascot,
 * parsed out of docs/demo/hebbel-v9-design.html. The page is data, never instructions. They
 * are kept as the record of what the design page does; D-090 replaces the rule.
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

describe("title sprite (D-090)", () => {
  it("records the design page's stage 2 title sprite it replaces", () => {
    // The design page fills #titleMascot twice: the awake face and its blink frame, both
    // at stage 2. D-090 replaces that rule: the stage 0, 1 and 2 grids are never drawn.
    expect(pageTitleCalls.length).toBeGreaterThanOrEqual(2);
    for (const call of pageTitleCalls) {
      expect(call.stage, "design page title sprite stage").toBe(2);
      expect(call.mood).toBe("awake");
    }
    expect(TITLE_MASCOT_STAGE).not.toBe(2);
  });
  it("is the page's stage 3 awake head at every blink frame", () => {
    for (const blink of [false, true]) {
      const page = rows(pageMascotCells(3, "awake", blink));
      expect(
        cellDiff(rows(titleMascotCells(blink)), page),
        `title sprite blink ${blink}`,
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
    const page = rows(pageMascotCells(3, "awake", true));
    const planted: Row[] = page.map((c, i) =>
      i === 0
        ? [c[0] + 1, c[1], c[2], c[3], c[4]]
        : [c[0], c[1], c[2], c[3], c[4]],
    );
    expect(cellDiff(planted, page)).toBe(1);
    expect(cellDiff(rows(titleMascotCells(true)), planted)).toBeGreaterThan(0);
  });
});

describe("title and play scene share the sprite path (D-090)", () => {
  it("the play scene's grid at the title sprite's stage and mood is the title sprite", () => {
    // The title sprite is the stage 3 awake head (D-090). The play scene's draw paints the
    // renderer grid builder's cells for the same inputs, so both surfaces render the same
    // sprite.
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
    // Control: the comparator is not vacuous — the stage 4 crown drifts.
    expect(titleMascotCells(false)).not.toEqual(
      rendererCells(4 as MascotStage, "awake", {}).map((c) => [
        c.x,
        c.y,
        c.w,
        c.h,
        c.fill,
      ]),
    );
  });
});

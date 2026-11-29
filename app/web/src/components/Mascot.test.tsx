import { mascotCells as rendererCells } from "@hebbel/renderer-canvas";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  MASCOT_MOODS,
  Mascot,
  type MascotMood,
  type MascotStage,
  mascotCells,
} from "./Mascot";
import { ResultCard } from "./ResultCard";

const key = (stage: MascotStage, mood: MascotMood) =>
  JSON.stringify(mascotCells(stage, mood));

describe("mascot faces", () => {
  it("draws a different face for every mood at the larger stages", () => {
    for (const stage of [2, 3, 4] as const) {
      const seen = new Set(MASCOT_MOODS.map((m) => key(stage, m)));
      expect(seen.size).toBe(MASCOT_MOODS.length);
    }
  });
  it("draws a face at every stage, including the new player's stage 0", () => {
    for (const stage of [0, 1, 2, 3, 4] as const) {
      const seen = new Set(MASCOT_MOODS.map((m) => key(stage, m)));
      expect(seen.size).toBe(MASCOT_MOODS.length);
    }
    expect(mascotCells(0, "idle").length).toBeGreaterThan(1);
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
  it("draws a head of at least 5 by 5 cells with two separated eyes at stage 0 (D-064)", () => {
    const cells = mascotCells(0, "idle");
    // Cells are [x, y, w, h, fill]; the head spans the cells' extent.
    const x0 = Math.min(...cells.map((c) => c[0]));
    const x1 = Math.max(...cells.map((c) => c[0] + c[2]));
    const y0 = Math.min(...cells.map((c) => c[1]));
    const y1 = Math.max(...cells.map((c) => c[1] + c[3]));
    expect(x1 - x0, "head width").toBeGreaterThanOrEqual(5);
    expect(y1 - y0, "head height").toBeGreaterThanOrEqual(5);
    const dark = cells.filter(
      (c) => c[4] === "#07100b" && c[1] + c[3] / 2 < 4.5,
    );
    expect(
      dark.some((c) => c[0] + c[2] <= 4.5),
      "left eye",
    ).toBe(true);
    expect(
      dark.some((c) => c[0] >= 4.5),
      "right eye",
    ).toBe(true);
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

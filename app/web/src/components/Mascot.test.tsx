import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  MASCOT_MOODS,
  Mascot,
  type MascotMood,
  type MascotStage,
  mascotCells,
} from "./Mascot";

const key = (stage: MascotStage, mood: MascotMood) =>
  JSON.stringify(mascotCells(stage, mood));

describe("mascot faces", () => {
  it("draws a different face for every mood at the larger stages", () => {
    for (const stage of [2, 3, 4] as const) {
      const seen = new Set(MASCOT_MOODS.map((m) => key(stage, m)));
      expect(seen.size).toBe(MASCOT_MOODS.length);
    }
  });
  it("draws one dot at stage 0 and a plain face at stage 1 for any mood", () => {
    expect(mascotCells(0, "happy")).toHaveLength(1);
    expect(key(1, "idle")).toBe(key(1, "meh"));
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
});

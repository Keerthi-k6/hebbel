import type { MascotMood } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { mascotCells } from "./mascot";

const moods: MascotMood[] = ["awake", "meh", "sad", "sleep", "happy"];

describe("mascotCells", () => {
  it("is a single cell at stage 0", () => {
    expect(mascotCells(0, "awake")).toHaveLength(1);
  });

  it("draws every stage and mood inside the 9 by 9 grid", () => {
    for (const stage of [0, 1, 2, 3, 4] as const) {
      for (const mood of moods) {
        const cells = mascotCells(stage, mood);
        expect(cells.length).toBeGreaterThan(0);
        for (const c of cells) {
          expect(c.x).toBeGreaterThanOrEqual(0);
          expect(c.y).toBeGreaterThanOrEqual(0);
          expect(c.x + c.w).toBeLessThanOrEqual(9);
          expect(c.y + c.h).toBeLessThanOrEqual(9);
        }
      }
    }
  });

  it("changes the picture with the mood", () => {
    const key = (m: MascotMood) => JSON.stringify(mascotCells(4, m));
    expect(new Set(moods.map(key)).size).toBe(moods.length);
  });

  it("gives the frontier stage a crown and a tear when sad", () => {
    expect(mascotCells(4, "awake").some((c) => c.fill === "#ffe9a0")).toBe(
      true,
    );
    expect(mascotCells(3, "sad").some((c) => c.fill === "#4de2ff")).toBe(true);
    expect(mascotCells(3, "awake").some((c) => c.fill === "#4de2ff")).toBe(
      false,
    );
  });
});

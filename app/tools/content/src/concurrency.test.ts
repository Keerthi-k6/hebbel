import { describe, expect, it } from "vitest";
import { draftConcurrency, mapWithLimit } from "./generate.ts";

describe("draftConcurrency (D-124)", () => {
  it("is 1 unless the variable asks for more", () => {
    expect(draftConcurrency({})).toBe(1);
    expect(draftConcurrency({ HEBBEL_CONCURRENCY: "1" })).toBe(1);
  });

  it("reads a number and caps it at the seven prompts", () => {
    expect(draftConcurrency({ HEBBEL_CONCURRENCY: "4" })).toBe(4);
    expect(draftConcurrency({ HEBBEL_CONCURRENCY: "99" })).toBe(7);
  });

  it("falls back to 1 on junk or a non-positive value", () => {
    expect(draftConcurrency({ HEBBEL_CONCURRENCY: "lots" })).toBe(1);
    expect(draftConcurrency({ HEBBEL_CONCURRENCY: "-3" })).toBe(1);
    expect(draftConcurrency({ HEBBEL_CONCURRENCY: "0" })).toBe(1);
  });
});

describe("mapWithLimit (D-124)", () => {
  it("keeps the input order and never exceeds the limit", async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapWithLimit([5, 1, 4, 2, 3], 2, async (n, i) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, n));
      inFlight--;
      return `${i}:${n}`;
    });
    expect(out).toEqual(["0:5", "1:1", "2:4", "3:2", "4:3"]);
    expect(peak).toBe(2);
  });

  it("rejects with the first failure and does not hang", async () => {
    await expect(
      mapWithLimit([1, 2, 3], 3, async (n) => {
        if (n === 2) throw new Error("boom");
        return n;
      }),
    ).rejects.toThrow("boom");
  });

  it("handles an empty list", async () => {
    expect(await mapWithLimit([], 4, async () => 1)).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { addDays, dayIdAt, daysBetween, isPlayableDay } from "./days";

const at = (s: string) => Date.parse(s);

describe("days", () => {
  it("maps time to a UTC day id", () => {
    expect(dayIdAt(at("2026-11-28T23:59:59Z"))).toBe("2026-11-28");
    expect(dayIdAt(at("2026-11-29T00:00:00Z"))).toBe("2026-11-29");
  });
  it("adds days across a month and a leap day", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(daysBetween("2026-11-01", "2026-11-28")).toBe(27);
  });
  it("allows yesterday only inside the grace window", () => {
    expect(isPlayableDay("2026-11-28", at("2026-11-29T00:05:00Z"))).toBe(true);
    expect(isPlayableDay("2026-11-28", at("2026-11-29T00:10:00Z"))).toBe(false);
    expect(isPlayableDay("2026-11-27", at("2026-11-28T00:01:00Z"))).toBe(true);
    expect(isPlayableDay("2026-11-27", at("2026-11-29T00:01:00Z"))).toBe(false);
  });
  it("rejects a non-finite time", () => {
    expect(() => dayIdAt(Number.NaN)).toThrow(RangeError);
  });
});

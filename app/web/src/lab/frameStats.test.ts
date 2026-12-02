import { describe, expect, it } from "vitest";
import { frameText } from "./frameStats";

describe("frameText", () => {
  it("shows p50, p95 and p99 with an fps estimate", () => {
    const t = frameText({ p50: 16.7, p95: 20, p99: 33.3, frames: 300 });
    expect(t).toContain("about 60 fps (estimate)");
    expect(t).toContain("p50 16.7 ms");
    expect(t).toContain("p95 20.0 ms");
    expect(t).toContain("p99 33.3 ms");
  });

  it("says no data when there are no frames or no getter", () => {
    expect(frameText(undefined)).toContain("no data");
    expect(frameText(null)).toContain("no data");
    expect(frameText({ p50: 0, p95: 0, p99: 0, frames: 0 })).toContain(
      "no data",
    );
  });

  it("does not print NaN for bad numbers", () => {
    const t = frameText({ p50: Number.NaN, p95: 1, p99: 1, frames: 3 });
    expect(t).not.toContain("NaN");
  });
});

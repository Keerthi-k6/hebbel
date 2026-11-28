import { describe, expect, it } from "vitest";
import { isTierId, lossText, safeHttpUrl, weightText } from "./tiers";

describe("tiers helpers", () => {
  it("formats loss and weight", () => {
    expect(lossText("hall")).toBe("loss +12%");
    expect(lossText("frontier")).toBe("loss −40%");
    expect(weightText("hall")).toBe("weight lost");
    expect(weightText("fine")).toBe("weight 0.45");
  });
  it("accepts only real tier ids", () => {
    expect(isTierId("slop")).toBe(true);
    expect(isTierId("toString")).toBe(false);
    expect(isTierId(3)).toBe(false);
  });
  it("allows only http and https links", () => {
    expect(safeHttpUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("data:text/html,x")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
    expect(safeHttpUrl(undefined)).toBeNull();
  });
});

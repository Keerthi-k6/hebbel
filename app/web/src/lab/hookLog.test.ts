import { describe, expect, it } from "vitest";
import { orderProblem } from "./hookLog";

describe("orderProblem", () => {
  it("accepts the right order and any prefix of it", () => {
    expect(orderProblem([])).toBeNull();
    expect(orderProblem(["onRouteLaid", "onSignalArrived"])).toBeNull();
    expect(
      orderProblem(["onRouteLaid", "onSignalArrived", "onBackwardDone"]),
    ).toBeNull();
  });

  it("names the first call that breaks the order", () => {
    expect(orderProblem(["onSignalArrived"])).toBe(
      "call 1 was onSignalArrived, expected onRouteLaid",
    );
  });

  it("flags a call past the end", () => {
    expect(
      orderProblem([
        "onRouteLaid",
        "onSignalArrived",
        "onBackwardDone",
        "onRouteLaid",
      ]),
    ).toContain("expected nothing");
  });
});

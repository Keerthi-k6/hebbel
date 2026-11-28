import { describe, expect, it } from "vitest";
import { name } from "./index";

describe("workspace scaffold", () => {
  it("runs a placeholder test", () => {
    expect(name).toBe("@hebbel/contracts");
  });
});

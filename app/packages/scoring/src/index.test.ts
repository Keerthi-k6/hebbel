import { describe, expect, it } from "vitest";
import * as scoring from "./index";

describe("scoring public surface", () => {
  it("exports the normalise and match functions", () => {
    const names: Record<string, unknown> = scoring;
    for (const key of [
      "normalise",
      "matchExact",
      "matchFuzzy",
      "editDistance",
    ]) {
      expect(names[key], key).toBeDefined();
    }
    expect(scoring.name).toBe("@hebbel/scoring");
  });

  it("does not invent names", () => {
    expect(scoring).not.toHaveProperty("notAThing");
  });
});

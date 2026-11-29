import { describe, expect, it } from "vitest";
import * as core from "./index";

describe("game-core public surface", () => {
  it("exports one name from each module", () => {
    const names: Record<string, unknown> = core;
    for (const key of [
      "planBatch",
      "createNetwork",
      "Round",
      "PromptTimer",
      "outageVoid",
      "loadState",
      "freshState",
      "shareText",
      "encodeChallenge",
    ]) {
      expect(names[key], key).toBeDefined();
    }
    expect(core.name).toBe("@hebbel/game-core");
  });

  it("does not invent names", () => {
    expect(core).not.toHaveProperty("notAThing");
  });
});

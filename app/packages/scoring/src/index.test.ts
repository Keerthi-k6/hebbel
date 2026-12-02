import { describe, expect, it } from "vitest";
import * as scoring from "./index";

describe("scoring public surface", () => {
  it("exports sample names from every module", () => {
    const names: Record<string, unknown> = scoring;
    for (const key of [
      "normalise",
      "matchExact",
      "matchFuzzy",
      "editDistance",
      "scoreAnswer",
      "applyJudgePolicy",
      "DEFAULT_POLICY_CONFIG",
      "matchFuzzyGuarded",
      "createJudgeChain",
      "createFixtureProvider",
      "buildJudgePrompt",
      "createGroqProvider",
      "createWorkersAiProvider",
      "GROQ_CHAT_URL",
    ]) {
      expect(names[key], key).toBeDefined();
    }
    expect(scoring.name).toBe("@hebbel/scoring");
  });

  it("does not invent names", () => {
    expect(scoring).not.toHaveProperty("notAThing");
  });

  it("keeps the groq reply parsers internal", () => {
    expect(scoring).not.toHaveProperty("parseJudgeReply");
    expect(scoring).not.toHaveProperty("parseRetryAfter");
    expect(scoring).not.toHaveProperty("isAbortError");
  });
});

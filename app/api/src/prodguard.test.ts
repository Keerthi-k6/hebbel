import { describe, expect, it } from "vitest";
import { productionConfigProblems } from "./prodguard";

/** A production env that passes every rule. Tests break one rule at a time. */
const CLEAN = {
  ENVIRONMENT: "production",
  JUDGE_CHAIN: "groq:openai/gpt-oss-20b",
  SESSION_SALT_SEED: "f".repeat(64),
  GROQ_API_KEY: "test-key-not-real",
  CONTENT_SOURCE: "bundled",
};

describe("productionConfigProblems", () => {
  it("a clean production env passes", () => {
    expect(productionConfigProblems(CLEAN)).toEqual([]);
  });

  it("no ENVIRONMENT means no problems, even with a dev shape", () => {
    expect(
      productionConfigProblems({
        JUDGE_MODE: "dev-stub",
        JUDGE_CHAIN: "fixture",
        SESSION_SALT_SEED: "short",
        CONTENT_SOURCE: "d1",
      }),
    ).toEqual([]);
  });

  it("an ENVIRONMENT other than production is not production", () => {
    expect(
      productionConfigProblems({ ...CLEAN, ENVIRONMENT: "staging" }),
    ).toEqual([]);
  });

  it("JUDGE_MODE fails with any value, empty string included", () => {
    for (const value of ["dev-stub", "", "1"]) {
      const problems = productionConfigProblems({
        ...CLEAN,
        JUDGE_MODE: value,
      });
      expect(problems.length).toBe(1);
      expect(problems[0]).toContain("JUDGE_MODE");
    }
  });

  it("a JUDGE_CHAIN naming the offline provider fails", () => {
    for (const value of ["fixture", "fixture:day", "groq:fixture"]) {
      const problems = productionConfigProblems({
        ...CLEAN,
        JUDGE_CHAIN: value,
      });
      expect(problems.length).toBe(1);
      expect(problems[0]).toContain("JUDGE_CHAIN");
    }
    expect(
      productionConfigProblems({
        ...CLEAN,
        JUDGE_CHAIN: "groq:openai/gpt-oss-20b",
      }),
    ).toEqual([]);
  });

  it("a missing, short or dev session salt fails; 32 characters pass", () => {
    const { SESSION_SALT_SEED: _drop, ...noSeed } = CLEAN;
    for (const seed of [undefined, "", "local-dev-only-seed", "f".repeat(31)]) {
      const problems = productionConfigProblems({
        ...noSeed,
        ...(seed === undefined ? {} : { SESSION_SALT_SEED: seed }),
      });
      expect(problems.length).toBe(1);
      expect(problems[0]).toContain("SESSION_SALT_SEED");
    }
    expect(
      productionConfigProblems({ ...CLEAN, SESSION_SALT_SEED: "f".repeat(32) }),
    ).toEqual([]);
  });

  it("a missing or empty Groq key fails", () => {
    const { GROQ_API_KEY: _drop, ...base } = CLEAN;
    for (const env of [base, { ...base, GROQ_API_KEY: "" }]) {
      const problems = productionConfigProblems(env);
      expect(problems.length).toBe(1);
      expect(problems[0]).toContain("GROQ_API_KEY");
    }
  });

  it("a content source other than bundled fails", () => {
    const { CONTENT_SOURCE: _drop, ...base } = CLEAN;
    for (const env of [base, { ...base, CONTENT_SOURCE: "d1" }]) {
      const problems = productionConfigProblems(env);
      expect(problems.length).toBe(1);
      expect(problems[0]).toContain("CONTENT_SOURCE");
    }
  });

  it("several broken rules are all reported", () => {
    const problems = productionConfigProblems({
      ENVIRONMENT: "production",
      JUDGE_MODE: "dev-stub",
      JUDGE_CHAIN: "fixture",
      CONTENT_SOURCE: "d1",
    });
    expect(problems.length).toBe(5);
  });

  it("problem texts name fields, never values", () => {
    const problems = productionConfigProblems({
      ...CLEAN,
      JUDGE_MODE: "dev-stub",
      JUDGE_CHAIN: "fixture",
      SESSION_SALT_SEED: "a-very-secret-seed-value",
      GROQ_API_KEY: "sk-test-123",
      CONTENT_SOURCE: "d1",
    });
    const all = problems.join("\n");
    for (const secret of [
      "dev-stub",
      "a-very-secret-seed-value",
      "sk-test-123",
      "local-dev-only-seed",
    ]) {
      expect(all).not.toContain(secret);
    }
  });
});

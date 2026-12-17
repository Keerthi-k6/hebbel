import { describe, expect, it } from "vitest";
import { parseWorkerConfig, policyFromConfig, ToolsEnvSchema } from "./config";

const env = { DB: {}, SESSION_SALT_SEED: "seed", JUDGE_CHAIN: "fixture" };

describe("parseWorkerConfig", () => {
  it("applies the documented defaults", () => {
    const c = parseWorkerConfig(env);
    expect(c.JUDGE_TIMEOUT_MS).toBe(2500);
    expect(c.JUDGE_TOTAL_TIMEOUT_MS).toBe(4000);
    expect(c.DAILY_JUDGE_BUDGET).toBe(1500);
    expect(c.JUDGE_UNLISTED_MAX_TIER).toBe("emergent");
    expect(c.CONTENT_SOURCE).toBe("bundled");
    expect(c.GROQ_API_KEY).toBeUndefined();
  });
  it("keeps accounts off unless asked", () => {
    expect(parseWorkerConfig(env).ACCOUNTS_ENABLED).toBe("0");
    expect(
      parseWorkerConfig({ ...env, ACCOUNTS_ENABLED: "0" }).ACCOUNTS_ENABLED,
    ).toBe("0");
    expect(
      parseWorkerConfig({ ...env, ACCOUNTS_ENABLED: "1" }).ACCOUNTS_ENABLED,
    ).toBe("1");
  });
  it("parses string settings and builds the policy", () => {
    const c = parseWorkerConfig({
      ...env,
      JUDGE_CONFIDENCE_MIN: "0.7",
      MAX_ANSWER_LENGTH: "40",
      GROQ_API_KEY: "k",
    });
    expect(policyFromConfig(c)).toEqual({
      confidenceMin: 0.7,
      hallConfidenceMin: 0.8,
      unlistedMaxTier: "emergent",
      fuzzyMaxDistance: { short: 0, medium: 1, long: 2 },
      maxAnswerLength: 40,
    });
  });
  it.each([
    ["missing salt seed", { DB: {}, JUDGE_CHAIN: "fixture" }],
    ["missing DB", { SESSION_SALT_SEED: "s", JUDGE_CHAIN: "fixture" }],
    ["non-numeric timeout", { ...env, JUDGE_TIMEOUT_MS: "soon" }],
    ["confidence above 1", { ...env, JUDGE_CONFIDENCE_MIN: "1.5" }],
    ["unknown content source", { ...env, CONTENT_SOURCE: "s3" }],
    ["unknown tier", { ...env, JUDGE_UNLISTED_MAX_TIER: "gold" }],
    ["zero attempts", { ...env, NO_SIGNAL_ATTEMPTS: "0" }],
    ["accounts switch true", { ...env, ACCOUNTS_ENABLED: "true" }],
    ["accounts switch 2", { ...env, ACCOUNTS_ENABLED: "2" }],
    ["accounts switch empty", { ...env, ACCOUNTS_ENABLED: "" }],
    ["not an object", null],
  ])("rejects %s", (_n, v) => expect(() => parseWorkerConfig(v)).toThrow());
});

describe("ToolsEnvSchema", () => {
  it("parses and rejects", () => {
    const ok = {
      CONTENT_MODEL_CHAIN: "groq:m",
      EVAL_JUDGE_CHAIN: "fixture",
      EVAL_THROTTLE_MS: "500",
    };
    expect(ToolsEnvSchema.parse(ok).EVAL_THROTTLE_MS).toBe(500);
    expect(
      ToolsEnvSchema.safeParse({ ...ok, EVAL_JUDGE_CHAIN: "" }).success,
    ).toBe(false);
  });
});

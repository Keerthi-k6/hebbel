import { describe, expect, it } from "vitest";
import { judgeOutputJsonSchema } from "./json-schema";
import {
  JudgeOutputSchema,
  JudgeRequestSchema,
  JudgeResultSchema,
} from "./judge";

const output = {
  valid: true,
  matchedDisplay: "Qdrant",
  tier: "fine",
  confidence: 0.9,
  reason: "A vector database.",
};

describe("JudgeOutputSchema", () => {
  it("accepts a valid output", () =>
    expect(JudgeOutputSchema.safeParse(output).success).toBe(true));
  it("accepts null match and tier", () => {
    expect(
      JudgeOutputSchema.safeParse({
        ...output,
        matchedDisplay: null,
        tier: null,
      }).success,
    ).toBe(true);
  });
  it.each([
    ["confidence above 1", { ...output, confidence: 1.2 }],
    ["reason over 160 chars", { ...output, reason: "x".repeat(161) }],
    ["unknown tier", { ...output, tier: "gold" }],
    ["extra key", { ...output, extra: true }],
    ["missing valid", { ...output, valid: undefined }],
  ])("rejects %s", (_n, v) =>
    expect(JudgeOutputSchema.safeParse(v).success).toBe(false),
  );
});

describe("JudgeResultSchema", () => {
  const base = { provider: "fixture", model: "m", latencyMs: 3 };
  it("accepts success and each failure kind", () => {
    expect(
      JudgeResultSchema.safeParse({ ok: true, output, ...base }).success,
    ).toBe(true);
    for (const failure of [
      { kind: "timeout" },
      { kind: "rate_limited", retryAfterSec: 2 },
      { kind: "invalid_output", detail: "x" },
      { kind: "unavailable", detail: "x" },
    ]) {
      expect(
        JudgeResultSchema.safeParse({ ok: false, failure, ...base }).success,
      ).toBe(true);
    }
  });
  it("rejects ok without output and unknown failure kinds", () => {
    expect(JudgeResultSchema.safeParse({ ok: true, ...base }).success).toBe(
      false,
    );
    expect(
      JudgeResultSchema.safeParse({
        ok: false,
        failure: { kind: "boom" },
        ...base,
      }).success,
    ).toBe(false);
  });
});

describe("JudgeRequestSchema", () => {
  const req = {
    promptText: "Name a vector database",
    category: "tools",
    accepted: [{ display: "Qdrant", tier: "fine" }],
    answer: "qdrant",
    promptVersion: "judge-v1",
  };
  it("accepts a request", () =>
    expect(JudgeRequestSchema.safeParse(req).success).toBe(true));
  it("rejects an answer over 60 characters", () => {
    expect(
      JudgeRequestSchema.safeParse({ ...req, answer: "x".repeat(61) }).success,
    ).toBe(false);
    expect(
      JudgeRequestSchema.safeParse({ ...req, answer: "x".repeat(60) }).success,
    ).toBe(true);
  });
  it("rejects hall in accepted", () => {
    expect(
      JudgeRequestSchema.safeParse({
        ...req,
        accepted: [{ display: "x", tier: "hall" }],
      }).success,
    ).toBe(false);
  });
});

describe("judgeOutputJsonSchema", () => {
  it("describes the five required fields", () => {
    const s = judgeOutputJsonSchema as {
      type: string;
      required: string[];
      additionalProperties: boolean;
    };
    expect(s.type).toBe("object");
    expect([...s.required].sort()).toEqual([
      "confidence",
      "matchedDisplay",
      "reason",
      "tier",
      "valid",
    ]);
    expect(s.additionalProperties).toBe(false);
  });
});

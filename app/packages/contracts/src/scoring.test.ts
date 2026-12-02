import { describe, expect, it } from "vitest";
import { answer } from "./fixtures";
import {
  CachedScoreSchema,
  PolicyConfigSchema,
  ScoreOutcomeSchema,
} from "./scoring";

const scored = {
  status: "scored",
  tier: "fine",
  matched: answer(1),
  normalised: "answer 1",
  provenance: { scoredBy: "exact", at: "2026-12-01T10:00:00Z" },
};

describe("ScoreOutcomeSchema", () => {
  it("accepts scored, scored with no match, and no_signal", () => {
    expect(ScoreOutcomeSchema.safeParse(scored).success).toBe(true);
    expect(
      ScoreOutcomeSchema.safeParse({ ...scored, tier: "hall", matched: null })
        .success,
    ).toBe(true);
    expect(
      ScoreOutcomeSchema.safeParse({
        status: "no_signal",
        normalised: "x",
        reason: "low_confidence",
      }).success,
    ).toBe(true);
  });
  it("rejects an unknown reason, a bad time and a scored outcome without provenance", () => {
    expect(
      ScoreOutcomeSchema.safeParse({
        status: "no_signal",
        normalised: "x",
        reason: "nope",
      }).success,
    ).toBe(false);
    expect(
      ScoreOutcomeSchema.safeParse({
        ...scored,
        provenance: { scoredBy: "exact", at: "yesterday" },
      }).success,
    ).toBe(false);
    expect(
      ScoreOutcomeSchema.safeParse({ ...scored, provenance: undefined })
        .success,
    ).toBe(false);
  });
});

describe("CachedScoreSchema", () => {
  it("accepts a scored outcome and rejects no_signal", () => {
    expect(
      CachedScoreSchema.safeParse({
        outcome: scored,
        createdAt: "2026-12-01T10:00:00Z",
      }).success,
    ).toBe(true);
    const ns = { status: "no_signal", normalised: "x", reason: "empty" };
    expect(
      CachedScoreSchema.safeParse({
        outcome: ns,
        createdAt: "2026-12-01T10:00:00Z",
      }).success,
    ).toBe(false);
  });
});

describe("PolicyConfigSchema", () => {
  const policy = {
    confidenceMin: 0.6,
    hallConfidenceMin: 0.8,
    unlistedMaxTier: "emergent",
    fuzzyMaxDistance: { short: 0, medium: 1, long: 2 },
    maxAnswerLength: 60,
  };
  it("accepts the working values", () =>
    expect(PolicyConfigSchema.safeParse(policy).success).toBe(true));
  it("rejects a confidence above 1", () => {
    expect(
      PolicyConfigSchema.safeParse({ ...policy, confidenceMin: 2 }).success,
    ).toBe(false);
  });
});

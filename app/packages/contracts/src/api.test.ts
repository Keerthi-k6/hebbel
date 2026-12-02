import { describe, expect, it } from "vitest";
import {
  AnswerRequestSchema,
  type AnswerResponse,
  AnswerResponseSchema,
  ErrorResponseSchema,
  HealthResponseSchema,
  ReportRequestSchema,
  TimeoutRequestSchema,
  TimeoutResponseSchema,
} from "./api";

const rarity = {
  estimated: true,
  sharePct: null,
  top: [{ display: "Qdrant", pct: 12 }],
};
const scored = {
  kind: "scored",
  tier: "fine",
  points: 45,
  weight: 0.45,
  lossFactor: 0.82,
  display: "Qdrant",
  rarity,
  scoredBy: "alias",
  contentVersion: "v1",
};

describe("AnswerRequestSchema", () => {
  const req = {
    dayId: "2026-12-01",
    promptId: "2026-12-01-1",
    answer: "  qdrant ",
    attempt: 1,
  };
  it("accepts and trims", () => {
    const r = AnswerRequestSchema.safeParse(req);
    expect(r.success && r.data.answer).toBe("qdrant");
  });
  it.each([
    ["blank answer", { ...req, answer: "   " }],
    ["answer over 60", { ...req, answer: "x".repeat(61) }],
    ["attempt 4", { ...req, attempt: 4 }],
    ["bad day id", { ...req, dayId: "today" }],
    ["extra key", { ...req, tier: "frontier" }],
  ])("rejects %s", (_n, v) =>
    expect(AnswerRequestSchema.safeParse(v).success).toBe(false),
  );
});

describe("AnswerResponseSchema", () => {
  it("accepts scored, no_signal and locked", () => {
    expect(AnswerResponseSchema.safeParse(scored).success).toBe(true);
    expect(
      AnswerResponseSchema.safeParse({
        kind: "no_signal",
        attemptsLeft: 2,
        reason: "unrecognised",
      }).success,
    ).toBe(true);
    expect(
      AnswerResponseSchema.safeParse({ kind: "locked", previous: scored })
        .success,
    ).toBe(true);
  });
  it.each([0, 1, 2, 3])("accepts no_signal attemptsLeft %i", (attemptsLeft) =>
    expect(
      AnswerResponseSchema.safeParse({
        kind: "no_signal",
        attemptsLeft,
        reason: "judge_unavailable",
      }).success,
    ).toBe(true),
  );
  it.each([4, -1, 1.5])("rejects no_signal attemptsLeft %s", (attemptsLeft) =>
    expect(
      AnswerResponseSchema.safeParse({
        kind: "no_signal",
        attemptsLeft,
        reason: "low_confidence",
      }).success,
    ).toBe(false),
  );
  it("rejects no_signal reasons that are input errors, and a scored response without rarity", () => {
    expect(
      AnswerResponseSchema.safeParse({
        kind: "no_signal",
        attemptsLeft: 2,
        reason: "empty",
      }).success,
    ).toBe(false);
    expect(
      AnswerResponseSchema.safeParse({ ...scored, rarity: undefined }).success,
    ).toBe(false);
  });
  it("rejects a scored response that leaks accepted answers", () => {
    expect(
      AnswerResponseSchema.safeParse({ ...scored, accepted: ["a"] }).success,
    ).toBe(false);
  });

  it("accepts a counted no_signal reply with and without a suggestion (contract change 6)", () => {
    expect(
      AnswerResponseSchema.safeParse({
        kind: "no_signal",
        attemptsLeft: 2,
        reason: "unrecognised",
      }).success,
    ).toBe(true);
    const r = AnswerResponseSchema.safeParse({
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "low_confidence",
      suggestion: "Nvidia",
    });
    expect(r.success && r.data.kind === "no_signal" && r.data.suggestion).toBe(
      "Nvidia",
    );
  });

  it.each([
    ["empty suggestion", ""],
    ["a suggestion over 60 characters", "x".repeat(61)],
  ])("rejects a no_signal reply with %s", (_n, suggestion) =>
    expect(
      AnswerResponseSchema.safeParse({
        kind: "no_signal",
        attemptsLeft: 2,
        reason: "unrecognised",
        suggestion,
      }).success,
    ).toBe(false),
  );

  it("rejects a non-string suggestion", () => {
    expect(
      AnswerResponseSchema.safeParse({
        kind: "no_signal",
        attemptsLeft: 2,
        reason: "unrecognised",
        suggestion: 7,
      }).success,
    ).toBe(false);
  });

  it("rejects a suggestion on a scored reply (the strict-object leak guard)", () => {
    expect(
      AnswerResponseSchema.safeParse({
        ...scored,
        suggestion: "Nvidia",
      }).success,
    ).toBe(false);
  });
});

describe("other endpoints", () => {
  it("timeout request and response", () => {
    expect(
      TimeoutRequestSchema.safeParse({ dayId: "2026-12-01", promptId: "p" })
        .success,
    ).toBe(true);
    expect(
      TimeoutResponseSchema.safeParse({ kind: "signal_lost", rarity }).success,
    ).toBe(true);
    expect(
      TimeoutResponseSchema.safeParse({ kind: "scored", rarity }).success,
    ).toBe(false);
  });
  it("report note is capped at 280", () => {
    const base = { dayId: "2026-12-01", promptId: "p", answer: "x" };
    expect(
      ReportRequestSchema.safeParse({ ...base, note: "y".repeat(280) }).success,
    ).toBe(true);
    expect(
      ReportRequestSchema.safeParse({ ...base, note: "y".repeat(281) }).success,
    ).toBe(false);
  });
  it("health and error", () => {
    expect(
      HealthResponseSchema.safeParse({
        ok: true,
        contentVersion: "v1",
        judge: [{ provider: "groq", healthy: true }],
      }).success,
    ).toBe(true);
    expect(
      HealthResponseSchema.safeParse({ ok: true, contentVersion: "v1" })
        .success,
    ).toBe(false);
    expect(
      ErrorResponseSchema.safeParse({
        error: { code: "rate_limited", message: "slow down", retryAfterSec: 5 },
      }).success,
    ).toBe(true);
    expect(
      ErrorResponseSchema.safeParse({ error: { code: "teapot", message: "x" } })
        .success,
    ).toBe(false);
  });
});

describe("answer source url and rarity display", () => {
  it.each(["javascript:alert(1)", "data:text/html,x", "ftp://example.com/x"])(
    "rejects source url %s",
    (url) => {
      expect(
        AnswerResponseSchema.safeParse({ ...scored, source: { url } }).success,
      ).toBe(false);
    },
  );
  it("accepts an https source url", () => {
    expect(
      AnswerResponseSchema.safeParse({
        ...scored,
        source: { url: "https://example.com/x" },
      }).success,
    ).toBe(true);
  });
  it("carries markup through as inert text, unchanged", () => {
    const display = "<img src=x onerror=alert(1)>";
    const r = AnswerResponseSchema.safeParse({
      ...scored,
      rarity: { ...rarity, top: [{ display, pct: 1 }] },
    });
    expect(
      r.success && r.data.kind === "scored" && r.data.rarity.top[0]?.display,
    ).toBe(display);
  });
  it("rejects a rarity display over 60 characters", () => {
    const top = [{ display: "x".repeat(61), pct: 1 }];
    expect(
      AnswerResponseSchema.safeParse({ ...scored, rarity: { ...rarity, top } })
        .success,
    ).toBe(false);
  });
});

describe("AnswerResponse type: the optional suggestion (contract change 6)", () => {
  it("a no_signal value with and without the field satisfies AnswerResponse", () => {
    const without: AnswerResponse = {
      kind: "no_signal",
      attemptsLeft: 2,
      reason: "unrecognised",
    };
    const withSuggestion: AnswerResponse = {
      kind: "no_signal",
      attemptsLeft: 1,
      reason: "low_confidence",
      suggestion: "Nvidia",
    };
    expect(without.kind === "no_signal" && without.suggestion).toBeUndefined();
    expect(
      withSuggestion.kind === "no_signal" && withSuggestion.suggestion,
    ).toBe("Nvidia");
  });

  it("a non-string suggestion and a suggestion on a scored reply do not compile", () => {
    const notString: AnswerResponse = {
      kind: "no_signal",
      attemptsLeft: 1,
      reason: "unrecognised",
      // @ts-expect-error a suggestion is a string, never a number
      suggestion: 7,
    };
    expect(notString.kind).toBe("no_signal");
    const leak: AnswerResponse = {
      kind: "scored",
      tier: "fine",
      points: 45,
      weight: 0.45,
      lossFactor: 0.82,
      display: "Qdrant",
      rarity,
      scoredBy: "alias",
      contentVersion: "v1",
      // @ts-expect-error a scored reply never carries a suggestion
      suggestion: "Nvidia",
    };
    expect(leak.kind).toBe("scored");
  });
});

import { describe, expect, it } from "vitest";
import {
  AnswerRequestSchema,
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

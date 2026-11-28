import { describe, expect, it } from "vitest";
import {
  BankEntrySchema,
  DayIdSchema,
  DaySchema,
  PromptSchema,
  PublicDaySchema,
  TIER_IDS,
  TIERS,
} from "./content";
import { answer, day, prompt } from "./fixtures";

describe("TIERS", () => {
  it("has the working values for every tier id, in index order", () => {
    expect(Object.keys(TIERS)).toEqual([...TIER_IDS]);
    TIER_IDS.forEach((id, i) => {
      expect(TIERS[id].id).toBe(id);
      expect(TIERS[id].index).toBe(i);
    });
    expect(TIERS.frontier.points).toBe(100);
    expect(TIERS.hall.points).toBe(0);
  });
});

describe("DayIdSchema", () => {
  it("accepts a real UTC date", () =>
    expect(DayIdSchema.safeParse("2026-12-01").success).toBe(true));
  it.each(["2026-13-01", "2026-02-30", "20261201", "2026-1-1", ""])(
    "rejects %j",
    (s) => {
      expect(DayIdSchema.safeParse(s).success).toBe(false);
    },
  );
});

describe("DaySchema", () => {
  it("accepts a valid day", () =>
    expect(DaySchema.safeParse(day()).success).toBe(true));

  it("rejects six prompts", () => {
    expect(
      DaySchema.safeParse(day({ prompts: day().prompts.slice(0, 6) })).success,
    ).toBe(false);
  });
  it("rejects out-of-order positions", () => {
    const d = day();
    d.prompts.reverse();
    expect(DaySchema.safeParse(d).success).toBe(false);
  });
  it("rejects fewer than two accessible prompts", () => {
    const d = day();
    d.prompts.forEach((p, i) => {
      p.accessible = i === 0;
    });
    expect(DaySchema.safeParse(d).success).toBe(false);
  });
  it("rejects duplicate prompt ids", () => {
    const d = day();
    d.prompts[1] = prompt(2, { id: d.prompts[0]?.id ?? "x" });
    expect(DaySchema.safeParse(d).success).toBe(false);
  });
  it("rejects a prompt from another day", () => {
    const d = day();
    d.prompts[0] = prompt(1, { dayId: "2026-12-02" });
    expect(DaySchema.safeParse(d).success).toBe(false);
  });
  it("rejects unknown keys", () => {
    expect(DaySchema.safeParse({ ...day(), extra: 1 }).success).toBe(false);
  });
});

describe("PromptSchema", () => {
  it("rejects fewer than 12 answers", () => {
    expect(
      PromptSchema.safeParse(prompt(1, { answers: [answer(1)] })).success,
    ).toBe(false);
  });
  it("rejects an answer without a source", () => {
    const p = prompt(1);
    p.answers[0] = answer(1, { sources: [] });
    expect(PromptSchema.safeParse(p).success).toBe(false);
  });
  it("rejects an estShare above 1", () => {
    const p = prompt(1);
    p.answers[0] = answer(1, { estShare: 1.5 });
    expect(PromptSchema.safeParse(p).success).toBe(false);
  });
  it("rejects hall as an accepted tier", () => {
    const p = prompt(1);
    p.answers[0] = { ...answer(1), tier: "hall" as never };
    expect(PromptSchema.safeParse(p).success).toBe(false);
  });
  it("rejects aliases that collide after normalising", () => {
    const p = prompt(1);
    p.answers[1] = answer(2, { aliases: ["  ANS   1 "] });
    expect(PromptSchema.safeParse(p).success).toBe(false);
  });
});

describe("accepted answer display length", () => {
  it("accepts 60 characters and rejects 61", () => {
    for (const [len, ok] of [
      [60, true],
      [61, false],
    ] as const) {
      const p = prompt(1);
      p.answers[0] = answer(1, { display: "x".repeat(len) });
      expect(PromptSchema.safeParse(p).success).toBe(ok);
    }
  });
});

describe("source urls", () => {
  it("accepts https and http", () => {
    for (const url of ["https://example.com/a", "http://example.com/a"]) {
      const p = prompt(1);
      p.answers[0] = answer(1, { sources: [{ url }] });
      expect(PromptSchema.safeParse(p).success).toBe(true);
    }
  });
  it.each([
    "javascript:alert(1)",
    "data:text/html,<b>x</b>",
    "ftp://example.com/file",
  ])("rejects %s", (url) => {
    const p = prompt(1);
    p.answers[0] = answer(1, { sources: [{ url }] });
    expect(PromptSchema.safeParse(p).success).toBe(false);
  });
});

describe("PublicDaySchema", () => {
  const pub = () => ({
    dayId: "2026-12-01",
    number: 1,
    timerSeconds: 25,
    contentVersion: "v1",
    prompts: day().prompts.map(({ id, position, text, category }) => ({
      id,
      position,
      text,
      category,
    })),
  });
  it("accepts a public day", () =>
    expect(PublicDaySchema.safeParse(pub()).success).toBe(true));
  it("rejects a prompt that leaks answers", () => {
    const d = pub();
    (d.prompts[0] as Record<string, unknown>).answers = [];
    expect(PublicDaySchema.safeParse(d).success).toBe(false);
  });
  it("rejects a leaked tier", () => {
    const d = pub();
    (d.prompts[0] as Record<string, unknown>).tier = "frontier";
    expect(PublicDaySchema.safeParse(d).success).toBe(false);
  });
});

describe("BankEntrySchema", () => {
  it("accepts scored and no_signal", () => {
    expect(
      BankEntrySchema.safeParse({
        promptId: "p",
        norm: "qdrant",
        outcome: { kind: "scored", tier: "fine", matchedAnswerId: null },
      }).success,
    ).toBe(true);
    expect(
      BankEntrySchema.safeParse({
        promptId: "p",
        norm: "x",
        outcome: { kind: "no_signal" },
      }).success,
    ).toBe(true);
  });
  it("rejects an unknown tier", () => {
    expect(
      BankEntrySchema.safeParse({
        promptId: "p",
        norm: "x",
        outcome: { kind: "scored", tier: "gold", matchedAnswerId: null },
      }).success,
    ).toBe(false);
  });
});

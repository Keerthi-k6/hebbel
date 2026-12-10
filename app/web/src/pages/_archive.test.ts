import { describe, expect, it } from "vitest";
import {
  type ArchiveDay,
  dayToArchive,
  loadClosedDays,
  safeSourceUrl,
  selectClosedDays,
  todayId,
} from "./_archive";

/**
 * A minimal published day that passes the day contract: seven prompts, twelve
 * answers each, unique ids and displays. `shares` spreads one prompt's answers so
 * the sort has real work to do; one answer is frontier, so the gem mark has a home.
 */
let counter = 0;
const answer = (estShare: number, tier = "fine") => {
  counter += 1;
  return {
    id: `answer-${counter}`,
    display: `Answer ${counter}`,
    aliases: [],
    tier,
    estShare,
    sources: [{ url: "https://example.com/source" }],
    origin: "curated",
  };
};

const fixtureDay = {
  schemaVersion: 1,
  dayId: "2026-12-09",
  number: 8,
  status: "published",
  contentVersion: "h36fcb065616e",
  prompts: [1, 2, 3, 4, 5, 6, 7].map((position) => ({
    id: `2026-12-09-${position}`,
    dayId: "2026-12-09",
    position,
    text: `Prompt ${position}`,
    category: "software",
    evergreen: true,
    accessible: true,
    answers: Array.from({ length: 12 }, (_, i) =>
      position === 1 && i === 0
        ? answer(0.01, "frontier")
        : answer((12 - i) / 100),
    ),
    explanation: `Why prompt ${position} is shaped this way.`,
  })),
  createdBy: { pipelineVersion: "content-v0", models: ["groq:test"] },
};

describe("dayToArchive (the mapping)", () => {
  it("carries the day's id and number and the prompts in order", () => {
    const day = dayToArchive(fixtureDay);
    expect(day).not.toBeNull();
    expect(day?.dayId).toBe("2026-12-09");
    expect(day?.number).toBe(8);
    expect(day?.prompts.map((p) => p.position)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("sorts each prompt's answers by estimated share, descending", () => {
    const day = dayToArchive(fixtureDay) as ArchiveDay;
    const shares = day.prompts[0]?.answers.map((a) => a.estShare) ?? [];
    const sorted = [...shares].sort((a, b) => b - a);
    expect(shares).toEqual(sorted);
    expect(shares[0]).toBe(0.11);
  });

  it("marks the frontier tier as the rare gem and nothing else", () => {
    const day = dayToArchive(fixtureDay) as ArchiveDay;
    const first = day.prompts[0]?.answers ?? [];
    expect(first.filter((a) => a.gem).map((a) => a.display)).toEqual([
      "Answer 1",
    ]);
    expect(day.prompts[1]?.answers.every((a) => !a.gem)).toBe(true);
  });

  it("carries the prompt's explanation once and the first source url per answer", () => {
    const day = dayToArchive(fixtureDay) as ArchiveDay;
    expect(day.prompts[0]?.explanation).toBe(
      "Why prompt 1 is shaped this way.",
    );
    expect(day.prompts[0]?.answers[0]?.sourceUrl).toBe(
      "https://example.com/source",
    );
  });

  it("drops a day that fails the contract (failure path)", () => {
    expect(dayToArchive({})).toBeNull();
    expect(dayToArchive({ ...fixtureDay, prompts: [] })).toBeNull();
  });

  it("drops a day that is not published (failure path)", () => {
    expect(dayToArchive({ ...fixtureDay, status: "draft" })).toBeNull();
    expect(dayToArchive({ ...fixtureDay, status: "quarantined" })).toBeNull();
  });
});

describe("selectClosedDays (the leak guard)", () => {
  const day = (dayId: string): ArchiveDay => ({
    dayId,
    number: 1,
    prompts: [],
  });

  it("drops today's day id (failure path: today requested directly)", () => {
    const days = selectClosedDays([day("2026-12-10")], "2026-12-10");
    expect(days).toEqual([]);
  });

  it("drops a future day (failure path)", () => {
    const days = selectClosedDays(
      [day("2026-12-09"), day("2026-12-11")],
      "2026-12-10",
    );
    expect(days.map((d) => d.dayId)).toEqual(["2026-12-09"]);
  });

  it("drops a malformed day id (failure path: the DAY_ID guard)", () => {
    const days = selectClosedDays(
      [
        day("2026-12-9"),
        day("not-a-date"),
        day("2026-13-01"),
        day("2026-12-08"),
      ],
      "2026-12-10",
    );
    expect(days.map((d) => d.dayId)).toEqual(["2026-12-08"]);
  });

  it("returns nothing when today's id is malformed", () => {
    expect(selectClosedDays([day("2026-12-08")], "yesterday")).toEqual([]);
  });

  it("sorts newest first", () => {
    const days = selectClosedDays(
      [day("2026-12-08"), day("2026-12-09")],
      "2026-12-10",
    );
    expect(days.map((d) => d.dayId)).toEqual(["2026-12-09", "2026-12-08"]);
  });
});

describe("safeSourceUrl", () => {
  it("keeps http and https links", () => {
    expect(safeSourceUrl("https://example.com/a")).toBe(
      "https://example.com/a",
    );
    expect(safeSourceUrl("http://example.com/")).toBe("http://example.com/");
  });

  it("rejects non-http(s) links (failure path)", () => {
    expect(safeSourceUrl("javascript:alert(1)")).toBeNull();
    expect(safeSourceUrl("data:text/html,hello")).toBeNull();
    expect(safeSourceUrl("ftp://example.com/file")).toBeNull();
    expect(safeSourceUrl("not a url")).toBeNull();
    expect(safeSourceUrl(undefined)).toBeNull();
  });
});

describe("loadClosedDays (the build-time source)", () => {
  const closed = loadClosedDays();

  it("loads the published days from content/days", () => {
    expect(closed.length).toBeGreaterThan(0);
  });

  it("never includes today or later, and is newest first", () => {
    const today = todayId();
    for (const d of closed) {
      expect(d.dayId < today).toBe(true);
    }
    const ids = closed.map((d) => d.dayId);
    expect(ids).toEqual([...ids].sort().reverse());
  });

  it("every closed day carries seven prompts with sorted answers", () => {
    for (const d of closed) {
      expect(d.prompts).toHaveLength(7);
      for (const p of d.prompts) {
        const shares = p.answers.map((a) => a.estShare);
        expect(shares).toEqual([...shares].sort((a, b) => b - a));
      }
    }
  });
});

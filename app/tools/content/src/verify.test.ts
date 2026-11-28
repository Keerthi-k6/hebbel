import { describe, expect, it } from "vitest";
import { fixtureProvider } from "./provider.ts";
import { allAnswersPage, pageMentioning, testDay } from "./testkit.ts";
import {
  excerptAround,
  findMention,
  jaccard,
  parseRecheck,
  verifyDay,
} from "./verify.ts";

const ctx = (over = {}) => ({
  extracts: new Map([["https://example.com/source", allAnswersPage()]]),
  recheck: fixtureProvider(),
  history: [],
  ...over,
});

describe("verifyDay", () => {
  it("passes a clean day", async () => {
    const report = await verifyDay(testDay(), ctx());
    expect(report.issues).toEqual([]);
    expect(report.passed).toBe(true);
    expect(report.validAnswers["2026-12-01-1"]).toBe(12);
  });

  it("fails when the source did not load", async () => {
    const report = await verifyDay(testDay(), ctx({ extracts: new Map() }));
    expect(report.passed).toBe(false);
    expect(report.issues.some((i) => i.code === "source_failed")).toBe(true);
    expect(report.issues.some((i) => i.code === "too_few_valid_answers")).toBe(
      true,
    );
  });

  it("fails when the source does not mention the answer", async () => {
    const page = pageMentioning("https://example.com/source", [
      "nothing relevant",
    ]);
    const report = await verifyDay(
      testDay(),
      ctx({ extracts: new Map([[page.url, page]]) }),
    );
    expect(report.issues.some((i) => i.code === "source_missing_answer")).toBe(
      true,
    );
  });

  it("counts only answers the second model supports", async () => {
    const report = await verifyDay(
      testDay(),
      ctx({ recheck: fixtureProvider({ supported: false }) }),
    );
    expect(report.passed).toBe(false);
    expect(report.validAnswers["2026-12-01-1"]).toBe(0);
  });

  it("treats an unparsable second-model reply as a failure", async () => {
    const recheck = { name: "bad", complete: async () => "sure, looks fine" };
    const report = await verifyDay(testDay(), ctx({ recheck }));
    expect(report.issues.some((i) => i.code === "recheck_unparsable")).toBe(
      true,
    );
    expect(report.passed).toBe(false);
  });

  it("finds alias collisions that the real normaliser sees", async () => {
    const day = testDay();
    const first = day.prompts[0];
    if (!first?.answers[0] || !first.answers[1]) throw new Error("fixture");
    // schema allows "Qdrant!" and "qdrant" only if aliasKey differs; the normaliser strips punctuation
    first.answers[0].aliases = ["Qdrant"];
    first.answers[1].aliases = ["qdrant!"];
    const report = await verifyDay(day, ctx());
    expect(report.issues.some((i) => i.code === "alias_collision")).toBe(true);
  });

  it("rejects exact and near duplicates inside the 60-day window", async () => {
    const earlier = testDay({ dayId: "2026-11-20" });
    for (const p of earlier.prompts) p.dayId = "2026-11-20";
    const same = await verifyDay(testDay(), ctx({ history: [earlier] }));
    expect(same.issues.some((i) => i.code === "duplicate_prompt")).toBe(true);
    const near = testDay({ dayId: "2026-11-20" });
    const np = near.prompts[0];
    if (np) np.text = "Name a vector database?";
    const nearReport = await verifyDay(
      testDay(),
      ctx({
        history: [
          { ...near, prompts: [np, ...near.prompts.slice(1)] as never },
        ],
      }),
    );
    expect(
      nearReport.issues.some((i) => i.code === "near_duplicate_prompt"),
    ).toBe(true);
  });

  it("ignores days outside the window", async () => {
    const old = testDay({ dayId: "2026-01-01" });
    const report = await verifyDay(testDay(), ctx({ history: [old] }));
    expect(report.issues.some((i) => i.code === "duplicate_prompt")).toBe(
      false,
    );
  });

  it("flags sensitive topics", async () => {
    const day = testDay();
    const p = day.prompts[2];
    if (p) p.text = "Name a famous election scandal";
    const report = await verifyDay(day, ctx());
    expect(report.issues.some((i) => i.code === "sensitive")).toBe(true);
  });

  it("flags a source that looks like an injection", async () => {
    const page = {
      ...allAnswersPage(),
      injection_suspected: true,
    };
    const report = await verifyDay(
      testDay(),
      ctx({ extracts: new Map([[page.url, page]]) }),
    );
    expect(report.issues.some((i) => i.code === "injection_suspected")).toBe(
      true,
    );
  });
});

describe("helpers", () => {
  it("parseRecheck is strict", () => {
    expect(parseRecheck('{"supported":true}')).toBe(true);
    expect(parseRecheck('{"supported":"yes"}')).toBeNull();
    expect(parseRecheck('{"supported":true,"extra":1}')).toBeNull();
    expect(parseRecheck("nope")).toBeNull();
  });
  it("jaccard measures overlap", () => {
    expect(jaccard("Name a vector database", "name a vector database")).toBe(1);
    expect(jaccard("Name a language", "Name a framework")).toBeLessThan(0.8);
  });
});

describe("mention matching", () => {
  it("matches whole words only", () => {
    expect(findMention("i like google search", ["go"])).toBe(-1);
    expect(findMention("written in go and rust", ["go"])).toBeGreaterThan(0);
    expect(findMention("c++ and c# are old", ["c++"])).toBe(0);
    expect(findMention("see abc here", ["c"])).toBe(-1);
  });
  it("centres the excerpt on the mention", () => {
    const text = `${"x".repeat(9000)} qdrant ${"y".repeat(9000)}`;
    const at = findMention(text, ["qdrant"]);
    expect(excerptAround(text, at)).toContain("qdrant");
  });
});

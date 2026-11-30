import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Day } from "@hebbel/contracts";
import { normalise } from "@hebbel/scoring";
import { describe, expect, it } from "vitest";
import {
  findGuideExampleClash,
  GUIDE_EXAMPLE_ANSWERS,
} from "./guide-examples.ts";
import { contentHash } from "./hash.ts";
import { defaultRoot, dirs, writeJsonInside } from "./paths.ts";
import { publishDay } from "./publish.ts";
import { sealReport } from "./report.ts";
import { testDay, tmpRoot } from "./testkit.ts";
import type { VerifyReport } from "./verify.ts";

/** Stages `day` with a passing, sealed verify report over exactly that content. */
function stage(root: string, day: Day) {
  const d = dirs(root);
  writeJsonInside(d.staging, `${d.stagingDays}/${day.dayId}.json`, day);
  const report: VerifyReport = {
    dayId: day.dayId,
    contentVersion: day.contentVersion,
    contentHash: contentHash(day.prompts),
    passed: true,
    providers: ["groq:test"],
    validAnswers: {},
    issues: [],
    dropped: [],
    verifiedAt: "2026-11-28T00:00:00.000Z",
    seal: "",
  };
  report.seal = sealReport(report);
  writeJsonInside(d.staging, `${d.stagingReports}/${day.dayId}.json`, report);
  return d;
}

describe("findGuideExampleClash", () => {
  it("finds a display and an alias that normalise to a guide word", () => {
    const day = testDay();
    const p = day.prompts[0];
    if (!p?.answers[0] || !p.answers[1]) throw new Error("fixture");
    p.answers[0].display = "Pinecone";
    p.answers[1].aliases = ["QDRANT"];
    expect(findGuideExampleClash(day)).toEqual([
      { promptId: p.id, answerId: p.answers[0].id, form: "Pinecone" },
      { promptId: p.id, answerId: p.answers[1].id, form: "QDRANT" },
    ]);
  });

  it("passes near misses such as Qdrant Cloud, a different normalised form", () => {
    const day = testDay();
    const p = day.prompts[0];
    if (!p?.answers[0]) throw new Error("fixture");
    p.answers[0].display = "Qdrant Cloud";
    p.answers[0].aliases = ["pinecone serverless"];
    expect(findGuideExampleClash(day)).toEqual([]);
  });

  it("finds clashes in every prompt, not just the first", () => {
    const day = testDay();
    const p = day.prompts[0];
    const q = day.prompts[1];
    if (!p?.answers[0] || !q?.answers[0]) throw new Error("fixture");
    p.answers[0].display = "Pinecone";
    q.answers[0].aliases = ["qdrant"];
    const clashes = findGuideExampleClash(day);
    expect(clashes.map((c) => c.promptId)).toEqual([p.id, q.id]);
  });
});

describe("publish guide example guard", () => {
  it("refuses a day with Pinecone as a display, writing nothing to content/days", () => {
    const root = tmpRoot();
    const day = testDay();
    const p = day.prompts[0];
    if (!p?.answers[0]) throw new Error("fixture");
    p.answers[0].display = "Pinecone";
    const d = stage(root, day);
    expect(() =>
      publishDay(root, { dayId: day.dayId, approvedBy: "owner" }),
    ).toThrow(
      /the guide example panel names Pinecone and Qdrant \(D-071\): change the day, or change the guide words first/,
    );
    expect(existsSync(`${d.days}/${day.dayId}.json`)).toBe(false);
    expect(existsSync(d.days)).toBe(false);
  });

  it("names the day and the prompt, and no other answer", () => {
    const root = tmpRoot();
    const day = testDay();
    const p = day.prompts[0];
    if (!p?.answers[0] || !p.answers[1]) throw new Error("fixture");
    p.answers[0].display = "Pinecone";
    stage(root, day);
    try {
      publishDay(root, { dayId: day.dayId, approvedBy: "owner" });
      expect.unreachable("publish should have refused");
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      expect(message).toContain(`day ${day.dayId} prompt ${p.id}`);
      expect(message).toContain("Pinecone");
      expect(message).not.toContain("Answer 2");
    }
  });

  it("refuses a day with the alias QDRANT, whose normalised form is qdrant", () => {
    const root = tmpRoot();
    const day = testDay();
    const p = day.prompts[0];
    if (!p?.answers[0]) throw new Error("fixture");
    expect(normalise("QDRANT")).toEqual({ ok: true, norm: "qdrant" });
    p.answers[0].aliases = ["QDRANT"];
    const d = stage(root, day);
    expect(() =>
      publishDay(root, { dayId: day.dayId, approvedBy: "owner" }),
    ).toThrow(/guide example panel/);
    expect(existsSync(`${d.days}/${day.dayId}.json`)).toBe(false);
  });

  it("publishes a day whose answer is Qdrant Cloud, a different normalised form", () => {
    const root = tmpRoot();
    const day = testDay();
    const p = day.prompts[0];
    if (!p?.answers[0]) throw new Error("fixture");
    p.answers[0].display = "Qdrant Cloud";
    const d = stage(root, day);
    const line = publishDay(root, { dayId: day.dayId, approvedBy: "owner" });
    expect(line).toContain("published by owner");
    expect(existsSync(`${d.days}/${day.dayId}.json`)).toBe(true);
  });

  it("publishes a clean day as before", () => {
    const root = tmpRoot();
    const day = testDay();
    const d = stage(root, day);
    const line = publishDay(root, { dayId: day.dayId, approvedBy: "owner" });
    expect(line).toContain(`day ${day.dayId}`);
    expect(existsSync(`${d.days}/${day.dayId}.json`)).toBe(true);
  });
});

describe("guide example drift guard", () => {
  it("keeps the guide panel in site.ts inside GUIDE_EXAMPLE_ANSWERS (read-only)", () => {
    const text = readFileSync(
      join(defaultRoot, "app/web/src/layouts/site.ts"),
      "utf8",
    );
    const from = text.indexOf("HOW_TO_PLAY_EXAMPLE");
    if (from === -1)
      throw new Error("HOW_TO_PLAY_EXAMPLE not found in site.ts");
    const rows = text.slice(from).match(/rows: \[([^\]]*)\]/)?.[1];
    if (!rows) throw new Error("guide example rows not found in site.ts");
    const names = [...rows.matchAll(/"([^"]+)"/g)]
      .map((m) => m[1]?.split("—")[0]?.trim() ?? "")
      .filter((n) => n.length > 0);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      const n = normalise(name);
      expect(n.ok, `guide example ${name} should normalise`).toBe(true);
      if (n.ok) {
        expect(
          (GUIDE_EXAMPLE_ANSWERS as readonly string[]).includes(n.norm),
          `guide example "${name}" is missing from GUIDE_EXAMPLE_ANSWERS; add it there or change the guide words (D-071)`,
        ).toBe(true);
      }
    }
  });
});

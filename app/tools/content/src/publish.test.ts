import { existsSync, readFileSync } from "node:fs";
import { type Day, DaySchema } from "@hebbel/contracts";
import { tierFromShare } from "@hebbel/scoring";
import { describe, expect, it } from "vitest";
import { contentHash } from "./hash.ts";
import { dirs, writeJsonInside } from "./paths.ts";
import { publishDay } from "./publish.ts";
import { rederiveDayRarity } from "./rarity.ts";
import { sealReport } from "./report.ts";
import { testDay, tmpRoot } from "./testkit.ts";
import { rarityIssues, type VerifyReport } from "./verify.ts";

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

function published(root: string, dayId: string): Day {
  return DaySchema.parse(
    JSON.parse(readFileSync(`${dirs(root).days}/${dayId}.json`, "utf8")),
  );
}

/** The version publishDay writes for `day`: loadVerifiedDay recomputes it from the hash. */
const versionOf = (day: Day) => `h${contentHash(day.prompts)}`;

/** A copy of `day` with one answer renamed, the way a fill top-up changes a day. */
function topUp(day: Day): Day {
  const p = day.prompts[0];
  if (!p?.answers[0]) throw new Error("fixture");
  return {
    ...day,
    prompts: day.prompts.map((q, i) =>
      i === 0
        ? {
            ...q,
            answers: q.answers.map((a, n) =>
              n === 0 ? { ...a, display: `${a.display} v2` } : a,
            ),
          }
        : q,
    ),
  };
}

describe("publish update path", () => {
  it("republishes a newer staged day over the published one, naming both versions", () => {
    const root = tmpRoot();
    const old = testDay();
    stage(root, old);
    expect(
      publishDay(root, { dayId: old.dayId, approvedBy: "owner" }),
    ).toContain("published by owner");

    const next = { ...topUp(old), contentVersion: "" };
    next.contentVersion = versionOf(next);
    stage(root, next);
    const line = publishDay(root, { dayId: next.dayId, approvedBy: "owner" });
    expect(line).toContain("republished by owner");
    expect(line).toContain(versionOf(old));
    expect(line).toContain(next.contentVersion);

    const out = published(root, next.dayId);
    expect(out.status).toBe("published");
    expect(out.contentVersion).toBe(next.contentVersion);
    expect(out.prompts[0]?.answers[0]?.display).toBe("Answer 1 v2");
  });

  it("refuses an identical content version with nothing to update", () => {
    const root = tmpRoot();
    const day = testDay();
    stage(root, day);
    publishDay(root, { dayId: day.dayId, approvedBy: "owner" });
    stage(root, day); // the same content staged again
    expect(() =>
      publishDay(root, { dayId: day.dayId, approvedBy: "owner" }),
    ).toThrow(/already published at this version .*nothing to update/s);
    expect(published(root, day.dayId).contentVersion).toBe(versionOf(day));
  });

  it("refuses an update whose staged day no longer matches its report, as a fresh publish does", () => {
    const root = tmpRoot();
    const old = testDay();
    stage(root, old);
    publishDay(root, { dayId: old.dayId, approvedBy: "owner" });

    const next = { ...topUp(old), contentVersion: "" };
    next.contentVersion = versionOf(next);
    // the day file moves on but the sealed report still describes the old content
    writeJsonInside(
      dirs(root).staging,
      `${dirs(root).stagingDays}/${next.dayId}.json`,
      next,
    );
    expect(() =>
      publishDay(root, { dayId: next.dayId, approvedBy: "owner" }),
    ).toThrow(/changed since verify/);
    expect(published(root, next.dayId).contentVersion).toBe(versionOf(old));
  });

  it("refuses an update that clashes with the guide examples (D-071), as a fresh publish does", () => {
    const root = tmpRoot();
    const old = testDay();
    stage(root, old);
    publishDay(root, { dayId: old.dayId, approvedBy: "owner" });

    const next = { ...topUp(old), contentVersion: "" };
    const p = next.prompts[0];
    if (!p?.answers[0]) throw new Error("fixture");
    p.answers[0].display = "Pinecone";
    next.contentVersion = versionOf(next);
    stage(root, next);
    expect(() =>
      publishDay(root, { dayId: next.dayId, approvedBy: "owner" }),
    ).toThrow(/guide example panel names Pinecone and Qdrant \(D-071\)/);
    expect(published(root, next.dayId).contentVersion).toBe(versionOf(old));
  });

  it("refuses an update without owner approval, as a fresh publish does", () => {
    const root = tmpRoot();
    const old = testDay();
    stage(root, old);
    publishDay(root, { dayId: old.dayId, approvedBy: "owner" });

    const next = { ...topUp(old), contentVersion: "" };
    next.contentVersion = versionOf(next);
    stage(root, next);
    expect(() =>
      publishDay(root, { dayId: next.dayId, approvedBy: undefined }),
    ).toThrow(/approval/);
    expect(published(root, next.dayId).contentVersion).toBe(versionOf(old));
  });

  it("refuses an update when the published file does not parse as a day", () => {
    const root = tmpRoot();
    const d = dirs(root);
    const day = testDay();
    stage(root, day);
    writeJsonInside(d.days, `${d.days}/${day.dayId}.json`, { nope: true });
    expect(() =>
      publishDay(root, { dayId: day.dayId, approvedBy: "owner" }),
    ).toThrow(/does not parse as a day/);
  });

  it("leaves no published file when the update refuses", () => {
    const root = tmpRoot();
    const d = dirs(root);
    const day = testDay();
    stage(root, day);
    publishDay(root, { dayId: day.dayId, approvedBy: "owner" });
    stage(root, day);
    expect(() =>
      publishDay(root, { dayId: day.dayId, approvedBy: "  " }),
    ).toThrow(/approval/);
    expect(existsSync(`${d.days}/${day.dayId}.json`)).toBe(true); // the first publish stands
  });
});

describe("the D-121 rarity gate at publish (P2-40)", () => {
  /** A stale pre-P2-38 day: hand tiers, shares that do not even sum to 1. */
  const staleDay = (): Day => {
    const day = testDay();
    for (const p of day.prompts) {
      p.answers.forEach((a, n) => {
        a.tier = n === 0 ? "frontier" : "slop";
        a.estShare = 0.2;
      });
    }
    return { ...day, contentVersion: `h${contentHash(day.prompts)}` };
  };

  it("refuses a fresh publish of a stale-tier day, naming the mechanical fix", () => {
    const root = tmpRoot();
    stage(root, staleDay());
    expect(() =>
      publishDay(root, { dayId: "2026-12-01", approvedBy: "owner" }),
    ).toThrow(/fails the D-121 rarity gate .*re-derive the staged tiers/s);
    expect(existsSync(`${dirs(root).days}/2026-12-01.json`)).toBe(false);
  });

  it("refuses the update path for a stale-tier day, as the fresh publish does", () => {
    const root = tmpRoot();
    stage(root, testDay());
    publishDay(root, { dayId: "2026-12-01", approvedBy: "owner" });
    stage(root, staleDay());
    expect(() =>
      publishDay(root, { dayId: "2026-12-01", approvedBy: "owner" }),
    ).toThrow(/fails the D-121 rarity gate/);
    expect(published(root, "2026-12-01").contentVersion).toBe(
      versionOf(testDay()),
    );
  });

  it("publishes a day with drops with renormalised shares and derived tiers", () => {
    const root = tmpRoot();
    const d = dirs(root);
    const day = testDay();
    const first = day.prompts[0];
    if (!first?.answers[0]) throw new Error("fixture");
    first.answers.push({
      ...first.answers[0],
      id: "a13",
      display: "Answer 13",
      aliases: ["ans 13"],
    });
    // The staged day must satisfy the gate before the strip (P2-40).
    const consistent = rederiveDayRarity(day).day;
    stage(root, consistent);
    const report: VerifyReport = {
      dayId: consistent.dayId,
      contentVersion: consistent.contentVersion,
      contentHash: contentHash(consistent.prompts),
      passed: true,
      providers: ["groq:test"],
      validAnswers: {},
      issues: [],
      dropped: [
        {
          code: "source_failed",
          promptId: first.id,
          answerId: "a13",
          message: "x",
        },
      ],
      verifiedAt: "2026-11-28T00:00:00.000Z",
      seal: "",
    };
    report.seal = sealReport(report);
    writeJsonInside(
      d.staging,
      `${d.stagingReports}/${consistent.dayId}.json`,
      report,
    );
    publishDay(root, { dayId: consistent.dayId, approvedBy: "owner" });
    const out = published(root, consistent.dayId);
    for (const p of out.prompts) {
      const sum = p.answers.reduce((a, b) => a + b.estShare, 0);
      expect(sum).toBeCloseTo(1, 9);
      for (const a of p.answers) expect(a.tier).toBe(tierFromShare(a.estShare));
      expect(rarityIssues(p)).toEqual([]);
    }
  });
});

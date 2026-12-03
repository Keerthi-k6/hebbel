import { existsSync, readFileSync } from "node:fs";
import { type Day, DaySchema } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { contentHash } from "./hash.ts";
import { dirs, writeJsonInside } from "./paths.ts";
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

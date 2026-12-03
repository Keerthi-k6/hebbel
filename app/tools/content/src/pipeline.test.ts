import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { BankEntrySchema, DaySchema } from "@hebbel/contracts";
import { scoreAnswer } from "@hebbel/scoring";
import { makeDeps } from "@hebbel/scoring/src/testing";
import { describe, expect, it } from "vitest";
import { bankPublished, buildBank, typoVariants, writeBank } from "./bank.ts";
import { draftDay, generate, uniqueIds } from "./generate.ts";
import { contentHash } from "./hash.ts";
import { defaultRoot, dirs, writeJsonInside } from "./paths.ts";
import { fixtureProvider, providerFromEnv } from "./provider.ts";
import { loadVerifiedDay, publishDay } from "./publish.ts";
import { rederiveDayRarity } from "./rarity.ts";
import { sealReport } from "./report.ts";
import { testDay, tmpRoot } from "./testkit.ts";
import type { VerifyReport } from "./verify.ts";

describe("generate", () => {
  it("drafts schema-valid days into staging with the fixture provider", async () => {
    const root = tmpRoot();
    const files = await generate(root, {
      provider: fixtureProvider(),
      from: "2026-12-01",
      days: 2,
      firstNumber: 5,
    });
    expect(files).toHaveLength(2);
    const day = DaySchema.parse(
      JSON.parse(readFileSync(files[1] as string, "utf8")),
    );
    expect(day.dayId).toBe("2026-12-02");
    expect(day.number).toBe(6);
    expect(day.status).toBe("draft");
  });

  it("rejects model output that is not JSON or breaks the schema", () => {
    const meta = { dayId: "2026-12-01", number: 1, model: "m" };
    expect(() => draftDay("hello", meta)).toThrow(/not JSON/);
    expect(() => draftDay("{}", meta)).toThrow(/no prompts/);
    expect(() =>
      draftDay(JSON.stringify({ prompts: [{ text: "x" }] }), meta),
    ).toThrow(/schema/);
  });

  it("ignores metadata the model tries to set", async () => {
    const raw = JSON.parse(
      await fixtureProvider().complete({
        task: "generate",
        system: "",
        user: "",
      }),
    );
    raw.status = "published";
    raw.dayId = "1999-01-01";
    const day = draftDay(JSON.stringify(raw), {
      dayId: "2026-12-01",
      number: 1,
      model: "m",
    });
    expect(day.status).toBe("draft");
    expect(day.dayId).toBe("2026-12-01");
  });

  it("has no provider without a key", () => {
    expect(providerFromEnv({})).toBeNull();
    expect(providerFromEnv({ GROQ_API_KEY: "k" })?.name).toMatch(/^groq:/);
  });
});

describe("answer ids", () => {
  it("keeps C, C++ and C# apart", () => {
    const ids = uniqueIds([
      "C",
      "C++",
      "C#",
      "F#",
      ".NET",
      "日本語",
      "日本語2",
    ]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.slice(0, 3)).toEqual(["c", "cplusplus", "csharp"]);
  });
});

describe("bank", () => {
  it("builds valid entries and writes them under content/bank", () => {
    const day = testDay();
    const entries = buildBank(day);
    for (const e of entries) BankEntrySchema.parse(e);
    expect(entries.length).toBeGreaterThan(day.prompts.length * 12);
    const root = tmpRoot();
    const path = writeBank(root, day);
    expect(path.startsWith(dirs(root).bank)).toBe(true);
  });

  it("never lets a typo variant shadow another answer", () => {
    const day = testDay();
    const p = day.prompts[0];
    if (!p?.answers[0] || !p.answers[1]) throw new Error("fixture");
    p.answers[0].display = "Qdrant db";
    p.answers[1].display = "Qdrant bd"; // adjacent swap of the first
    const entries = buildBank(day).filter(
      (e) => e.promptId === p.id && e.norm === "qdrant bd",
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]?.outcome).toMatchObject({
      matchedAnswerId: p.answers[1].id,
    });
  });

  it("makes no variants for short forms", () => {
    expect(typoVariants("go")).toEqual([]);
  });

  it("refuses to bank when nothing is published (fail closed)", () => {
    expect(() => bankPublished(tmpRoot())).toThrow(/No published days/);
  });

  it("refuses to bank when only staging has days", () => {
    const root = tmpRoot();
    const d = dirs(root);
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-01.json`, testDay());
    expect(() => bankPublished(root)).toThrow(/No published days/);
    expect(existsSync(d.bank)).toBe(false);
  });

  it("banks every published day under content/bank", () => {
    const root = tmpRoot();
    const d = dirs(root);
    const day = { ...testDay(), status: "published" as const };
    writeJsonInside(d.days, `${d.days}/${day.dayId}.json`, day);
    const paths = bankPublished(root);
    expect(paths).toHaveLength(1);
    expect(paths[0]?.startsWith(d.bank)).toBe(true);
  });
});

function stage(root: string, mutate?: (r: VerifyReport) => void) {
  const d = dirs(root);
  const day = testDay();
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
  mutate?.(report);
  report.seal = sealReport(report);
  writeJsonInside(d.staging, `${d.stagingReports}/${day.dayId}.json`, report);
  return { d, day };
}

describe("publish", () => {
  it("publishes only with approval and a passing report", () => {
    const root = tmpRoot();
    const { d, day } = stage(root);
    const line = publishDay(root, { dayId: day.dayId, approvedBy: "owner" });
    expect(line).toContain("published by owner");
    const out = DaySchema.parse(
      JSON.parse(readFileSync(`${d.days}/${day.dayId}.json`, "utf8")),
    );
    expect(out.status).toBe("published");
    expect(() =>
      publishDay(root, { dayId: day.dayId, approvedBy: "owner" }),
    ).toThrow(/already/);
  });

  it("refuses without owner approval", () => {
    const root = tmpRoot();
    const { d, day } = stage(root);
    expect(() =>
      publishDay(root, { dayId: day.dayId, approvedBy: undefined }),
    ).toThrow(/approval/);
    expect(() =>
      publishDay(root, { dayId: day.dayId, approvedBy: "  " }),
    ).toThrow(/approval/);
    expect(existsSync(`${d.days}/${day.dayId}.json`)).toBe(false);
  });

  it("refuses a failed report, a fixture report, or an edited day", () => {
    const failed = tmpRoot();
    stage(failed, (r) => {
      r.passed = false;
    });
    expect(() =>
      publishDay(failed, { dayId: "2026-12-01", approvedBy: "o" }),
    ).toThrow(/did not pass/);

    const fx = tmpRoot();
    stage(fx, (r) => {
      r.providers = ["fixture"];
    });
    expect(() =>
      publishDay(fx, { dayId: "2026-12-01", approvedBy: "o" }),
    ).toThrow(/fixture/);

    const edited = tmpRoot();
    stage(edited, (r) => {
      r.contentHash = "deadbeef";
    });
    expect(() =>
      publishDay(edited, { dayId: "2026-12-01", approvedBy: "o" }),
    ).toThrow(/changed/);
  });

  it("loadVerifiedDay (the bank gate) refuses a failed report", () => {
    const root = tmpRoot();
    stage(root, (r) => {
      r.passed = false;
    });
    expect(() => loadVerifiedDay(root, "2026-12-01")).toThrow(/did not pass/);
  });

  it("strips dropped answers on publish and bank, keeping 12", () => {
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
    // The staged day must satisfy the D-121 gate before the strip (P2-40): the
    // 13 shares renormalise over the full set, the way a drafted day is born.
    const consistent = rederiveDayRarity(day).day;
    writeJsonInside(
      d.staging,
      `${d.stagingDays}/${day.dayId}.json`,
      consistent,
    );
    const body = {
      dayId: day.dayId,
      contentVersion: consistent.contentVersion,
      contentHash: contentHash(consistent.prompts),
      passed: true,
      providers: ["groq:test"],
      validAnswers: {},
      issues: [],
      dropped: [
        {
          code: "source_failed" as const,
          promptId: first.id,
          answerId: "a13",
          message: "x",
        },
      ],
      verifiedAt: "2026-11-28T00:00:00.000Z",
    };
    writeJsonInside(d.staging, `${d.stagingReports}/${day.dayId}.json`, {
      ...body,
      seal: sealReport(body),
    });
    expect(loadVerifiedDay(root, day.dayId).prompts[0]?.answers).toHaveLength(
      12,
    );
    publishDay(root, { dayId: day.dayId, approvedBy: "owner" });
    const out = DaySchema.parse(
      JSON.parse(readFileSync(`${d.days}/${day.dayId}.json`, "utf8")),
    );
    expect(out.prompts[0]?.answers.some((a) => a.id === "a13")).toBe(false);
  });

  it("refuses a report edited after verify (dropped entries cannot be removed)", () => {
    const root = tmpRoot();
    const { d, day } = stage(root);
    const file = `${d.stagingReports}/${day.dayId}.json`;
    const r = JSON.parse(readFileSync(file, "utf8"));
    r.dropped = [
      { code: "source_failed", promptId: "x", answerId: "y", message: "m" },
    ];
    writeJsonInside(d.staging, file, r);
    expect(() => loadVerifiedDay(root, day.dayId)).toThrow(
      /edited after verify/,
    );
    r.dropped = [];
    r.providers = [];
    writeJsonInside(d.staging, file, r);
    expect(() => loadVerifiedDay(root, day.dayId)).toThrow(/non-empty/);
    writeJsonInside(d.staging, file, { not: "a report" });
    expect(() => loadVerifiedDay(root, day.dayId)).toThrow(/missing fields/);
  });

  it("validates the day id and requires the id in the files to match", () => {
    const root = tmpRoot();
    stage(root);
    expect(() => loadVerifiedDay(root, "../days/x")).toThrow(
      /not a valid day id/,
    );
    expect(() => loadVerifiedDay(root, "2026-13-45")).toThrow(
      /not a valid day id/,
    );
    const d = dirs(root);
    const day = testDay({ dayId: "2026-12-09" });
    for (const p of day.prompts) p.dayId = "2026-12-09";
    // a file named for 2026-12-02 that holds another day
    writeJsonInside(d.staging, `${d.stagingDays}/2026-12-02.json`, day);
    writeJsonInside(d.staging, `${d.stagingReports}/2026-12-02.json`, {});
    expect(() => loadVerifiedDay(root, "2026-12-02")).toThrow();
    expect(() =>
      publishDay(root, { dayId: "2026-12-02", approvedBy: "o" }),
    ).toThrow();
  });

  it("refuses when nothing is staged", () => {
    expect(() =>
      publishDay(tmpRoot(), { dayId: "2026-12-01", approvedBy: "o" }),
    ).toThrow(/no staged/);
  });
});

describe("the bank cap on the published days (P2-40)", () => {
  /** The checkouts that may hold the private content: this one, then the main checkout from a worktree. */
  const contentRoots = (): string[] => {
    const here = defaultRoot;
    const roots = [here];
    const main = resolve(here, "..", "..");
    if (main !== here && existsSync(resolve(main, "content"))) roots.push(main);
    return roots;
  };

  // The private published days live in content/ of the checkout the run
  // started in; inside a git worktree that is the main checkout, two levels
  // above the worktree root. A day without its file skips its case.
  const dayFile = (dayId: string): string | null => {
    for (const root of contentRoots()) {
      const f = resolve(root, "content", "days", `${dayId}.json`);
      if (existsSync(f)) return f;
    }
    return null;
  };

  // The D1 bank has been stale since its first pre-P2-38 load, so every
  // published day can meet a row stored above the tier the day now carries.
  // One stale row per day proves the cap holds live, per day.
  for (const dayId of ["2026-12-02", "2026-12-03", "2026-12-04"]) {
    it(`a stale bank row stored above the day's tier cannot lift a score on ${dayId}`, async () => {
      const f = dayFile(dayId);
      if (f === null) return; // no private content in this checkout
      const day = DaySchema.parse(JSON.parse(readFileSync(f, "utf8")));
      const p = day.prompts[0];
      if (!p) throw new Error("fixture");
      const answer = p.answers.find((a) => a.tier !== "frontier");
      if (!answer) throw new Error("fixture");
      const deps = makeDeps({
        bank: {
          get: async () => ({
            promptId: p.id,
            norm: "zzz-stale-bank-row",
            outcome: {
              kind: "scored" as const,
              tier: "frontier" as const,
              matchedAnswerId: answer.id,
            },
          }),
        },
      });
      const o = await scoreAnswer(
        { prompt: p, rawAnswer: "zzz-stale-bank-row" },
        deps,
      );
      expect(o).toMatchObject({
        status: "scored",
        tier: answer.tier,
        matched: { id: answer.id },
        provenance: { scoredBy: "bank" },
      });
      expect(deps.provider.calls).toHaveLength(0);
    });
  }
});

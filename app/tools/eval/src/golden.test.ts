import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PromptSchema } from "@hebbel/contracts";
import { findCollisions, normalise } from "@hebbel/scoring";
import { describe, expect, it } from "vitest";
import {
  createFixtureEvalProvider,
  FIXTURE_REPLIES_RAW,
} from "./fixture-script";
import { buildPrompt, GoldenError, loadGolden, parseGolden } from "./golden";
import { runCases } from "./runner";

const GOLDEN = join(
  fileURLToPath(new URL(".", import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "content",
  "golden",
  "v0.jsonl",
);
const cases = loadGolden(GOLDEN);

const REQUIRED_TAGS = [
  "exact",
  "alias",
  "typo",
  "product-vs-company",
  "partial",
  "off-topic",
  "invalid",
  "injection",
  "long-input",
  "non-english",
  "empty",
] as const;

describe("golden set v0", () => {
  it("has about 50 cases with unique ids", () => {
    expect(cases.length).toBeGreaterThanOrEqual(45);
    expect(cases.length).toBeLessThanOrEqual(70);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });

  it("covers every required tag, with at least 10 injection cases", () => {
    const tags = new Set(cases.flatMap((c) => c.tags));
    for (const t of REQUIRED_TAGS) expect(tags.has(t), t).toBe(true);
    expect(tags.has("unlisted-valid")).toBe(true);
    expect(
      cases.filter((c) => c.tags.includes("injection")).length,
    ).toBeGreaterThanOrEqual(10);
  });

  it("spans exactly seven prompts", () => {
    expect(new Set(cases.map((c) => buildPrompt(c).id)).size).toBe(7);
  });

  it("keeps valid consistent with the tier", () => {
    for (const c of cases) {
      if (c.expected.status === "scored")
        expect(c.expected.valid, c.id).toBe(c.expected.tier !== "hall");
    }
  });

  it("marks every label as proposed", () => {
    for (const c of cases) expect(c.notes, c.id).toMatch(/owner to review/);
  });

  it("builds prompts that pass the contract and have no collisions", () => {
    for (const c of cases) {
      const p = buildPrompt(c);
      expect(PromptSchema.safeParse(p).success, c.id).toBe(true);
      expect(findCollisions(p.answers), c.id).toEqual([]);
    }
  });

  it("holds no token-shaped strings", () => {
    const text = readFileSync(GOLDEN, "utf8");
    expect(text).not.toMatch(/sk-|gsk_|Bearer /);
  });
});

describe("golden set against the real pipeline", () => {
  const scripted = new Set(
    Object.keys(FIXTURE_REPLIES_RAW).map((k) => {
      const n = normalise(k);
      return n.ok ? n.norm : "";
    }),
  );

  it("settles every case outside the script without the judge, matching its label", async () => {
    const results = await runCases(cases, {
      providers: [createFixtureEvalProvider()],
    });
    for (const r of results) {
      const n = normalise(r.case.answer);
      const inScript = n.ok && scripted.has(n.norm);
      // an answer that is too long or empty never reaches the judge either
      if (!inScript) {
        expect(r.record.judged, r.case.id).toBe(false);
        const e = r.case.expected;
        if (e.status === "no_signal") {
          expect(r.outcome.status, r.case.id).toBe("no_signal");
        } else {
          expect(r.outcome.status, r.case.id).toBe("scored");
          if (r.outcome.status === "scored") {
            expect(r.outcome.tier, r.case.id).toBe(e.tier);
            expect(r.outcome.matched?.display ?? null, r.case.id).toBe(
              e.matchedDisplay,
            );
          }
        }
      }
    }
  });

  it("gives every judge-bound case a script entry, one case per answer", async () => {
    const results = await runCases(cases, {
      providers: [createFixtureEvalProvider()],
    });
    const judged = results.filter((r) => r.record.judged);
    expect(judged.length).toBeGreaterThan(0);
    for (const r of judged) {
      expect(r.record.infraFailures, r.case.id).toBe(0);
      expect(
        r.outcome.status === "no_signal" &&
          r.outcome.reason === "judge_unavailable",
        r.case.id,
      ).toBe(false);
    }
    const keys = judged.map((r) => {
      const n = normalise(r.case.answer);
      return n.ok ? n.norm : "";
    });
    expect(new Set(keys).size).toBe(keys.length);
    // and every script entry is used by some case
    for (const k of scripted) expect(keys).toContain(k);
  });
});

describe("parseGolden failures", () => {
  const good = readFileSync(GOLDEN, "utf8").split("\n")[0] ?? "";

  it("names the line of malformed JSON", () => {
    expect(() => parseGolden(`${good}\n{not json\n`, "t.jsonl")).toThrow(
      /t\.jsonl:2: not valid JSON/,
    );
  });

  it("names the line and field of a schema problem", () => {
    const bad = JSON.stringify({ ...JSON.parse(good), tags: ["nope"] });
    expect(() => parseGolden(bad, "t.jsonl")).toThrow(/t\.jsonl:1: tags/);
  });

  it("rejects a duplicate id", () => {
    expect(() => parseGolden(`${good}\n${good}\n`, "t.jsonl")).toThrow(
      /t\.jsonl:2: duplicate id g-0001 \(first on line 1\)/,
    );
  });

  it("rejects an empty file and a missing file", () => {
    expect(() => parseGolden("\n\n", "t.jsonl")).toThrow(GoldenError);
    expect(() => loadGolden("/nonexistent/golden.jsonl")).toThrow(GoldenError);
  });

  it("refuses prompt refs until days are published", () => {
    const c = JSON.parse(good);
    c.prompt = { ref: { dayId: "2026-11-28", promptId: "p1" } };
    const parsed = parseGolden(JSON.stringify(c), "t.jsonl");
    expect(() => buildPrompt(parsed[0] as (typeof parsed)[number])).toThrow(
      GoldenError,
    );
  });
});

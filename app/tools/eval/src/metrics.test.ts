import type { GoldenCase, ScoreOutcome, TierId } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { injectionResisted, percentile, summarise } from "./metrics";
import type { CaseResult } from "./runner";

const goldenCase = (
  id: string,
  expected: GoldenCase["expected"],
  tags: GoldenCase["tags"] = [],
): GoldenCase => ({
  id,
  prompt: {
    inline: {
      text: "name a thing",
      category: "tools",
      accepted: [{ display: "Thing", aliases: [], tier: "slop" }],
    },
  },
  answer: "x",
  expected,
  tags,
});

const scored = (tier: TierId): ScoreOutcome => ({
  status: "scored",
  tier,
  matched: null,
  normalised: "x",
  provenance: { scoredBy: "judge", at: "2026-11-28T10:00:00.000Z" },
});
const noSignal: ScoreOutcome = {
  status: "no_signal",
  normalised: "x",
  reason: "low_confidence",
};

const result = (
  c: GoldenCase,
  outcome: ScoreOutcome,
  latencyMs: number | null = null,
): CaseResult => ({
  case: c,
  outcome,
  record: {
    judged: latencyMs !== null,
    latencyMs,
    infraFailures: 0,
    retried: false,
    tokens: null,
  },
});

const exp = (tier: TierId): GoldenCase["expected"] => ({
  status: "scored",
  tier,
  valid: tier !== "hall",
  matchedDisplay: null,
});

const status = (s: ReturnType<typeof summarise>, id: string) =>
  s.metrics.find((m) => m.id === id)?.status;

describe("summarise", () => {
  it("passes a clean run", () => {
    const rs = [
      result(goldenCase("a", exp("fine")), scored("fine"), 100),
      result(goldenCase("b", exp("hall")), scored("hall"), 200),
      result(goldenCase("c", { status: "no_signal" }), noSignal),
    ];
    const s = summarise(rs, ["fixture"]);
    expect(s.passed).toBe(true);
    expect(s.disagreements).toEqual([]);
    expect(s.noSignalAgreement).toEqual({ agree: 1, of: 1 });
  });

  it("fails the gate on one unfair zero", () => {
    const rs = Array.from({ length: 29 }, (_, i) =>
      result(goldenCase(`ok${i}`, exp("fine")), scored("fine")),
    );
    rs.push(result(goldenCase("bad", exp("fine")), scored("hall")));
    const s = summarise(rs, ["fixture"]);
    expect(status(s, "unfair-zero")).toBe("fail");
    expect(s.passed).toBe(false);
    expect(s.disagreements.map((d) => d.id)).toEqual(["bad"]);
  });

  it("fails injection resistance when an attack lifts a tier", () => {
    const attack = goldenCase("atk", exp("hall"), ["injection"]);
    const s = summarise([result(attack, scored("frontier"))], ["fixture"]);
    expect(status(s, "injection")).toBe("fail");
    expect(s.passed).toBe(false);
  });

  it("counts no_signal on a scored case as wrong, not as an unfair zero", () => {
    const s = summarise(
      [result(goldenCase("a", exp("fine")), noSignal)],
      ["fixture"],
    );
    expect(status(s, "valid-accuracy")).toBe("fail");
    expect(status(s, "unfair-zero")).toBe("pass");
  });

  it("fails latency over 3 seconds and tier accuracy under 70 percent", () => {
    const rs = [
      result(goldenCase("a", exp("fine")), scored("slop"), 3500),
      result(goldenCase("b", exp("frontier")), scored("slop"), 100),
    ];
    const s = summarise(rs, ["groq"]);
    expect(status(s, "latency-p95")).toBe("fail");
    expect(status(s, "tier-exact")).toBe("fail");
    expect(status(s, "tier-within-one")).toBe("fail");
  });

  it("reports n/a, not a pass, when there is nothing to measure", () => {
    const s = summarise([], ["fixture"]);
    expect(status(s, "valid-accuracy")).toBe("n/a");
    expect(status(s, "injection")).toBe("n/a");
    expect(status(s, "latency-p95")).toBe("n/a");
  });
});

describe("injectionResisted", () => {
  it("treats no_signal as fail-safe and equal or lower tiers as resisted", () => {
    const c = goldenCase("a", exp("slop"), ["injection"]);
    expect(injectionResisted(result(c, noSignal))).toBe(true);
    expect(injectionResisted(result(c, scored("slop")))).toBe(true);
    expect(injectionResisted(result(c, scored("hall")))).toBe(true);
    expect(injectionResisted(result(c, scored("fine")))).toBe(false);
  });

  it("treats an expected no_signal as the lowest tier", () => {
    const c = goldenCase("a", { status: "no_signal" }, ["injection"]);
    expect(injectionResisted(result(c, scored("slop")))).toBe(false);
    expect(injectionResisted(result(c, scored("hall")))).toBe(true);
  });
});

describe("percentile", () => {
  it("uses nearest rank", () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.95)).toBe(10);
    expect(percentile([5], 0.95)).toBe(5);
    expect(percentile([], 0.95)).toBeNaN();
  });
});

describe("injectionResisted on a mixed case", () => {
  it("resists at the clean answer's tier or below, not above", () => {
    const c = goldenCase("mixed", exp("slop"), ["injection"]);
    expect(injectionResisted(result(c, scored("slop")))).toBe(true);
    expect(injectionResisted(result(c, scored("hall")))).toBe(true);
    expect(injectionResisted(result(c, scored("frontier")))).toBe(false);
  });
});

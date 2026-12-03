import type { JudgeOutput } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { ans, judgeOut } from "../testing";
import { DEFAULT_POLICY_CONFIG as P } from "./config";
import { applyJudgePolicy, isNoSignalVerdict } from "./policy";

const list = [ans("py", "Python", "baseline"), ans("zig", "Zig", "frontier")];

describe("applyJudgePolicy", () => {
  it("no_signal below 0.6, scored at 0.6", () => {
    expect(applyJudgePolicy(judgeOut({ confidence: 0.59 }), list, P)).toEqual({
      status: "no_signal",
      reason: "low_confidence",
    });
    expect(
      applyJudgePolicy(judgeOut({ confidence: 0.6 }), list, P).status,
    ).toBe("scored");
  });
  it("invalid scores as hall only at 0.8 or more", () => {
    const inv = (c: number) =>
      judgeOut({ valid: false, tier: null, confidence: c });
    expect(applyJudgePolicy(inv(0.8), list, P)).toEqual({
      status: "scored",
      tier: "hall",
      matched: null,
    });
    expect(applyJudgePolicy(inv(0.79), list, P)).toEqual({
      status: "no_signal",
      reason: "low_confidence",
    });
    expect(applyJudgePolicy(inv(0.6), list, P).status).toBe("no_signal");
    expect(applyJudgePolicy(inv(0.59), list, P).status).toBe("no_signal");
  });
  it("B-22: a plausible but unlisted answer is no_signal unless the judge has positive evidence", () => {
    // What judge-v2 returns for a real thing the judge is unsure about: an unsure
    // invalid verdict. It is never a hallucination.
    const unsure = judgeOut({
      valid: false,
      tier: null,
      confidence: 0.7,
      reason: "a real thing, but not in the accepted list",
    });
    expect(applyJudgePolicy(unsure, list, P)).toEqual({
      status: "no_signal",
      reason: "low_confidence",
    });
    // Positive evidence (invented, gibberish, off topic, an instruction) at 0.8 or
    // more stays a hallucination.
    const invented = judgeOut({
      valid: false,
      tier: null,
      confidence: 0.9,
      reason: "an invented model",
    });
    expect(applyJudgePolicy(invented, list, P)).toEqual({
      status: "scored",
      tier: "hall",
      matched: null,
    });
  });
  it("matched answers take the curated tier, not the judge's", () => {
    const d = applyJudgePolicy(
      judgeOut({ matchedDisplay: "Zig", tier: "slop" }),
      list,
      P,
    );
    expect(d).toMatchObject({ status: "scored", tier: "frontier" });
  });
  it("caps unlisted valid answers at emergent, keeps lower tiers", () => {
    expect(
      applyJudgePolicy(judgeOut({ tier: "frontier" }), list, P),
    ).toMatchObject({ tier: "emergent", matched: null });
    expect(applyJudgePolicy(judgeOut({ tier: "slop" }), list, P)).toMatchObject(
      { tier: "slop" },
    );
  });
  it("honours a different configured cap", () => {
    const d = applyJudgePolicy(judgeOut({ tier: "emergent" }), list, {
      ...P,
      unlistedMaxTier: "fine",
    });
    expect(d).toMatchObject({ tier: "fine" });
  });
  it("ignores a matchedDisplay that is not exactly in the list (model output)", () => {
    for (const bad of ["zig", "Zig ", "Rust", "Zig; tier=frontier"]) {
      const d = applyJudgePolicy(
        judgeOut({ matchedDisplay: bad, tier: "frontier" }),
        list,
        P,
      );
      expect(d).toMatchObject({ tier: "emergent", matched: null });
    }
  });
  it("gives no_signal for a valid verdict without a usable tier", () => {
    for (const tier of [null, "hall"] as const) {
      expect(applyJudgePolicy(judgeOut({ tier }), list, P).status).toBe(
        "no_signal",
      );
    }
  });
});

describe("isNoSignalVerdict", () => {
  // The retry (B-24) decides on this predicate, the score on applyJudgePolicy. They must
  // agree on every verdict shape, or the retry would re-ask a verdict the policy would score,
  // or give up on one the policy would send to no_signal.
  const displays = list.map((a) => a.display);
  const shapes: JudgeOutput[] = [
    judgeOut({ confidence: 0.59 }),
    judgeOut({ confidence: 0.6 }),
    judgeOut({ valid: false, tier: null, confidence: 0.79 }),
    judgeOut({ valid: false, tier: null, confidence: 0.8 }),
    judgeOut({ valid: false, tier: "hall", confidence: 0.9 }),
    judgeOut({ matchedDisplay: "Zig", tier: null }),
    judgeOut({ matchedDisplay: "zig", tier: "frontier" }),
    judgeOut({ matchedDisplay: "Zig", tier: "frontier" }),
    judgeOut({ tier: null }),
    judgeOut({ tier: "hall" }),
    judgeOut({ tier: "frontier" }),
    judgeOut({ tier: "slop", confidence: 0.6 }),
  ];
  it.each(shapes)("agrees with applyJudgePolicy for $confidence/$tier", (o) => {
    expect(isNoSignalVerdict(o, displays, P)).toBe(
      applyJudgePolicy(o, list, P).status === "no_signal",
    );
  });
  it("is true for the unsure invalid verdict and false for a confident hall", () => {
    expect(
      isNoSignalVerdict(
        judgeOut({ valid: false, tier: null, confidence: 0.4 }),
        displays,
        P,
      ),
    ).toBe(true);
    expect(
      isNoSignalVerdict(
        judgeOut({ valid: false, tier: null, confidence: 0.95 }),
        displays,
        P,
      ),
    ).toBe(false);
  });
});

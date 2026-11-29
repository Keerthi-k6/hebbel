import { describe, expect, it } from "vitest";
import { type OutageReply, outageVoid } from "./outage";

const outage = (
  reason:
    | "unrecognised"
    | "low_confidence"
    | "judge_unavailable"
    | "budget_exhausted",
): OutageReply => ({
  kind: "no_signal",
  reason,
});
const counted: OutageReply = { kind: "no_signal", reason: "unrecognised" };
const scored: OutageReply = { kind: "scored" };
const locked: OutageReply = { kind: "locked" };

describe("outageVoid", () => {
  it("is false when nothing was sent at all (a plain timeout)", () => {
    expect(outageVoid([])).toBe(false);
  });

  it("is true when the last reply was an outage, for both reasons", () => {
    expect(outageVoid([outage("judge_unavailable")])).toBe(true);
    expect(outageVoid([outage("budget_exhausted")])).toBe(true);
    expect(outageVoid([counted, outage("judge_unavailable")])).toBe(true);
    expect(
      outageVoid([outage("judge_unavailable"), outage("budget_exhausted")]),
    ).toBe(true);
  });

  it("is false after a counted no_signal reply", () => {
    expect(outageVoid([outage("judge_unavailable"), counted])).toBe(false);
    expect(outageVoid([counted])).toBe(false);
  });

  it("is false after a scored or locked reply", () => {
    expect(outageVoid([scored])).toBe(false);
    expect(outageVoid([locked])).toBe(false);
    expect(outageVoid([outage("budget_exhausted"), scored])).toBe(false);
    expect(outageVoid([outage("budget_exhausted"), locked])).toBe(false);
  });

  it("is false for the low_confidence and unrecognised reasons on their own", () => {
    expect(outageVoid([outage("low_confidence")])).toBe(false);
    expect(outageVoid([outage("unrecognised")])).toBe(false);
  });
});

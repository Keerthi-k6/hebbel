import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY_CONFIG as P } from "./config";
import { digitsOf, matchFuzzyGuarded } from "./fuzzy-guard";

const a = (id: string, display: string, aliases: string[] = []) => ({
  id,
  display,
  aliases,
});
const L = P.fuzzyMaxDistance;

describe("digit guard (D-007)", () => {
  const gpt = [a("g4", "gpt-4")];
  it("blocks a differing digit", () => {
    expect(matchFuzzyGuarded("gpt-5", gpt, L, true)).toBeNull();
  });
  it("blocks an added digit", () => {
    expect(matchFuzzyGuarded("gpt-44", gpt, L, true)).toBeNull();
  });
  it("blocks a missing digit", () => {
    expect(matchFuzzyGuarded("gpt-", gpt, L, true)).toBeNull();
    expect(
      matchFuzzyGuarded("python", [a("p", "python3")], L, true),
    ).toBeNull();
  });
  it("the option off restores plain fuzzy", () => {
    expect(matchFuzzyGuarded("gpt-5", gpt, L, false)?.answer.id).toBe("g4");
  });
  it("still allows a letter typo with the same digits", () => {
    expect(matchFuzzyGuarded("gtp-4", gpt, L, true)?.answer.id).toBe("g4");
  });
  it("an alias with the right digits still matches fuzzily", () => {
    const x = [a("g", "generative pre-trained transformer 4", ["gpt-4"])];
    expect(matchFuzzyGuarded("gpt 4", x, L, true)?.answer.id).toBe("g");
  });
  it("a blocked form does not take part in a tie", () => {
    const x = [a("g4", "gpt-4"), a("ga", "gpt-a")];
    expect(matchFuzzyGuarded("gpt-b", x, L, true)?.answer.id).toBe("ga");
    expect(matchFuzzyGuarded("gpt-b", x, L, false)).toBeNull();
  });
  it("digitsOf keeps order", () => {
    expect(digitsOf("gpt-4o mini 2")).toBe("42");
  });
});

describe("fuzzy limit band uses the input length, not the answer length", () => {
  it("3-character input never fuzzes against a longer answer", () => {
    expect(matchFuzzyGuarded("jav", [a("j", "java")], L, true)).toBeNull();
  });
  it("7-character input gets 1 edit even against an 8-character answer", () => {
    // distance 2 from "pytorchs" would need the long band, which a 7-char input lacks
    expect(
      matchFuzzyGuarded("pytrchs", [a("p", "pytorchs")], L, true)?.distance,
    ).toBe(1);
    expect(
      matchFuzzyGuarded("pytrch", [a("p", "pytorchs")], L, true),
    ).toBeNull();
    expect(
      matchFuzzyGuarded("pyrchs", [a("p", "pytorchs")], L, true),
    ).toBeNull();
  });
  it("8-character input gets 2 edits even against a 7-character answer", () => {
    // input "pytorchx" (8) vs "pytrch" (6): distance 2, allowed by the input's band
    expect(
      matchFuzzyGuarded("pytorchx", [a("p", "pytrch")], L, true)?.distance,
    ).toBe(2);
    // 7-character input, same answer at distance 1 only; at distance 2 it is refused
    expect(
      matchFuzzyGuarded("pytorch", [a("p", "pytrch")], L, true)?.distance,
    ).toBe(1);
    expect(
      matchFuzzyGuarded("pytorcx", [a("p", "pytrch")], L, true),
    ).toBeNull();
  });
});

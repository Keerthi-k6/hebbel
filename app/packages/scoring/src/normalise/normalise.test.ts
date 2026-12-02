import type { Normalise } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { normalise } from "./normalise";

const ok = (norm: string) => ({ ok: true, norm });

describe("normalise", () => {
  const table: Array<[string, string, string]> = [
    ["C++", "c++", "plus signs survive"],
    ["c#", "c#", "hash survives"],
    [".NET", ".net", "leading dot before a letter survives"],
    ["Node.js", "node.js", "inner dot survives"],
    ["GPT-4o", "gpt-4o", "inner hyphen survives"],
    ["  ( c# )  ", "c#", "strips around, trims again"],
    ["c++ !", "c++", "strips punctuation after kept plus signs"],
    ["c++.", "c++", "trailing dot after plus signs goes"],
    ["Node.js.", "node.js", "trailing dot goes"],
    ["...hello...", "hello", "dots at the ends go"],
    ["#hashtag", "hashtag", "leading hash goes"],
    ["++", "", "plus signs without a word are not kept"],
    ["Café", "café", "accents are kept"],
    ["Café", "café", "NFKC composes"],
    ["ＧＰＴ－４ｏ", "gpt-4o", "full-width"],
    ["Ｃ＋＋", "c++", "full-width plus signs"],
    ["a    b \t c", "a b c", "collapses spaces"],
    ["🙂 Claude 🎉", "claude", "emoji at the ends go"],
    ["a 🙂 b", "a 🙂 b", "emoji inside stays"],
    ["love ❤️", "love", "emoji with variation selector goes"],
    ["Rock & Roll", "rock and roll", "ampersand"],
    ["a&b", "a and b", "ampersand always gets spaces"],
    ["&", "and", "lone ampersand is the word and"],
  ];
  for (const [raw, want, why] of table) {
    it(`${JSON.stringify(raw)} -> ${JSON.stringify(want)} (${why})`, () => {
      const r = normalise(raw);
      if (want === "") expect(r).toEqual({ ok: false, reason: "empty" });
      else expect(r).toEqual(ok(want));
    });
  }

  it("rejects empty and whitespace", () => {
    expect(normalise("")).toEqual({ ok: false, reason: "empty" });
    expect(normalise("   \t ")).toEqual({ ok: false, reason: "empty" });
  });

  it("rejects punctuation-only and emoji-only", () => {
    expect(normalise("?!...")).toEqual({ ok: false, reason: "empty" });
    expect(normalise("🙂🙂")).toEqual({ ok: false, reason: "empty" });
  });

  it("accepts 60 characters and rejects 61", () => {
    expect(normalise("a".repeat(60))).toEqual(ok("a".repeat(60)));
    expect(normalise("a".repeat(61))).toEqual({
      ok: false,
      reason: "too_long",
    });
  });

  it("measures length after normalising: ampersand pushes 60 over", () => {
    const raw = `${"a".repeat(58)}&b`; // 60 raw, 58 + 5 after
    expect(raw.length).toBe(60);
    expect(normalise(raw)).toEqual({ ok: false, reason: "too_long" });
  });

  it("measures length after normalising: spaces and ends do not count", () => {
    const raw = `   ${"a".repeat(30)}      ${"b".repeat(29)}  !!! `;
    expect(raw.length).toBeGreaterThan(60);
    expect(normalise(raw).ok).toBe(true);
  });

  it("is idempotent", () => {
    for (const [raw] of table) {
      const r = normalise(raw);
      if (r.ok) expect(normalise(r.norm)).toEqual(r);
    }
  });

  it("fits the contract's Normalise type", () => {
    const f: Normalise = normalise;
    expect(f("X")).toEqual(ok("x"));
  });
});

import { describe, expect, it } from "vitest";
import { editDistance } from "./distance";
import { findCollisions, matchExact } from "./exact";
import { matchFuzzy, maxDistanceFor } from "./fuzzy";

const a = (id: string, display: string, aliases: string[] = []) => ({
  id,
  display,
  aliases,
});

describe("editDistance", () => {
  it("counts one transposition as 1", () => {
    expect(editDistance("pyhton", "python", 2)).toBe(1);
  });
  it("counts insert, delete, substitute", () => {
    expect(editDistance("cat", "cats", 2)).toBe(1);
    expect(editDistance("cats", "cat", 2)).toBe(1);
    expect(editDistance("cat", "cut", 2)).toBe(1);
  });
  it("stops above the cap", () => {
    expect(editDistance("abcdef", "uvwxyz", 2)).toBe(3);
    expect(editDistance("a", "abcdef", 2)).toBe(3);
  });
  it("is 0 for equal strings", () => {
    expect(editDistance("same", "same", 0)).toBe(0);
  });
});

describe("matchExact", () => {
  const answers = [
    a("py", "Python", ["py", "Python 3"]),
    a("cpp", "C++", ["cplusplus"]),
    a("net", ".NET", ["dotnet"]),
  ];
  it("matches display as exact", () => {
    expect(matchExact("python", answers)).toMatchObject({ kind: "exact" });
    expect(matchExact("c++", answers)?.answer.id).toBe("cpp");
    expect(matchExact(".net", answers)?.answer.id).toBe("net");
  });
  it("matches aliases as alias, normalising the alias first", () => {
    const m = matchExact("python 3", answers);
    expect(m?.kind).toBe("alias");
    expect(m?.answer.id).toBe("py");
  });
  it("returns null for no match", () => {
    expect(matchExact("rust", answers)).toBeNull();
  });
  it("skips aliases that cannot be normalised", () => {
    const list = [a("x", "Xylo", ["", "!!!", "z".repeat(61)])];
    expect(matchExact("xylo", list)?.kind).toBe("exact");
    expect(matchExact("", list)).toBeNull();
  });
  it("returns null when two answers share a form", () => {
    const list = [a("one", "Alpha", ["shared"]), a("two", "Beta", ["Shared."])];
    expect(matchExact("shared", list)).toBeNull();
    expect(findCollisions(list)).toEqual([
      { norm: "shared", answerIds: ["one", "two"] },
    ]);
  });
  it("finds no collisions in a clean list", () => {
    expect(findCollisions(answers)).toEqual([]);
  });
});

describe("matchFuzzy", () => {
  const answers = [a("py", "Python", ["pythonista"]), a("rust", "Rustacean")];
  it("sets limits by length at the boundaries", () => {
    expect(maxDistanceFor("abc")).toBe(0);
    expect(maxDistanceFor("abcd")).toBe(1);
    expect(maxDistanceFor("abcdefg")).toBe(1);
    expect(maxDistanceFor("abcdefgh")).toBe(2);
  });
  it("matches a transposition", () => {
    expect(matchFuzzy("pyhton", answers)).toMatchObject({
      kind: "fuzzy",
      distance: 1,
    });
    expect(matchFuzzy("pyhton", answers)?.answer.id).toBe("py");
  });
  it("does not fuzz 3 characters or fewer", () => {
    expect(matchFuzzy("gpx", [a("g", "gpt")])).toBeNull();
  });
  it("allows 1 edit at 4 to 7 characters but not 2", () => {
    expect(matchFuzzy("rubyy", [a("r", "ruby")])?.answer.id).toBe("r");
    expect(matchFuzzy("rubyyy", [a("r", "ruby")])).toBeNull();
  });
  it("allows 2 edits at 8 or more characters but not 3", () => {
    const list = [a("t", "tensorflow")];
    expect(matchFuzzy("tensorflw", list)?.answer.id).toBe("t");
    expect(matchFuzzy("tensrflw", list)?.answer.id).toBe("t");
    expect(matchFuzzy("tensrfl", list)).toBeNull();
  });
  it("matches against aliases too", () => {
    expect(matchFuzzy("pythonsta", answers)?.answer.id).toBe("py");
  });
  it("returns null on a tie between two answers", () => {
    const list = [a("a", "bread"), a("b", "tread")];
    expect(matchFuzzy("dread", list)).toBeNull();
  });
  it("a closer answer beats a farther one", () => {
    const list = [a("a", "tensorflow"), a("b", "tensorf")];
    expect(matchFuzzy("tensorflw", list)?.answer.id).toBe("a");
  });
  it("several forms of one answer are not a tie", () => {
    const list = [a("a", "javascript", ["javascripts"])];
    expect(matchFuzzy("javascriptz", list)?.answer.id).toBe("a");
  });
  it("takes custom limits", () => {
    expect(
      matchFuzzy("gpx", [a("g", "gpt")], { short: 1, medium: 1, long: 2 })
        ?.answer.id,
    ).toBe("g");
  });
  it("returns null for far-off input", () => {
    expect(matchFuzzy("completely different", answers)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { cleanNote } from "./sanitise";

/** Builds a string from code points: escapes of invisible characters do not survive formatting. */
const cp = (...codes: number[]): string => String.fromCodePoint(...codes);

describe("cleanNote", () => {
  it("passes an ordinary note through unchanged", () => {
    expect(cleanNote("should be baseline")).toBe("should be baseline");
  });

  it("removes C0 and C1 control characters", () => {
    const note = `a${cp(0)}b${cp(7)}c${cp(9)}d${cp(10)}e${cp(0x7f)}f${cp(0x9f)}g`;
    expect(cleanNote(note)).toBe("abcdefg");
  });

  it("removes the line separators U+2028 and U+2029", () => {
    expect(cleanNote(`a${cp(0x2028)}b${cp(0x2029)}c`)).toBe("abc");
  });

  it("strips bidi marks, overrides and isolates inside a sentence", () => {
    expect(cleanNote(`left${cp(0x200e)} right${cp(0x200f)}`)).toBe(
      "left right",
    );
    expect(cleanNote(`score ${cp(0x202e)}321${cp(0x202c)} ok`)).toBe(
      "score 321 ok",
    );
    expect(cleanNote(`${cp(0x2066)}embed${cp(0x2069)}ded`)).toBe("embedded");
  });

  it("strips zero-width characters and the byte order mark", () => {
    expect(
      cleanNote(
        `zero${cp(0x200b)}${cp(0x200c)}${cp(0x200d)} width${cp(0xfeff)}`,
      ),
    ).toBe("zero width");
  });

  it("collapses runs of whitespace and trims", () => {
    expect(cleanNote(`  a  ${cp(0xa0)}  b  `)).toBe("a b");
  });

  it("returns null for a note made only of hostile characters (failure path)", () => {
    expect(
      cleanNote(
        cp(
          0x200e,
          0x200f,
          0x202a,
          0x202e,
          0x2066,
          0x2069,
          0x200b,
          0x200c,
          0x200d,
          0xfeff,
          0,
          0x7f,
        ),
      ),
    ).toBeNull();
    expect(cleanNote("   ")).toBeNull();
    expect(cleanNote("")).toBeNull();
  });

  it("only ever shortens: a note at the schema limit cleans below it", () => {
    const atLimit = `${"a".repeat(270)}${cp(0x200b).repeat(10)}`;
    expect(atLimit).toHaveLength(280);
    expect(cleanNote(atLimit)).toBe("a".repeat(270));
  });
});

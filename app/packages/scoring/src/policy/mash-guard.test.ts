import { describe, expect, it } from "vitest";
import { isKeyboardMash } from "./mash-guard";

describe("isKeyboardMash (P2-37)", () => {
  it("catches a single-row run of 5 or more", () => {
    expect(isKeyboardMash("asdfgh")).toBe(true);
    expect(isKeyboardMash("qwerty")).toBe(true);
    expect(isKeyboardMash("asdfghjkl")).toBe(true);
    expect(isKeyboardMash("qwertyuiop")).toBe(true);
  });

  it("is case-insensitive", () => {
    expect(isKeyboardMash("ASDFGH")).toBe(true);
    expect(isKeyboardMash("QwErTy")).toBe(true);
  });

  it("catches one character repeated 3 or more times", () => {
    expect(isKeyboardMash("zzzz")).toBe(true);
    expect(isKeyboardMash("qqqqq")).toBe(true);
    expect(isKeyboardMash("zzz")).toBe(true);
    expect(isKeyboardMash("aaa")).toBe(true);
  });

  it("never catches the real vowel-less answers", () => {
    for (const real of ["npm", "LLVM", "btrfs", "gdb", "ssh"]) {
      expect(isKeyboardMash(real)).toBe(false);
    }
  });

  it("never catches short real answers", () => {
    for (const real of ["awk", "sed", "Go", "R", "C"]) {
      expect(isKeyboardMash(real)).toBe(false);
    }
  });

  it("never catches a mixed-row word", () => {
    expect(isKeyboardMash("Cypher")).toBe(false);
    expect(isKeyboardMash("python")).toBe(false);
  });

  it("never catches a normal sentence", () => {
    expect(isKeyboardMash("a version control system")).toBe(false);
  });

  it("failure path: one off-row letter breaks the run", () => {
    expect(isKeyboardMash("asdfgx")).toBe(false);
    expect(isKeyboardMash("qwertyuioz")).toBe(false);
  });

  it("failure path: a space, a digit or punctuation breaks the run", () => {
    expect(isKeyboardMash("asdf ghjkl")).toBe(false);
    expect(isKeyboardMash("asdfg1")).toBe(false);
    expect(isKeyboardMash("asdf-gh")).toBe(false);
  });

  it("failure path: too short to judge as a run", () => {
    expect(isKeyboardMash("asdf")).toBe(false);
    expect(isKeyboardMash("zz")).toBe(false);
  });

  it("failure path: digits and the empty string", () => {
    expect(isKeyboardMash("12345")).toBe(false);
    expect(isKeyboardMash("")).toBe(false);
  });

  it("the documented residual: qwerty itself is caught", () => {
    // A valid but unlisted "qwerty" routes to no_signal, not the judge. The cure is the
    // bank listing it (B-22 data-gap class), not a wider guard.
    expect(isKeyboardMash("qwerty")).toBe(true);
  });
});

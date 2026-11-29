import { describe, expect, it } from "vitest";
import { FRAGMENT_SHADER, UNIFORM_NAMES, VERTEX_SHADER } from "./shader";

// The GLSL cannot be compiled in the container. These checks only catch
// typos a real compile would also reject: undeclared uniforms and dead names.
describe("shader source", () => {
  it("declares every uniform the backend sets", () => {
    for (const name of UNIFORM_NAMES) {
      expect(
        new RegExp(`uniform [A-Za-z0-9]+ ${name}\\b`).test(FRAGMENT_SHADER),
        name,
      ).toBe(true);
    }
  });

  it("declares no uniform the backend never sets", () => {
    const declared = [
      ...FRAGMENT_SHADER.matchAll(/uniform [A-Za-z0-9]+ (u[A-Za-z]+)/g),
    ].map((m) => m[1]);
    for (const d of declared)
      expect(
        UNIFORM_NAMES as readonly (string | undefined)[],
        String(d),
      ).toContain(d);
  });

  it("falls back to mediump only when highp is missing", () => {
    expect(FRAGMENT_SHADER).toContain("GL_FRAGMENT_PRECISION_HIGH");
    expect(FRAGMENT_SHADER).toContain("precision mediump float;");
  });

  it("has a main and balanced braces in both stages", () => {
    for (const src of [FRAGMENT_SHADER, VERTEX_SHADER]) {
      expect(src).toContain("void main()");
      expect(src.split("{").length).toBe(src.split("}").length);
    }
  });

  it("uses constant loop bounds, as GLSL ES 1.0 needs", () => {
    for (const m of FRAGMENT_SHADER.matchAll(/for\(int \w+=0;\w+<([^;]+);/g))
      expect(m[1]).toMatch(/^\d+$/);
  });
});

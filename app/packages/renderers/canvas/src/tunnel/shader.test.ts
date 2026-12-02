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

  it("draws the traveller from the face texture, with no black hole", () => {
    expect(FRAGMENT_SHADER).toMatch(
      /uniform sampler2D uWall;uniform sampler2D uFace;/,
    );
    expect(FRAGMENT_SHADER).toContain("texture2D(uFace");
    // The old traveller drew two black eye squares by hand.
    expect(FRAGMENT_SHADER).not.toContain("vec3(0.02,0.08,0.06)");
    expect(UNIFORM_NAMES).toContain("uFace");
  });

  it("leaves no dark disc around the mascot at arrival (D-059b finding 5)", () => {
    // This names what it asserts: the disc-drawing code path is gone at arrival. The GLSL
    // cannot run in the container, so the check is on the source: the darkness that hides
    // the route ahead of the lit depth (the disc around the arrived mascot) must be released
    // as the traveller reaches its arrival size, and never survive unconditionally.
    expect(FRAGMENT_SHADER).toContain(
      "float arrive=smoothstep(0.22,0.34,uTrav);",
    );
    expect(FRAGMENT_SHADER).toContain(
      "c*=mix(mix(0.16,1.0,step(vw,uBuilt)),1.0,arrive);",
    );
    // The old unconditional form, which kept the disc at arrival, is gone.
    expect(FRAGMENT_SHADER).not.toContain("c*=mix(0.16,1.0,step(vw,uBuilt));");
    // The dead-end plug is untouched: a hallucination keeps its darkness.
    expect(FRAGMENT_SHADER).toContain("1.0-uDead*0.85");
  });
});

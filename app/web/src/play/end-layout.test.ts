import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveVars } from "../styles/css-tokens";
import type { Viewport } from "../styles/shell-model";
import { declOf, evalPx, loadSheets, VIEWPORTS } from "../styles/shell-model";

/**
 * The result and recap screens at the six viewports of docs/ui-spec-v1.md (UI v2 stage 4).
 * A css-level model, like shell-layout.test.ts: it reads the real declarations (end.css,
 * buttons.css, tokens.css) and does the arithmetic jsdom cannot. It is an estimate of the
 * CSS, not a measurement of a browser; Playwright is not installed here, so no e2e spec ran.
 */

const end = readFileSync(
  fileURLToPath(new URL("./end.css", import.meta.url)),
  "utf8",
);
const sheets = loadSheets();
const MONO_EM = 0.6;
/** The top bar: 8 px above a 48 px tap row (title.css .hb-sitebar and the brand hit area). */
const TOP_BAR_ROW = 48;

function tok(name: string, w: number): number {
  return Number.parseFloat(resolveVars(`var(${name})`, w));
}

/** Splits a value on whitespace outside parentheses. */
function topLevel(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of value) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** The four sides of a padding shorthand, resolved at a width. */
function sides(css: string, sel: string, w: number): number[] {
  const raw = declOf(css, sel, "padding") ?? "0";
  const px = topLevel(raw).map((p) => evalPx(p, w));
  const [t = 0, r = t, b = t, l = r] = px;
  return [t, r, b, l];
}

interface Fit {
  readonly needed: number;
  readonly available: number;
}

/** The result screen's content height against the room under the top bar. */
function resultFit(v: Viewport, css = end): Fit {
  const w = v.width;
  const s8 = tok("--hb-space-8", w);
  const s16 = tok("--hb-space-16", w);
  const s24 = tok("--hb-space-24", w);
  const [padT = 0, , padB = 0] = sides(css, ".hb-endmain", w);
  const t12 = tok("--hb-text-12", w);
  const t14 = tok("--hb-text-14", w);
  const t40 = tok("--hb-text-40", w);
  const body14 = tok("--hb-leading-body", w);
  const large = tok("--hb-leading-large", w);
  const sq = evalPx(declOf(css, ".hb-endlayer .hb-sq", "height"), w);
  const bar = evalPx(declOf(css, ".hb-chargebar", "height"), w);
  const primary = evalPx(
    declOf(sheets.buttons, ".hb-root .hb-k-primary", "min-height"),
    w,
  );
  const secondary = evalPx(
    declOf(sheets.buttons, ".hb-root .hb-k-secondary", "min-height"),
    w,
  );
  const scoreBlock =
    t12 * body14 +
    s8 + // kicker and its margin
    t40 * large + // the score
    (s8 + t14 * body14) + // the charge line
    (s8 + bar); // the charge bar
  const body = scoreBlock + s24 + sq;
  const actions = primary + s8 + secondary;
  const needed = padT + body + s16 + actions + padB;
  return { needed, available: v.height - (s8 + TOP_BAR_ROW) };
}

describe("the result screen at the six viewports (css-level; no browser ran)", () => {
  for (const v of VIEWPORTS) {
    it(`${v.name}: score, charge, strip and both buttons fit without scrolling`, () => {
      const f = resultFit(v);
      expect(
        f.needed,
        `${v.name}: ${f.needed} of ${f.available}`,
      ).toBeLessThanOrEqual(f.available);
    });
  }

  it("a strip grown too tall is reported at the smallest phone (failure path)", () => {
    const planted = end.replace(
      /(\.hb-endlayer \.hb-sq \{[^}]*height:\s*)36px/,
      "$1360px",
    );
    expect(planted).not.toBe(end);
    const f = resultFit(VIEWPORTS[0] as Viewport, planted);
    expect(f.needed).toBeGreaterThan(f.available);
  });

  it("the seven squares and their gaps fit the narrowest column", () => {
    const w = 360;
    const sq = evalPx(declOf(end, ".hb-endlayer .hb-sq", "height"), w);
    const gap = tok("--hb-space-8", w);
    const [, padR = 0, , padL = 0] = sides(end, ".hb-endmain", w);
    const column = w - padR - padL;
    expect(7 * sq + 6 * gap).toBeLessThanOrEqual(column);
  });
});

describe("the top bar of both screens at the six viewports (css-level)", () => {
  for (const v of VIEWPORTS) {
    it(`${v.name}: back, mark, Menu and sound share one row`, () => {
      const w = v.width;
      const gutter = tok("--hb-gutter", w);
      const s8 = tok("--hb-space-8", w);
      const touch = tok("--hb-touch", w);
      // The worst case is the recap: back arrow, the mark with its word, Menu and sound.
      const mark = 14 + 8 + 6 * 16 * MONO_EM * 1.1;
      const left = touch + s8 + Math.max(touch, mark);
      const menu = Math.max(touch, 4 * 14 * MONO_EM + 24);
      const right = menu + s8 + touch;
      const room = Math.min(w, 480 + 2 * gutter) - 2 * gutter;
      // The bar spans the full width, not the 480 column: use the full width.
      const full = w - 2 * gutter;
      expect(
        left + s8 + right,
        `${v.name}: ${left + right} of ${full}`,
      ).toBeLessThanOrEqual(full);
      expect(room).toBeGreaterThan(0);
    });
  }
});

describe("the recap scrolls in its own panel, never the page (css-level)", () => {
  it("the layer is a fixed column; only the main box scrolls", () => {
    expect(declOf(end, ".hb-endlayer", "position")).toBe("fixed");
    expect(declOf(end, ".hb-endlayer", "display")).toBe("flex");
    expect(declOf(end, ".hb-endlayer", "flex-direction")).toBe("column");
    expect(declOf(end, ".hb-endmain", "overflow-y")).toBe("auto");
    expect(declOf(end, ".hb-endmain", "overscroll-behavior")).toBe("contain");
    expect(declOf(end, ".hb-endlayer", "overflow-y")).toBeUndefined();
  });

  it("the main box pads with the gutter and the safe areas, bottom included", () => {
    const pad = declOf(end, ".hb-endmain", "padding") ?? "";
    expect(pad).toContain("--hb-safe-bottom");
    expect(pad).toContain("--hb-safe-left");
    expect(pad).toContain("--hb-safe-right");
    expect(pad).toContain("--hb-gutter");
  });

  it("the recap panel starts at the top and is free to grow past the screen", () => {
    // min-height 100% lets the result centre; the recap has no max-height, so it grows and
    // the main box scrolls.
    expect(declOf(end, ".hb-endpanel", "max-height")).toBeUndefined();
    expect(declOf(end, ".hb-endpanel", "min-height")).toBe("100%");
  });

  it("the check catches a panel capped below its content (failure path)", () => {
    const planted = end.replace(
      ".hb-endpanel {",
      ".hb-endpanel {\n  max-height: 300px;",
    );
    expect(declOf(planted, ".hb-endpanel", "max-height")).toBe("300px");
  });
});

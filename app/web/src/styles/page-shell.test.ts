import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { VIEWPORTS } from "./shell-model";

/**
 * The reading pages' shell at the six viewports of docs/ui-spec-v1.md (UI v2 stage 5): a
 * css-level model like shell-layout.test.ts. It reads the real declarations (SiteCopy.astro,
 * page-shell.css, global.css, tokens.css) and does the arithmetic jsdom cannot. It is an
 * estimate of the CSS, not a measurement of a browser: Playwright is not installed here, so no
 * browser has drawn these pages.
 */
const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const shellCss = (() => {
  const m = /<style is:global>([\s\S]*?)<\/style>/.exec(
    read("../layouts/SiteCopy.astro"),
  );
  if (!m) throw new Error("SiteCopy.astro has no is:global style block");
  return m[1] ?? "";
})();
const pageCss = read("./page-shell.css");
const globalCss = read("./global.css");
const sources: [string, string][] = [
  ["SiteCopy.astro", shellCss],
  ["page-shell.css", pageCss],
];

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** The value of a property in the first top-level rule whose selector list holds `sel`. */
function declOf(css: string, sel: string, prop: string): string | undefined {
  for (const m of strip(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = (m[1] ?? "").split(",").map((s) => s.trim());
    if (!sels.includes(sel)) continue;
    const v = new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+)`).exec(
      m[2] ?? "",
    )?.[1];
    if (v) return v.trim();
  }
  return undefined;
}

const SPACING = new Set([4, 8, 12, 16, 24, 32, 48]);

/** Every spacing declaration in a sheet: the numbers off the scale (tokens and zero are fine). */
function offScale(css: string): string[] {
  const bad: string[] = [];
  for (const m of strip(css).matchAll(
    /(?:^|[;{\s])((?:margin|padding)(?:-[a-z]+)?|gap|row-gap|column-gap):\s*([^;}]+)/g,
  )) {
    const prop = m[1];
    const value = (m[2] ?? "").replace(/var\(--hb-space-\d+\)/g, "").trim();
    for (const n of value.matchAll(/(-?[\d.]+)(px|rem|em)/g)) {
      const num = Number.parseFloat(n[1] ?? "0");
      // A literal px step that is on the scale is as good as its token (the footer row gap).
      if (num === 0 || (n[2] === "px" && SPACING.has(num))) continue;
      bad.push(`${prop}: ${m[2]?.trim()}`);
      break;
    }
  }
  return bad;
}

/** The global.css rules the reading pages render: the landing panels, the recap frame, the FAQ. */
const pageRules = [...strip(globalCss).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((m) => /\.hb-(landing|rec|faq)/.test(m[1] ?? ""))
  .map((m) => `${m[1]}{${m[2]}}`)
  .join("\n");

const px = (n: number) => `${n}px`;

describe("reading pages use the stage 1 spacing scale (css-level)", () => {
  for (const [name, css] of sources) {
    it(`${name} has no margin, padding or gap outside the scale`, () => {
      expect(offScale(css)).toEqual([]);
    });
  }

  it("so do the landing panels, the recap frame and the FAQ rules in global.css", () => {
    expect(pageRules).toContain(".hb-rec-frame");
    expect(pageRules).toContain(".hb-faq summary");
    expect(offScale(pageRules)).toEqual([]);
  });

  it("the scale check catches an off-scale number (failure path)", () => {
    expect(offScale(".a { padding: 14px; }")).toEqual(["padding: 14px"]);
    expect(offScale(".a { margin: 0 auto; gap: var(--hb-space-8); }")).toEqual(
      [],
    );
    expect(offScale(".a { margin: 1.5rem 0; }")).toEqual(["margin: 1.5rem 0"]);
    expect(SPACING.has(14)).toBe(false);
  });
});

describe("readable lines (css-level)", () => {
  it("text blocks are capped under 60 characters", () => {
    const cap = declOf(shellCss, ".site-copy p", "max-width") ?? "";
    expect(cap).toMatch(/^\d+ch$/);
    expect(Number.parseInt(cap, 10)).toBeLessThan(60);
    expect(declOf(shellCss, ".site-copy li", "max-width")).toBe(cap);
    expect(declOf(globalCss, ".hb-landing-lede", "max-width")).toBe(cap);
    expect(declOf(globalCss, ".hb-faq details p", "max-width")).toBe(cap);
  });

  it("body type is 14 and the title is 28, from the tokens", () => {
    expect(declOf(shellCss, ".site-copy", "font-size")).toBe(
      "var(--hb-text-14)",
    );
    expect(declOf(shellCss, ".site-copy h1", "font-size")).toBe(
      "var(--hb-text-28)",
    );
    expect(declOf(shellCss, ".site-copy h2", "font-size")).toBe(
      "var(--hb-text-20)",
    );
  });
});

describe("the column at the six viewports (css-level)", () => {
  const colMax = Number.parseInt(
    declOf(shellCss, ".site-copy", "max-width") ?? "0",
    10,
  );
  const gutter = (w: number) => (w >= 768 ? 24 : 16);

  for (const v of VIEWPORTS) {
    it(`${v.name}: the column fits the width and leaves the gutters`, () => {
      const col = Math.min(colMax, v.width - 2 * gutter(v.width));
      expect(col).toBeGreaterThanOrEqual(280);
      expect(col + 2 * gutter(v.width)).toBeLessThanOrEqual(v.width);
    });

    it(`${v.name}: the tier guide cards keep room (one column on a phone, two when wide)`, () => {
      const col = Math.min(colMax, v.width - 2 * gutter(v.width));
      // The panel's border and 16 px padding on each side, then the grid.
      const inner = col - 2 * 16 - 2;
      const two = v.width >= 560;
      const card = two ? (inner - 12) / 2 : inner;
      expect(card, px(card)).toBeGreaterThanOrEqual(200);
    });
  }

  it("the guide grid is one column below 560 and two from there", () => {
    expect(
      declOf(pageCss, ".hb-tierguide .hb-gallery", "grid-template-columns"),
    ).toBe("1fr");
    expect(pageCss).toMatch(
      /@media \(min-width: 560px\)\s*\{\s*\.hb-tierguide \.hb-gallery\s*\{\s*grid-template-columns:\s*repeat\(2,/,
    );
    // The phone strip's sideways scroll is switched off inside the guide.
    expect(declOf(pageCss, ".hb-tierguide .hb-gallery", "overflow")).toBe(
      "visible",
    );
  });
});

describe("hit areas and focus (css-level)", () => {
  it("every FAQ question is a 48 high row with a visible focus ring", () => {
    expect(declOf(globalCss, ".hb-faq summary", "min-height")).toBe(
      "var(--hb-touch)",
    );
    expect(globalCss).toMatch(
      /\.hb-faq summary:focus-visible\s*\{[^}]*outline:\s*2px solid/,
    );
  });

  it("the footer links and the Home link keep a 48 high hit area", () => {
    expect(declOf(shellCss, ".site-footer a", "min-height")).toBe(
      "var(--hb-touch)",
    );
    // The Home link is the quiet button kind (buttons.css: 48 high), inside .hb-root.
    const shell = read("../layouts/SiteCopy.astro");
    expect(shell).toContain('class="hb-k-quiet"');
    expect(shell).toContain('class="hb-root hb-page"');
  });

  it("a text link in the page shows a focus ring", () => {
    expect(shellCss).toMatch(
      /\.site-copy a:focus-visible\s*\{[^}]*outline:\s*2px solid/,
    );
  });
});

describe("the page wrapper", () => {
  it("fills the viewport height with the dark theme background", () => {
    expect(declOf(pageCss, ".hb-page", "min-height")).toBe("100dvh");
    expect(declOf(pageCss, ".hb-page", "background")).toBe(
      "var(--color-hb-bg)",
    );
  });

  it("the column clears the phone home bar with the safe-area inset", () => {
    expect(declOf(shellCss, ".site-copy", "padding")).toContain(
      "--hb-safe-bottom",
    );
  });

  it("is imported by the global sheet", () => {
    expect(globalCss).toContain('@import "./page-shell.css"');
  });
});

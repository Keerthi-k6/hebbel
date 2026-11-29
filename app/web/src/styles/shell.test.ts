import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Page shell tests (D-077): the hero is a normal in-flow section at the top, the panels
 * follow it in flow with near-opaque backgrounds, and while a run is in progress the body
 * class hides the panels and locks the page. The checks run on the shell CSS at each width
 * the media queries apply to (360, 412, 1148 and 1440 wide), in the game-css test style.
 */
const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const gameCss = read("./game.css");
const titleCss = read("../play/title.css");
const globalCss = read("./global.css");
const siteCopyCss = (() => {
  const m = /<style is:global>([\s\S]*?)<\/style>/.exec(
    read("../layouts/SiteCopy.astro"),
  );
  if (!m) throw new Error("SiteCopy.astro has no is:global style block");
  return m[1] ?? "";
})();

/** One declaration block, with the media query it sits in (null at the top level). */
interface Block {
  media: string | null;
  selector: string;
  body: string;
}

/** Parses two levels: top-level rules and the rules inside @media blocks. At-rules that
   carry keyframes or supports lists are skipped whole, so their braces never desync. */
function parse(css: string): Block[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Block[] = [];
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf("{", i);
    if (open < 0) break;
    const head = src.slice(i, open).trim();
    const close = balancedEnd(src, open);
    if (head.startsWith("@media")) {
      for (const b of parse(src.slice(open + 1, close - 1)))
        out.push({ ...b, media: head });
    } else if (!head.startsWith("@")) {
      const body = src.slice(open + 1, close - 1);
      for (const sel of head.split(",")) {
        const selector = sel.trim();
        if (selector) out.push({ media: null, selector, body });
      }
    }
    i = close;
  }
  return out;
}

/** The index just past the brace that closes the one at `open`. */
function balancedEnd(src: string, open: number): number {
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") {
      depth--;
      if (depth === 0) return j + 1;
    }
  }
  return src.length;
}

const blocksOf = (css: string, selector: string): Block[] =>
  parse(css).filter((b) => b.selector === selector);

const decl = (body: string, prop: string): string | undefined =>
  body.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+)`))?.[1]?.trim();

/** The alpha of a background declaration: an opaque hex or a slash-less rgb counts as 1. */
function backgroundAlpha(body: string): number {
  const bg = decl(body, "background") ?? "";
  const slash = bg.match(/\/\s*([\d.]+)\)/);
  if (slash?.[1]) return Number(slash[1]);
  return /(#|rgb)/.test(bg) ? 1 : 0;
}

/** Does a media condition apply at the width? Covers the min/max-width parts the shell uses. */
function appliesAt(condition: string, width: number): boolean {
  const parts = condition.match(/\((min|max)-width:\s*(\d+)px\)/g) ?? [];
  if (parts.length === 0) return true;
  return parts.every((part) => {
    const m = /\((min|max)-width:\s*(\d+)px\)/.exec(part);
    const v = Number(m?.[2]);
    return (
      (m?.[1] === "min-width" ? width >= v : width <= v) || Number.isNaN(v)
    );
  });
}

/** The css that applies at a width: every top-level rule plus the matching media blocks. */
function cssAtWidth(css: string, width: number): string {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let out = "";
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf("{", i);
    if (open < 0) break;
    const head = src.slice(i, open).trim();
    const close = balancedEnd(src, open);
    if (head.startsWith("@media")) {
      if (appliesAt(head, width)) out += src.slice(open + 1, close - 1);
    } else if (!head.startsWith("@")) {
      out += src.slice(i, close);
    }
    i = close;
  }
  return out;
}

const SHELL_CSS = [gameCss, titleCss, globalCss, siteCopyCss];
const shellAt = (width: number): string =>
  SHELL_CSS.map((c) => cssAtWidth(c, width)).join("\n");

/** The hero-flow invariant: the hero root is relative (in flow) and never fixed or absolute. */
function heroFlowViolation(css: string): string | null {
  const base = blocksOf(css, ".hb-title").filter((b) => b.media === null);
  if (!base.some((b) => decl(b.body, "position") === "relative"))
    return ".hb-title does not declare position: relative at the top level";
  for (const b of blocksOf(css, ".hb-title")) {
    const pos = decl(b.body, "position");
    if (pos === "fixed" || pos === "absolute")
      return `.hb-title is ${pos}${b.media ? ` inside ${b.media}` : ""}`;
  }
  // The circuit board is the hero background: absolute inside the hero, never fixed.
  for (const b of blocksOf(css, ".hb-titleboard")) {
    if (decl(b.body, "position") === "fixed")
      return `.hb-titleboard is fixed${b.media ? ` inside ${b.media}` : ""}`;
  }
  return null;
}

/** The panels follow the hero in flow: the wrap is never fixed. */
function panelsFollowViolation(css: string): string | null {
  for (const b of blocksOf(css, ".site-copy")) {
    if (decl(b.body, "position") === "fixed")
      return `.site-copy is fixed${b.media ? ` inside ${b.media}` : ""}`;
  }
  return null;
}

const PANEL_SELECTORS = [".hb-landing-section", ".site-copy > section"];

/** Every panel, the FAQ sections included, declares an opaque or near-opaque background. */
function panelOpacityViolation(css: string): string | null {
  for (const sel of PANEL_SELECTORS) {
    const hits = blocksOf(css, sel);
    if (hits.length === 0) return `no panel rule for ${sel}`;
    for (const b of hits) {
      if (decl(b.body, "background") === undefined) continue;
      const alpha = backgroundAlpha(b.body);
      if (alpha < 0.9)
        return `${sel} background alpha is ${alpha}${b.media ? ` inside ${b.media}` : ""}`;
    }
  }
  return null;
}

/** The hero is at least one viewport tall. */
function heroHeightViolation(css: string): string | null {
  const body = blocksOf(css, ".hb-title")
    .filter((b) => b.media === null)
    .map((b) => b.body)
    .join(";");
  const mh = decl(body, "min-height") ?? "";
  return mh.includes("100dvh")
    ? null
    : `.hb-title min-height is ${mh || "missing"}`;
}

/** While playing, the page cannot scroll and the panels are not rendered. */
function playingShellViolation(css: string): string | null {
  const body = blocksOf(css, "body.hb-playing")
    .filter((b) => b.media === null)
    .map((b) => b.body)
    .join(";");
  if (decl(body, "overflow") !== "hidden")
    return "body.hb-playing does not set overflow: hidden";
  const root = blocksOf(css, "html:has(body.hb-playing)")
    .map((b) => b.body)
    .join(";");
  if (decl(root, "overflow") !== "hidden")
    return "the document root does not lock the scroll while the playing class is set";
  const panels = blocksOf(css, "body.hb-playing .site-copy")
    .map((b) => b.body)
    .join(";");
  if (decl(panels, "display") !== "none")
    return "the panels are not hidden while the playing class is set";
  return null;
}

describe("page shell css (D-077)", () => {
  it("one fixed full-viewport background layer sits behind everything", () => {
    const play = read("../play/play.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const scene = /\.hb-scene\s*\{([^}]*)\}/.exec(play)?.[1] ?? "";
    expect(decl(scene, "position")).toBe("fixed");
    expect(decl(scene, "z-index")).toBe("0");
    // The scene host is the design page's game background layer (D-077 point 1).
    const island = read("../play/PlayIsland.tsx");
    expect(island).toContain('id="game"');
    expect(island).toContain('className="hb-scene"');
  });

  it("the panels follow the island's hero in the page flow", () => {
    const page = read("../pages/index.astro");
    const island = page.indexOf("<PlayIsland");
    const copy = page.indexOf("<SiteCopy");
    expect(island).toBeGreaterThan(-1);
    expect(copy).toBeGreaterThan(island);
  });

  it("the hero carries the siteBar rules", () => {
    expect(blocksOf(titleCss, ".hb-sitebar").length).toBeGreaterThan(0);
  });

  it("the playing rules live in game.css, next to the floating layout", () => {
    expect(playingShellViolation(gameCss)).toBeNull();
  });
});

describe("page shell at each width", () => {
  for (const width of [360, 412, 1148, 1440]) {
    it(`the hero is in flow, at least 100dvh, and the panels are near opaque at ${width} wide`, () => {
      const css = shellAt(width);
      expect(heroFlowViolation(css), "hero flow").toBeNull();
      expect(panelsFollowViolation(css), "panels follow").toBeNull();
      expect(panelOpacityViolation(css), "panel opacity").toBeNull();
      expect(heroHeightViolation(css), "hero height").toBeNull();
      expect(playingShellViolation(css), "playing shell").toBeNull();
    });
  }
});

describe("shell test failure paths", () => {
  it("a planted fixed-position hero rule fails the flow test", () => {
    const planted = `${titleCss}\n.hb-title { position: fixed; inset: 0; }`;
    expect(heroFlowViolation(planted)).toMatch(/fixed/);
    expect(heroFlowViolation(titleCss)).toBeNull();
  });

  it("a planted absolute hero rule inside a media query fails the flow test too", () => {
    const planted = `${titleCss}\n@media (max-width: 680px) { .hb-title { position: absolute; } }`;
    expect(heroFlowViolation(planted)).toMatch(/absolute/);
  });

  it("a planted translucent panel background fails the opacity test", () => {
    const planted = `${globalCss}\n.hb-landing-section { background: rgb(6 12 13 / 0.3); }`;
    expect(panelOpacityViolation(planted)).toMatch(/alpha/);
    expect(panelOpacityViolation(globalCss + siteCopyCss)).toBeNull();
  });

  it("a shell without the playing rules fails the hidden-panels test", () => {
    expect(playingShellViolation("body { margin: 0 }")).toMatch(/overflow/);
    expect(
      playingShellViolation("body.hb-playing { overflow: hidden }"),
    ).toMatch(/root|panels/);
    expect(
      playingShellViolation(
        "html:has(body.hb-playing) { overflow: hidden } body.hb-playing { overflow: hidden }",
      ),
    ).toMatch(/panels/);
  });

  it("a short hero fails the height test", () => {
    expect(heroHeightViolation(".hb-title { position: relative; }")).toMatch(
      /min-height/,
    );
  });
});

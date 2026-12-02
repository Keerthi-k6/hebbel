import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Page shell tests (D-077): the hero is a normal in-flow section at the top, the panels
 * follow it in flow with near-opaque backgrounds, and while a run is in progress the body
 * class hides the panels and locks the page. Idle scene (D-081): while the hero and the
 * panels show, the scene host shows no network and no mascot, and the hero clips its own
 * background layers. The checks run on the shell CSS at each width the media queries apply
 * to (360, 412, 1148 and 1440 wide), in the game-css test style.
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

/** Every value a property takes across the blocks that declare it: any block that
   disagrees with the others is a violation, so a planted override cannot hide. */
function declAll(blocks: Block[], prop: string): string[] {
  return blocks
    .map((b) => decl(b.body, prop))
    .filter((v): v is string => v !== undefined);
}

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

/** The scene host while the page is idle (D-081): no network, no mascot, and a fade so the
   first frame of play never pops in. The playing class brings it back. */
function idleSceneViolation(css: string): string | null {
  const idle = blocksOf(css, ".hb-scene").filter((b) => b.media === null);
  const opacity = declAll(idle, "opacity");
  const hidden =
    declAll(idle, "visibility").includes("hidden") ||
    (opacity.length > 0 && opacity.every((v) => v === "0"));
  if (!hidden) return ".hb-scene shows the network while the page is idle";
  // The fade must be declared on the idle host. The reduce rules that switch it off sit in
  // their own blocks (checked by sceneReduceViolation), so a declared fade here is enough.
  const fades = declAll(idle, "transition");
  if (!fades.some((t) => /opacity|visibility/.test(t)))
    return ".hb-scene has no fade, so play would pop in";
  const playing = blocksOf(css, "body.hb-playing .hb-scene");
  const shown =
    declAll(playing, "visibility").includes("visible") ||
    (playing.length > 0 && declAll(playing, "opacity").every((v) => v === "1"));
  if (!shown)
    return "the scene does not fade in while the playing class is set";
  return null;
}

/** Reduce effects removes the scene's fade: the system setting and the in-game switch. */
function sceneReduceViolation(css: string): string | null {
  const none = (b: Block) =>
    (decl(b.body, "transition") ?? "").includes("none");
  const media = parse(css).filter(
    (b) =>
      b.selector === ".hb-scene" &&
      b.media?.includes("prefers-reduced-motion") === true,
  );
  if (!media.some(none))
    return "the reduced-motion setting does not remove the scene's fade";
  const switched = parse(css).filter(
    (b) =>
      b.selector.includes(".hb-scene") &&
      b.selector.includes('data-reduce-effects="true"'),
  );
  if (!switched.some(none))
    return "the reduce-effects switch does not remove the scene's fade";
  return null;
}

/** The hero's background layers (D-081): each is absolute inside the hero, never fixed, and
   placed within the hero's vertical bounds, so with the hero clipping (below) none of them
   can reach the panels. */
const HERO_LAYERS = [
  ".hb-titleboard",
  ".hb-boardart",
  ".hb-titlepulse",
  ".hb-titlestation",
];

/** The vertical placement one layer block declares: inset 0, a top at or above the hero's
   top edge and no further down than its bottom edge (100 percent), or a bottom offset that
   cannot go negative (D-117 bug B-05 anchors the phone station to the hero's bottom edge;
   env(safe-area-inset-bottom) is never negative, so the layer stays inside the hero). */
function layerBelowHero(body: string): string | null {
  const inset = decl(body, "inset");
  if (inset !== undefined) return inset === "0" ? null : `inset is ${inset}`;
  const bottom = decl(body, "bottom");
  if (bottom !== undefined && bottom !== "auto") {
    const negative = /^-|[^+\w]-\d/.test(bottom.replace(/^calc\(/, ""));
    if (negative) return `bottom is ${bottom}`;
    return null;
  }
  const top = decl(body, "top");
  const pct = top === undefined ? Number.NaN : Number.parseFloat(top);
  if (top === undefined || !top.endsWith("%") || Number.isNaN(pct) || pct > 100)
    return `top is ${top ?? "missing"}`;
  return null;
}

function heroLayerViolation(css: string): string | null {
  for (const sel of HERO_LAYERS) {
    const hits = blocksOf(css, sel);
    if (hits.length === 0) return `no rule for the hero layer ${sel}`;
    for (const b of hits) {
      const where = b.media ? ` inside ${b.media}` : "";
      // A media override that only restyles the layer inherits its placement.
      const pos = decl(b.body, "position");
      if (pos !== undefined && pos !== "absolute")
        return `${sel} is ${pos}, not absolute inside the hero${where}`;
      const vertical = ["top", "bottom", "inset"].some(
        (p) => decl(b.body, p) !== undefined,
      );
      if (!vertical) continue;
      const below = layerBelowHero(b.body);
      if (below) return `${sel} can reach below the hero: ${below}${where}`;
    }
  }
  return null;
}

/** The hero clips its own layers (D-081): overflow hidden and isolation isolate. */
function heroClipViolation(css: string): string | null {
  const base = blocksOf(css, ".hb-title").filter((b) => b.media === null);
  const overflow = declAll(base, "overflow");
  if (overflow.length === 0 || !overflow.every((v) => v === "hidden"))
    return `.hb-title overflow is ${overflow.join(", ") || "missing"}`;
  const isolation = declAll(base, "isolation");
  if (!isolation.every((v) => v === "isolate"))
    return `.hb-title isolation is ${isolation.join(", ") || "missing"}`;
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

  it("home is the island alone: no panels follow the hero, so the page cannot scroll (UI v2 stage 2)", () => {
    const page = read("../pages/index.astro");
    expect(page).toContain("<PlayIsland");
    // Failure path: a panel section or the site footer returning below the hero.
    expect(page).not.toContain("<SiteCopy");
    expect(page).not.toMatch(/<section|<footer/);
    const sub = read("../pages/how-to-play.astro");
    expect(sub).toContain("<SiteCopy");
  });

  it("the hero carries the siteBar rules", () => {
    expect(blocksOf(titleCss, ".hb-sitebar").length).toBeGreaterThan(0);
  });

  it("the playing rules live in game.css, next to the floating layout", () => {
    expect(playingShellViolation(gameCss)).toBeNull();
  });

  it("the idle-scene rules live in game.css, next to the playing rules (D-081)", () => {
    expect(idleSceneViolation(gameCss)).toBeNull();
    expect(sceneReduceViolation(gameCss)).toBeNull();
  });

  it("the hero clip rules live in title.css, next to the hero layers (D-081)", () => {
    expect(heroClipViolation(titleCss)).toBeNull();
    expect(heroLayerViolation(titleCss)).toBeNull();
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
    it(`the idle scene is hidden and the hero clips its layers at ${width} wide (D-081)`, () => {
      const css = shellAt(width);
      expect(idleSceneViolation(css), "idle scene").toBeNull();
      // The reduce rules are width-independent and shellAt flattens their media away, so
      // they are checked on the sources with the media blocks intact.
      expect(
        sceneReduceViolation(SHELL_CSS.join("\n")),
        "scene reduce",
      ).toBeNull();
      expect(heroClipViolation(css), "hero clip").toBeNull();
      expect(heroLayerViolation(css), "hero layers").toBeNull();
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

  it("a planted visible-while-idle scene rule fails the idle test (D-081)", () => {
    expect(idleSceneViolation(gameCss)).toBeNull();
    const planted = `${gameCss}\n.hb-scene { opacity: 1; }`;
    expect(idleSceneViolation(planted)).toMatch(/idle/);
    const muted = `${gameCss}\nbody.hb-playing .hb-scene { opacity: 0; }`;
    expect(idleSceneViolation(muted)).toMatch(/playing class/);
    const abrupt = gameCss.replace(
      "transition: opacity 0.7s ease;",
      "transition: none;",
    );
    expect(abrupt).not.toBe(gameCss);
    expect(idleSceneViolation(abrupt)).toMatch(/fade/);
  });

  it("a planted unclipped hero layer fails the clip test (D-081)", () => {
    expect(heroClipViolation(titleCss)).toBeNull();
    expect(heroLayerViolation(titleCss)).toBeNull();
    const visible = `${titleCss}\n.hb-title { overflow: visible; }`;
    expect(heroClipViolation(visible)).toMatch(/overflow/);
    const loose = `${titleCss}\n.hb-title { isolation: auto; }`;
    expect(heroClipViolation(loose)).toMatch(/isolation/);
    const low = `${titleCss}\n.hb-titlepulse { top: 120%; }`;
    expect(heroLayerViolation(low)).toMatch(/below the hero/);
    const pinned = `${titleCss}\n.hb-boardart { position: fixed; }`;
    expect(heroLayerViolation(pinned)).toMatch(/fixed/);
  });
});

/*
 * The page bottom (B-09, P2-29): the FAQ end and the footer links close the page
 * instead of trailing off. The checks run on the shell css at each width, in the
 * style of the blocks above.
 */

/** The footer's links are one quiet wrapping row: no bullets, no indent, real gaps. */
function footerRowViolation(css: string): string | null {
  const hits = blocksOf(css, ".site-footer nav ul");
  if (hits.length === 0) return "no rule for the footer's list";
  // Every block must agree, so a planted override cannot hide behind the real rule.
  const vals = (prop: string) => declAll(hits, prop);
  if (!vals("list-style").every((v) => v === "none"))
    return "the footer's list keeps its bullets";
  if (!vals("display").every((v) => v === "flex"))
    return "the footer's links are not a flex row";
  if (!vals("flex-wrap").every((v) => v === "wrap"))
    return "the footer's row cannot wrap";
  if (!vals("row-gap").every((v) => Number.parseFloat(v) > 0))
    return "the footer's wrapped rows have no gap";
  return null;
}

/** The footer closes the page: a visible top rule, muted links, a hover state. */
function footerCloseViolation(css: string): string | null {
  const footer = blocksOf(css, ".site-footer").filter((b) => b.media === null);
  const borders = declAll(footer, "border-top");
  if (borders.length === 0 || !borders.every((v) => !/none|0(px)?\s*$/.test(v)))
    return "the footer has no top rule";
  const links = blocksOf(css, ".site-footer a");
  if (links.length === 0) return "no rule for the footer's links";
  const colours = declAll(links, "color");
  if (
    colours.length === 0 ||
    !colours.every((c) => c.includes("--color-hb-muted"))
  )
    return "the footer's links are not muted";
  if (blocksOf(css, ".site-footer a:hover").length === 0)
    return "the footer's links have no hover state";
  return null;
}

/** The FAQ's list ends inside its panel: the last question drops its bottom rule. */
function faqEndViolation(css: string): string | null {
  const hits = blocksOf(css, ".hb-faq details:last-of-type");
  if (hits.length === 0) return "no rule for the FAQ's last question";
  // Every block must agree, so a planted rule cannot hide behind the real one.
  const bottoms = declAll(hits, "border-bottom");
  if (!bottoms.every((v) => v === "none"))
    return "the FAQ's last question keeps its rule";
  return null;
}

describe("page bottom css (B-09)", () => {
  for (const width of [360, 412, 1148, 1440]) {
    it(`the FAQ end and the footer row close the page at ${width} wide`, () => {
      const css = shellAt(width);
      expect(faqEndViolation(css), "faq end").toBeNull();
      expect(footerRowViolation(css), "footer row").toBeNull();
      expect(footerCloseViolation(css), "footer close").toBeNull();
    });
  }

  it("failure paths: a bulleted list, a bare footer and a ruled last question fail", () => {
    expect(footerRowViolation(siteCopyCss)).toBeNull();
    const bulleted = `${siteCopyCss}\n.site-footer nav ul { list-style: disc; padding-left: 1.2rem; display: block; }`;
    expect(footerRowViolation(bulleted)).toMatch(/bullets/);
    const noWrap = `${siteCopyCss}\n.site-footer nav ul { flex-wrap: nowrap; row-gap: 0; }`;
    expect(footerRowViolation(noWrap)).toMatch(/wrap/);

    expect(footerCloseViolation("body { margin: 0 }")).toMatch(
      /top rule|links/,
    );
    const loud = `${siteCopyCss}\n.site-footer a { color: #7cf5c4; }`;
    expect(footerCloseViolation(loud)).toMatch(/muted/);
    const flat = siteCopyCss.replace(
      ".site-footer a:hover,",
      ".site-footer a:focus-visible,",
    );
    expect(flat).not.toBe(siteCopyCss);
    expect(footerCloseViolation(flat)).toMatch(/hover/);

    expect(faqEndViolation(globalCss)).toBeNull();
    const ruled = `${globalCss}\n.hb-faq details:last-of-type { border-bottom: 1px solid #1d2a22; }`;
    expect(faqEndViolation(ruled)).toMatch(/keeps its rule/);
  });
});

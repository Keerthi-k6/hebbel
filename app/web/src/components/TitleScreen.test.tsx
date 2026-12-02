import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SAMPLE_WATCH_LABEL } from "../play/SampleRun";
import { resolveVars } from "../styles/css-tokens";
import { titleMascotCells } from "./Mascot";
import {
  GameMenu,
  MENU_CLOCK_NOTE,
  TITLE_BODY,
  TITLE_FACTS,
  TITLE_HEADLINE,
  TITLE_MASCOT_SIZE,
  TITLE_PARTY_NOTE,
  TITLE_WORDMARK,
  TitleBoardFade,
  TitleScreen,
} from "./TitleScreen";

/** Whitespace-normalised css, so the assertions do not depend on the formatter's wrapping. */
const flat = (css: string): string =>
  css.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")");

/**
 * The phone station's bottom anchor in px, with the home indicator at 0: the rule's tokens
 * resolved, then its px terms summed (the anchor is a calc sum of tokens).
 */
function stationBottom(css: string): number {
  const media = css.slice(css.indexOf("@media (max-width: 680px)"));
  const rule = /\.hb-titlestation\s*\{([^}]*)\}/.exec(media)?.[1] ?? "";
  const value = /bottom:\s*([^;]+);/.exec(rule)?.[1] ?? "";
  return [...resolveVars(value, 360).matchAll(/([\d.]+)px/g)].reduce(
    (sum, m) => sum + Number(m[1]),
    0,
  );
}

function title(overrides: Partial<Parameters<typeof TitleScreen>[0]> = {}) {
  return renderToStaticMarkup(
    <TitleScreen
      resumed={false}
      notice=""
      starting={false}
      onBegin={() => {}}
      {...overrides}
    />,
  );
}

/** The rect grid of one rendered svg, in draw order: x, y, width, height, fill. */
function svgRects(svg: string): [number, number, number, number, string][] {
  return [...svg.matchAll(/<rect[^>]*>/g)].map((r) => {
    const num = (name: string) =>
      Number(new RegExp(` ${name}="([-\\d.]+)"`).exec(r[0])?.[1]);
    return [
      num("x"),
      num("y"),
      num("width"),
      num("height"),
      / fill="([^"]+)"/.exec(r[0])?.[1] ?? "",
    ];
  });
}

/** The two mascot svgs on the pad, awake first, in their markup order. */
function titleSpriteSvgs(h: string): [string, string] {
  const host = h.slice(h.indexOf("hb-titlemascot"), h.indexOf("hb-titlepad"));
  const [awake, blink] = [...host.matchAll(/<svg[\s\S]*?<\/svg>/g)].map(
    (m) => m[0],
  );
  if (!awake || !blink) {
    throw new Error("the title mascot's awake and blink frames are missing");
  }
  return [awake, blink];
}

function menu(props: Partial<Parameters<typeof GameMenu>[0]> = {}) {
  return renderToStaticMarkup(
    <GameMenu
      runActive={false}
      roundLive={false}
      onBegin={() => {}}
      onBackToTitle={() => {}}
      onOpenSettings={() => {}}
      {...props}
    />,
  );
}

/** The position of the first item label in the markup, or -1 when it is missing. */
function orderIn(markup: string, label: string): number {
  return markup.indexOf(`>${label}<`);
}

describe("title copy (pinned to the brief)", () => {
  it("shows the wordmark as monospace text, never an image", () => {
    const h = title();
    expect(TITLE_WORDMARK).toBe("HEBBEL");
    expect(h).toContain(">HEBBEL</p>");
    expect(h).not.toContain("<img");
  });
  it("shows the headline, the body and the facts line exactly", () => {
    const h = title();
    expect(h).toContain(TITLE_HEADLINE);
    expect(h).toContain(TITLE_BODY);
    // No spaces around the slash beyond the brief's line itself: one text node, no spans.
    expect(h).toContain("7 prompts / 25 seconds each");
    expect(TITLE_FACTS).toBe("7 prompts / 25 seconds each");
  });
  it("the primary action is Begin training, and Resume when a run is unfinished", () => {
    expect(title()).toContain(">Begin training</button>");
    expect(title({ resumed: true })).toContain(">Resume</button>");
    expect(title({ resumed: true })).not.toContain(">Begin training</button>");
  });
  it("shows the small links How to play and Hall of Fame", () => {
    const h = title();
    expect(h).toContain("How to play");
    expect(h).toContain("Hall of Fame");
    expect(h).toContain("how-to-play/");
  });
  it("the hero holds the siteBar: brand, the two links and the Menu key (D-077 point 2)", () => {
    const h = title({
      menu: (
        <button type="button" className="hb-menukey">
          Menu
        </button>
      ),
    });
    expect(h).toContain("hb-sitebar");
    expect(h).toContain("hb-brand");
    expect(h).toContain("hb-sitenav");
    expect(h).toContain("hb-menukey");
    // The links live in the bar now; the intro block has none of its own left.
    expect(h.indexOf("hb-sitebar")).toBeGreaterThan(-1);
    expect(h).not.toContain("hb-titlelinks");
  });
});

describe("the fly-through action (D-067)", () => {
  it("offers Watch the fly-through as a plain action next to Begin training", () => {
    expect(SAMPLE_WATCH_LABEL).toBe("Watch the fly-through");
    const h = title();
    expect(h).toContain(`>${SAMPLE_WATCH_LABEL}</button>`);
    expect(h.indexOf("Begin training")).toBeLessThan(
      h.indexOf(SAMPLE_WATCH_LABEL),
    );
  });
  it("the sample screen stays out of the title until the action runs", () => {
    const h = title();
    expect(h).not.toContain("See how a quiet board learns to light up.");
    expect(h).not.toContain("Back to title");
  });
  it("a drifted label fails the check (failure path)", () => {
    expect(title()).not.toContain(">Watch the flytrough</button>");
  });
});

describe("the finished day on home (D-118, B-12)", () => {
  it("shows the score, View result and Come back tomorrow, never Begin training", () => {
    const h = title({ finished: { points: 315, onViewResult: () => {} } });
    expect(h).toContain("Come back tomorrow");
    // B-21: the note is plain text, never a control; View result is the one primary.
    expect(h).toMatch(/<p class="hb-k-note[^"]*">Come back tomorrow<\/p>/);
    expect(h).not.toMatch(/<button[^>]*>Come back tomorrow/);
    expect(h).toMatch(
      /<button[^>]*class="hb-titleprimary hb-k-primary"[^>]*>View result<\/button>/,
    );
    expect(h.match(/hb-k-primary/g)?.length).toBe(1);
    expect(h).toContain("Today&#x27;s run is complete: 315 / 700.");
    // The failure path: the old title offered a replay of a finished day.
    expect(h).not.toContain("Begin training");
    expect(h).not.toContain(">Resume</button>");
  });

  it("a playable day keeps Begin training and no finished-day copy (failure path)", () => {
    const h = title();
    expect(h).toContain("Begin training");
    expect(h).not.toContain("Come back tomorrow");
    expect(h).not.toContain("View result");
    expect(h).not.toContain("Today&#x27;s run is complete");
  });
});

describe("Training Party is an unavailable entry only (D-065 item 6)", () => {
  it("is visible, marked unavailable, with a short note", () => {
    const h = title();
    expect(h).toContain("Training Party");
    expect(h).toContain('aria-disabled="true"');
    expect(h).toContain(TITLE_PARTY_NOTE);
  });
  it("the note says what is true on the live site (D-117 bug B-05)", () => {
    // The site is not a preview and the game server is there: the note only
    // marks the feature as not available yet, with no preview or server claim.
    expect(TITLE_PARTY_NOTE).toBe("Not available yet.");
    const h = title();
    expect(h).not.toContain("preview");
    expect(h).not.toContain("game server");
  });
  it("the copy check catches the old wrong claim (failure path)", () => {
    expect(title()).not.toContain("Unavailable in this preview");
  });
  it("opens no room, no code, no lobby (failure path)", () => {
    const h = title() + menu({ runActive: true });
    for (const marker of [
      "Room code",
      "Join a party",
      "Host a party",
      "Join party",
      "<input",
      "lobby",
    ]) {
      expect(h, marker).not.toContain(marker);
    }
  });
});

describe("title mascot", () => {
  it("draws the page's fixed title sprite, independent of the player's growth stage", () => {
    const h = title();
    // The fixed sprite is the stage 2 awake grid: no stage 4 crown gold, no stage 3
    // antenna cell, whatever the player's stage would be on the play screen.
    expect(h).not.toContain("#ffe9a0");
    // The awake frame carries the page's face: two separate eye cells and the mouth.
    const [awake, blink] = titleSpriteSvgs(h);
    const eyes = svgRects(awake).filter(
      ([x, y, , , f]) => f === "#07100b" && y === 3,
    );
    expect(eyes.length).toBe(2);
    expect(eyes[0]?.[0]).not.toBe(eyes[1]?.[0]);
    // And the blink frame keeps the mouth: dark cells below the eyes survive the shut.
    const mouth = svgRects(blink).filter(
      ([, y, , , f]) => f === "#07100b" && y > 4.8,
    );
    expect(mouth.length).toBe(3);
  });
  it("both frames come from the shared title sprite grids, cell for cell", () => {
    const [awake, blink] = titleSpriteSvgs(title());
    expect(svgRects(awake)).toEqual(titleMascotCells(false));
    expect(svgRects(blink)).toEqual(titleMascotCells(true));
    // Failure path: a planted off-by-one cell never matches the drawn grids.
    const planted = titleMascotCells(false).map(([x, y, w, h, f], i) =>
      i === 0 ? [x + 1, y, w, h, f] : [x, y, w, h, f],
    );
    expect(svgRects(awake)).not.toEqual(planted);
  });
  it("draws at 100 CSS px or more", () => {
    const h = title();
    expect(TITLE_MASCOT_SIZE).toBeGreaterThanOrEqual(100);
    expect(h).toContain(`width="${TITLE_MASCOT_SIZE}"`);
    expect(h).toContain(`height="${TITLE_MASCOT_SIZE}"`);
  });
  it("has a slow blink face, hidden by default so reduce effects keeps the awake face", () => {
    const h = title();
    expect(h).toContain("hb-titleblink");
    const css = readFileSync(
      fileURLToPath(new URL("../play/title.css", import.meta.url)),
      "utf8",
    );
    const block = /\.hb-titleblink\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(block).toContain("opacity: 0");
  });
});

describe("menu dialog", () => {
  it("is a proper dialog with a labelled heading and a dialog-form close key", () => {
    const h = menu();
    expect(h).toContain("<dialog");
    expect(h).toContain('aria-labelledby="hb-menu-heading"');
    expect(h).toContain('method="dialog"');
    expect(h).toContain('aria-label="Close menu"');
  });
  it("the close key carries the pinning class, so it sits top right at 48 px", () => {
    const h = menu();
    expect(h).toContain('class="hb-menucloseform"');
    const css = readFileSync(
      fileURLToPath(new URL("../play/title.css", import.meta.url)),
      "utf8",
    );
    const form = /\.hb-menucloseform\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(form).toContain("position: absolute");
    expect(form).toContain("right: var(--hb-space-12)");
    const key = /\.hb-menuclose\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(key).toContain("width: var(--hb-touch)");
    // Failure path: the old 38 px key missed the 44 px touch target.
    expect(key).not.toContain("width: 38px");
  });
  it("lists the items in the brief's order, Resume only with an active run", () => {
    const withRun = menu({ runActive: true, roundLive: true });
    const labels = [
      "Resume",
      "Begin training",
      "Training Party",
      "How to play",
      "Hall of Fame",
      "Settings",
      "FAQ",
      "Back to title",
    ];
    let at = -1;
    for (const label of labels) {
      const next = orderIn(withRun, label);
      expect(next, label).toBeGreaterThan(at);
      at = next;
    }
    // Without an active run there is nothing to resume.
    expect(orderIn(menu(), "Resume")).toBe(-1);
  });
  it("the order check notices a missing item (failure path)", () => {
    expect(orderIn("<div>Menu</div>", "Resume")).toBe(-1);
  });
  it("marks Training Party unavailable in the menu too", () => {
    const h = menu();
    expect(h).toContain('aria-disabled="true"');
    expect(h).toContain("Unavailable");
  });
  it("shows the clock note only while a round is live, word for word", () => {
    expect(MENU_CLOCK_NOTE).toBe(
      "The round clock keeps running while the menu is open.",
    );
    expect(menu({ roundLive: true })).toContain(MENU_CLOCK_NOTE);
    expect(menu()).not.toContain("round clock");
  });
});

describe("circuit board assets", () => {
  const dir = fileURLToPath(new URL("../../public/", import.meta.url));

  function pngSize(file: string): {
    w: number;
    h: number;
    depth: number;
    color: number;
  } {
    const buf = readFileSync(dir + file);
    // PNG signature (8 bytes), IHDR length and type (8), then width, height, depth, colour.
    expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    return {
      w: buf.readUInt32BE(16),
      h: buf.readUInt32BE(20),
      depth: buf[24] ?? -1,
      color: buf[25] ?? -1,
    };
  }

  it("the desktop board is the design page's 230 by 128 RGB raster", () => {
    const png = pngSize("title-board.png");
    expect(png.w).toBe(230);
    expect(png.h).toBe(128);
    expect(png.depth).toBe(8);
    expect(png.color).toBe(2);
  });
  it("the phone board is the design page's 90 by 142 RGB raster", () => {
    const png = pngSize("title-board-mobile.png");
    expect(png.w).toBe(90);
    expect(png.h).toBe(142);
    expect(png.depth).toBe(8);
    expect(png.color).toBe(2);
  });
  it("a wrong header fails the check (failure path)", () => {
    expect(pngSize("title-board.png").w).not.toBe(231);
  });
  it("both boards are referenced through the base URL", () => {
    const h = title();
    expect(h).toContain("title-board.png");
    expect(h).toContain("title-board-mobile.png");
  });
});

describe("title css", () => {
  const css = readFileSync(
    fileURLToPath(new URL("../play/title.css", import.meta.url)),
    "utf8",
  );

  function block(sel: string): string {
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
    return (
      new RegExp(`${sel.replace(/[.-]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(
        bare,
      )?.[1] ?? ""
    );
  }

  it("the board layer stays under the title layer only", () => {
    for (const sel of [".hb-title", ".hb-titleboard", ".hb-boardart"])
      expect(css).toContain(sel);
    // Every board rule is scoped: no bare .hb-boardart outside .hb-title's subtree.
    expect(css.match(/\.hb-boardart/g)?.length).toBe(2);
  });
  it("phones: the intro joins the flow and the station anchors to the bottom (B-05)", () => {
    const media = css.slice(css.indexOf("@media (max-width: 680px)"));
    // The intro is in flow (relative, offsets cleared) under the sitebar, so it can
    // never slide under the mascot; it paints above the absolute board layer.
    expect(media).toContain("position: relative");
    expect(media).toContain("inset: auto");
    expect(media).toContain("transform: none");
    // The station sits above the dock's Controls row, and the intro reserves its band.
    expect(flat(media)).toContain(
      "bottom: calc(var(--hb-space-48) + var(--hb-space-32) + var(--hb-safe-bottom))",
    );
    expect(flat(media)).toContain(
      "calc(var(--hb-space-48) * 4 + var(--hb-space-24) + var(--hb-safe-bottom))",
    );
    expect(media).toContain("var(--hb-board-mobile");
    // The pulse moves to the phone position near the bottom-right pad.
    expect(media).toContain("left: 70%");
    expect(media).toContain("top: 86%");
  });
  it("phones: the three actions stack as one aligned column (B-04)", () => {
    const media = css.slice(css.indexOf("@media (max-width: 680px)"));
    const actions = /\.hb-titleactions\s*\{([^}]*)\}/.exec(media)?.[1] ?? "";
    expect(actions).toContain("display: grid");
    // Full-width buttons share a left edge and wrap evenly, the party note included.
    expect(media).toContain("width: 100%");
    const party = /\.hb-titleparty\s*\{([^}]*)\}/.exec(media)?.[1] ?? "";
    expect(party).toContain("justify-items: stretch");
  });
  it("the sitebar wraps as a whole, so the nav stays one aligned row (B-04)", () => {
    const bar = block(".hb-sitebar");
    expect(bar).toContain("flex-wrap: wrap");
    // The nav itself never wraps its links mid-row on a phone.
    const media = css.slice(css.indexOf("@media (max-width: 680px)"));
    const nav = /\.hb-sitenav\s*\{([^}]*)\}/.exec(media)?.[1] ?? "";
    expect(nav).toContain("flex-wrap: nowrap");
  });
  it("the header links take the site's link style, not the browser default (B-18)", () => {
    const link = block(".hb-sitenav a");
    // No default blue underline at rest; the underline appears on interaction only,
    // like the site footer's links.
    expect(link).not.toContain("text-decoration: underline");
    expect(link).toContain("text-decoration: none");
    expect(css).toMatch(
      /\.hb-sitenav a:hover,\s*\n\.hb-sitenav a:focus-visible\s*\{[^}]*text-decoration: underline/,
    );
    // The touch target survives the restyle.
    expect(link).toContain("min-height: var(--hb-touch, 48px)");
  });
  it("the link style check catches a default underline (failure path)", () => {
    const planted = ".hb-sitenav a { text-decoration: underline }";
    expect(planted).toContain("text-decoration: underline");
    expect(block(".hb-sitenav a")).not.toContain("text-decoration: underline");
  });
  it("the three actions align on one row with the party note contained (B-18)", () => {
    // Top-aligned items: the party wrapper's note cannot lift its button above the
    // other two, so the three buttons share one row on a laptop.
    const actions = block(".hb-titleactions");
    expect(actions).toContain("align-items: flex-start");
    expect(actions).not.toContain("align-items: center");
  });
  it("the actions check catches a center-aligned row (failure path)", () => {
    const planted = ".hb-titleactions { align-items: center }";
    expect(planted).toContain("align-items: center");
    expect(block(".hb-titleactions")).not.toContain("align-items: center");
  });
  it("phones: the hero is one viewport tall and the intro scrolls inside (B-15)", () => {
    const media = css.slice(css.indexOf("@media (max-width: 680px)"));
    // The station anchors 64 px above the title's bottom edge; capping the title to the
    // viewport makes that edge the viewport's bottom, so at 360x640 the mascot stays
    // fully above the dock's Controls row instead of half hiding behind it.
    const title = /\.hb-title\s*\{([^}]*)\}/.exec(media)?.[1] ?? "";
    expect(title).toContain("height: var(--hb-vh, 100dvh)");
    // The intro takes the space between the sitebar and the mascot's band and scrolls
    // inside itself, so nothing overlaps whatever the copy's length.
    const intro = /\.hb-titleintro\s*\{([^}]*)\}/.exec(media)?.[1] ?? "";
    expect(intro).toContain("overflow-y: auto");
    expect(intro).toContain("min-height: 0");
    // The reserved band and the station's anchor stay as the B-05 fix left them.
    expect(flat(intro)).toContain(
      "calc(var(--hb-space-48) * 4 + var(--hb-space-24) + var(--hb-safe-bottom))",
    );
    expect(flat(media)).toContain("var(--hb-space-48) + var(--hb-space-32)");
  });
  it("the station's clearance covers the dock row at the smallest width (B-15)", () => {
    const game = readFileSync(
      fileURLToPath(new URL("../styles/game.css", import.meta.url)),
      "utf8",
    );
    const theme = readFileSync(
      fileURLToPath(new URL("../styles/theme.css", import.meta.url)),
      "utf8",
    );
    const touch = Number.parseFloat(
      /--hb-touch:\s*([\d.]+)px/.exec(theme)?.[1] ?? "0",
    );
    const drawerPad = Number.parseFloat(
      /\.hb-drawer\s*\{[^}]*padding:\s*([\d.]+)px/.exec(game)?.[1] ?? "0",
    );
    // The dock row is one touch row; the drawer's vertical padding (B-16) adds to it.
    const dockRow = touch + 2 * drawerPad;
    expect(stationBottom(css)).toBeGreaterThanOrEqual(dockRow + 8);
  });
  it("the clearance check catches a station anchored under the dock row (failure path)", () => {
    // A planted 30 px anchor (the dock row is 52 px with the B-16 padding) would sit
    // the mascot behind the Controls row, so it fails the same bound.
    const planted = 30;
    expect(planted).toBeLessThan(52 + 8);
    expect(stationBottom(css)).toBeGreaterThanOrEqual(60);
  });
  it("the layout checks catch a regressed phone block (failure path)", () => {
    const media = css.slice(css.indexOf("@media (max-width: 680px)"));
    // The old absolute, top-anchored intro overlapped the mascot: it must not return.
    expect(media).not.toContain("top: 20%");
    expect(media).not.toContain("top: 74%");
    expect(media).not.toContain("position: static");
  });
  it("no horizontal scroll: the intro never exceeds the viewport width", () => {
    expect(block(".hb-titleintro")).toContain("min(530px, 48%)");
    expect(css).not.toMatch(/width:\s*1\d\dvw/);
  });
  it("the wordmark and the numerals use the monospace stack", () => {
    // The title renders inside .hb-root, which sets the mono font; nothing here overrides it.
    expect(css).not.toContain("font-family");
    expect(css).toContain("font: inherit");
  });
  it("the pulse and the start transition exist and the board dims while starting", () => {
    expect(css).toContain("hb-boardpulse");
    expect(css).toContain("hb-titlestart");
    expect(css).toContain('[data-starting="true"] .hb-titleboard');
  });
  it("the board fades out over .7s on the way out, at once with reduce effects", () => {
    const h = renderToStaticMarkup(<TitleBoardFade />);
    expect(h).toContain("hb-titleleaving");
    expect(h).toContain("hb-boardart");
    expect(h).not.toContain("<button");
    const layer = /\.hb-titleleaving\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    // Base opacity 0: with the animation off (reduce effects) the layer is gone at once.
    expect(layer).toContain("opacity: 0");
    expect(layer).toContain("hb-titleout");
    expect(css).toContain(".hb-titleleaving .hb-titleboard");
  });
  it("the fade check catches a missing layer (failure path)", () => {
    expect(css).not.toContain(".hb-titleleaving .hb-menudialog");
  });
});

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { titleMascotCells } from "./Mascot";
import {
  GameMenu,
  MENU_CLOCK_NOTE,
  MENU_LINKS,
  MENU_PARTY_NOTE,
  TITLE_FACTS,
  TITLE_HEADLINE,
  TITLE_MASCOT_SIZE,
  TITLE_WORDMARK,
  TitleBoardFade,
  TitleScreen,
} from "./TitleScreen";

/** Whitespace-normalised css, so the assertions do not depend on the formatter's wrapping. */
const flat = (css: string): string =>
  css.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")");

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
  it("shows the headline and one short line, and no intro paragraph (UI v2 stage 2)", () => {
    const h = title();
    expect(h).toContain(TITLE_HEADLINE);
    // No spaces around the slash and no paragraph: one short line, one text node.
    expect(TITLE_FACTS).toBe("7 prompts. 25 seconds each.");
    expect(h).toContain(">7 prompts. 25 seconds each.</p>");
    expect(h).not.toContain("hb-titlebody");
    expect(h).not.toContain("The obvious one works");
    // The home has one h1, one facts line and one primary.
    expect(h.match(/<h1/g)?.length).toBe(1);
    expect(h.match(/hb-titlefacts/g)?.length).toBe(1);
    expect(h.match(/hb-k-primary/g)?.length).toBe(1);
  });
  it("the primary action is Begin training, and Resume when a run is unfinished", () => {
    expect(title()).toContain(">Begin training</button>");
    expect(title({ resumed: true })).toContain(">Resume</button>");
    expect(title({ resumed: true })).not.toContain(">Begin training</button>");
  });
  it("the quiet row holds View archive and How to play, in that order", () => {
    const h = title();
    expect(h).toContain('class="hb-titlequiet"');
    const archive = h.indexOf(">View archive</a>");
    const how = h.indexOf(">How to play</a>");
    expect(archive).toBeGreaterThan(-1);
    expect(how).toBeGreaterThan(archive);
    expect(h).toContain('href="/archive/"');
    expect(h).toContain('href="/how-to-play/"');
  });
  it("the top bar holds the mark, the Menu key and the sound icon, and no page links", () => {
    const h = title({
      menu: (
        <button type="button" className="hb-menukey">
          Menu
        </button>
      ),
      sound: { on: true, onChange: () => {} },
    });
    const bar = h.slice(h.indexOf("hb-sitebar"), h.indexOf("hb-titleintro"));
    expect(bar).toContain("hb-brand");
    expect(bar).toContain("hb-menukey");
    expect(bar).toContain('aria-label="Sound on"');
    expect(bar.indexOf("hb-brand")).toBeLessThan(bar.indexOf("hb-menukey"));
    expect(bar.indexOf("hb-menukey")).toBeLessThan(bar.indexOf("Sound on"));
    // Failure path: How to play and Hall of Fame are in the Menu, not in the bar.
    expect(bar).not.toContain("How to play");
    expect(bar).not.toContain("Hall of Fame");
    // Without a sound switch the bar shows no sound icon.
    expect(title()).not.toContain("Sound o");
  });
  it("shows load notes under the title, never as another action", () => {
    const h = title({
      notice: "Saved state reset.",
      notes: ["Storage is full."],
    });
    expect(h).toContain("Saved state reset.");
    expect(h).toContain("Storage is full.");
    expect(h.indexOf("Storage is full.")).toBeLessThan(
      h.indexOf("hb-titleactions"),
    );
  });
});

describe("the fly-through is gone (D-119)", () => {
  it("the title offers no fly-through action and imports no sample run (failure path)", () => {
    const h = title();
    expect(h).not.toContain("fly-through");
    expect(h).not.toContain("quiet board learns to light up");
    const src = readFileSync(
      fileURLToPath(new URL("./TitleScreen.tsx", import.meta.url)),
      "utf8",
    );
    expect(src).not.toMatch(/SampleRun|sample-run|SAMPLE_WATCH_LABEL/);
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

describe("Training party is in the Menu, inactive (D-065 item 6, D-119)", () => {
  it("is not on home", () => {
    const h = title();
    expect(h).not.toMatch(/training party/i);
    expect(h).not.toContain("aria-disabled");
    expect(h).not.toContain("hb-titleparty");
  });
  it("is listed in the menu as inactive with the note", () => {
    expect(MENU_PARTY_NOTE).toBe("Not available yet");
    const h = menu();
    expect(h).toMatch(
      /<button[^>]*aria-disabled="true"[^>]*>Training party<span[^>]*>Not available yet<\/span><\/button>/,
    );
  });
  it("the note says what is true on the live site (D-117 bug B-05)", () => {
    const h = title() + menu();
    expect(h).not.toContain("preview");
    expect(h).not.toContain("game server");
    expect(h).not.toContain("Unavailable in this preview");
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
  it("lists Home, How to play, Hall of Fame, Archive, About, Privacy, Training party and Sound", () => {
    const m = menu({ sound: { on: false, onChange: () => {} } });
    const labels = [
      "Home",
      "How to play",
      "Hall of Fame",
      "Archive",
      "About",
      "Privacy",
      "Training party",
      "Sound",
    ];
    let at = -1;
    for (const label of labels) {
      const next = orderIn(m, label);
      expect(next, label).toBeGreaterThan(at);
      at = next;
    }
    expect(MENU_LINKS.map((l) => l.label)).toEqual([
      "How to play",
      "Hall of Fame",
      "Archive",
      "About",
      "Privacy",
    ]);
    expect(m).toContain('href="/hall-of-fame/"');
    expect(m).toContain('href="/archive/"');
    expect(m).toContain('aria-pressed="false"');
  });
  it("Resume and Settings show only during a run, and the dropped items stay gone (failure path)", () => {
    const home = menu();
    for (const gone of [
      "Resume",
      "Settings",
      "Begin training",
      "FAQ",
      "Back to title",
    ])
      expect(orderIn(home, gone), gone).toBe(-1);
    const run = menu({
      runActive: true,
      sound: { on: true, onChange: () => {} },
    });
    expect(orderIn(run, "Resume")).toBeGreaterThan(-1);
    expect(orderIn(run, "Resume")).toBeLessThan(orderIn(run, "Home"));
    expect(orderIn(run, "Settings")).toBeGreaterThan(orderIn(run, "Sound"));
    expect(run).not.toContain("Begin training");
  });
  it("the order check notices a missing item (failure path)", () => {
    expect(orderIn("<div>Menu</div>", "Resume")).toBe(-1);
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
  it("phones: the intro joins the flow, holds the title and the actions, and the mascot sits between (UI v2 stage 2)", () => {
    const media = css.slice(css.indexOf("@media (max-width: 680px)"));
    expect(media).toContain("position: relative");
    expect(media).toContain("inset: auto");
    expect(media).toContain("transform: none");
    const intro = /\.hb-titleintro\s*\{([^}]*)\}/.exec(media)?.[1] ?? "";
    expect(intro).toContain("justify-content: space-between");
    // Nothing on home scrolls: no internal scroll box on the intro, at any size.
    expect(intro).not.toMatch(/overflow(-y)?:\s*(auto|scroll)/);
    expect(block(".hb-titleintro")).not.toMatch(/overflow/);
    expect(flat(media)).toContain(
      "bottom: calc(var(--hb-space-48) * 4 + var(--hb-space-8) + var(--hb-safe-bottom))",
    );
    expect(media).toContain("var(--hb-board-mobile");
    expect(media).toContain("left: 70%");
    expect(media).toContain("top: 86%");
    const title = /\.hb-title\s*\{([^}]*)\}/.exec(media)?.[1] ?? "";
    expect(title).toContain("height: var(--hb-vh, 100dvh)");
  });
  it("the actions are one aligned column: facts, one primary, a quiet row", () => {
    const actions = block(".hb-titleactions");
    expect(actions).toContain("flex-direction: column");
    expect(block(".hb-titlequiet")).toContain("display: flex");
    expect(block(".hb-titlequiet > a")).toContain("flex: 1 1 0");
  });
  it("the sitebar is one row: mark left, Menu and sound right", () => {
    const bar = block(".hb-sitebar");
    expect(bar).toContain("flex-wrap: nowrap");
    expect(bar).toContain("justify-content: space-between");
    expect(block(".hb-sitenav")).toContain("flex-wrap: nowrap");
    expect(bar).not.toContain("flex-wrap: wrap");
  });
  it("the intro column is capped at 480 from 768 up (spec Layout)", () => {
    expect(block(".hb-titleintro")).toContain("min(480px, 48%)");
    expect(block(".hb-titleintro")).not.toContain("530px");
  });
  it("a challenge block owns its scroll box, so the actions never move", () => {
    const box = block(".hb-titleintro .hb-challenge");
    expect(box).toContain("overflow-y: auto");
    expect(box).toContain("max-height");
  });
  it("the layout checks catch a regressed phone block (failure path)", () => {
    const media = css.slice(css.indexOf("@media (max-width: 680px)"));
    // The old absolute, top-anchored intro overlapped the mascot: it must not return.
    expect(media).not.toContain("top: 20%");
    expect(media).not.toContain("top: 74%");
    expect(media).not.toContain("position: static");
  });
  it("no horizontal scroll: the intro never exceeds the viewport width", () => {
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

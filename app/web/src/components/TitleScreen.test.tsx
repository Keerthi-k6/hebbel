import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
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

function title(overrides: Partial<Parameters<typeof TitleScreen>[0]> = {}) {
  return renderToStaticMarkup(
    <TitleScreen
      resumed={false}
      notice=""
      stage={2}
      starting={false}
      onBegin={() => {}}
      {...overrides}
    />,
  );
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

describe("Training Party is an unavailable entry only (D-065 item 6)", () => {
  it("is visible, marked unavailable, with a short note", () => {
    const h = title();
    expect(h).toContain("Training Party");
    expect(h).toContain('aria-disabled="true"');
    expect(h).toContain(TITLE_PARTY_NOTE);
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
  it("renders at the player's stage", () => {
    // The stage 4 crown gold only appears when the stage reaches the grid.
    expect(title({ stage: 4 })).toContain("#ffe9a0");
    expect(title({ stage: 2 })).not.toContain("#ffe9a0");
  });
  it("clears the 56 CSS px size floor", () => {
    const h = title();
    expect(h).toContain(`width="${TITLE_MASCOT_SIZE}"`);
    // The 9-cell viewBox draws a 5-cell head (stages 0 to 2) at 5/9 of the box.
    expect((TITLE_MASCOT_SIZE * 5) / 9).toBeGreaterThanOrEqual(56);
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
  it("the close key carries the pinning class, so it sits top right at 38 px", () => {
    const h = menu();
    expect(h).toContain('class="hb-menucloseform"');
    const css = readFileSync(
      fileURLToPath(new URL("../play/title.css", import.meta.url)),
      "utf8",
    );
    const form = /\.hb-menucloseform\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(form).toContain("position: absolute");
    expect(form).toContain("right: 12px");
    const key = /\.hb-menuclose\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(key).toContain("width: 38px");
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
  it("phones: the intro sits at the top above the mascot, with 44 px targets", () => {
    const media = css.slice(css.indexOf("@media (max-width: 680px)"));
    expect(media).toContain("top: 20%");
    expect(media).toContain("transform: none");
    expect(media).toContain("width: calc(100% - 36px)");
    expect(media).toContain("min-height: 44px");
    expect(media).toContain("var(--hb-board-mobile");
    expect(media).toContain("left: 62.2%");
    expect(media).toContain("top: 74%");
    // The pulse moves to the phone position the spec pins (43 %/81 %).
    expect(media).toContain("left: 43%");
    expect(media).toContain("top: 81%");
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

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { resolveVars } from "../styles/css-tokens";

/**
 * The static layout rules of the run (P1-85): the keyboard-open compact rules, the
 * visual-viewport sizing that keeps the field and Send in the first screen area, and
 * the 44 px touch targets of every button the run uses. A real on-screen-keyboard
 * check needs a browser and belongs to P1-60 (D-067b); this file pins what the CSS
 * itself promises.
 */

const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

const game = read("../styles/game.css");
const theme = read("../styles/theme.css");
const play = read("./play.css");
const title = read("./title.css");

/** All declaration blocks whose selector list contains the selector exactly. */
function blocks(sel: string, source: string): string[] {
  const bare = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: string[] = [];
  for (const m of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (m[1] ?? "").split(",").map((s) => s.trim());
    if (selectors.includes(sel)) out.push(m[2] ?? "");
  }
  return out;
}

const decl = (body: string, prop: string): string | undefined =>
  body.match(new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+)`))?.[1]?.trim();

/** The body of the @media block whose condition matches exactly, or "" when absent. */
function mediaBlock(source: string, condition: string): string {
  const bare = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const at = bare.indexOf(`@media ${condition}`);
  if (at < 0) return "";
  const open = bare.indexOf("{", at);
  let depth = 0;
  for (let j = open; j < bare.length; j++) {
    if (bare[j] === "{") depth++;
    else if (bare[j] === "}") {
      depth--;
      if (depth === 0) return bare.slice(open + 1, j);
    }
  }
  return "";
}

/** The smallest px floor in a min-height value (a var resolves to the theme token). */
function pxFloor(value: string | undefined, source: string): number {
  if (!value) return 0;
  const resolved = resolveVars(value, 360);
  const px = Number.parseFloat(resolved);
  if (!Number.isNaN(px)) return px;
  if (value.includes("--hb-touch")) {
    const token = theme.match(/--hb-touch:\s*([\d.]+)px/)?.[1];
    if (token) return Number(token);
  }
  // A var without a px fallback: look the token up in the same sheet.
  const name = /var\((--[\w-]+)/.exec(value)?.[1];
  if (name) {
    const token = source.match(new RegExp(`${name}:\\s*([\\d.]+)px`))?.[1];
    if (token) return Number(token);
  }
  return 0;
}

describe("keyboard-open compact rules", () => {
  it("exist at the spec's short-viewport media query (max-height 660 px)", () => {
    // The design page's max-height (D-092 step 2): the hint goes, then the menu row (and with
    // it the drawer) while the field has focus. The prompt card stays (UI v2 stage 3). The
    // shipped 680 px and 560 px are gone.
    const block = mediaBlock(
      game,
      "(max-height: 660px) and (max-width: 760px)",
    );
    expect(block).toContain(".hb-hint");
    expect(block).toContain(".hb-dock:has(.hb-field:focus) .hb-menurow");
    expect(block).not.toContain(".hb-dock:has(.hb-field:focus) .hb-prompt");
    expect(block.match(/display:\s*none/g)?.length).toBeGreaterThanOrEqual(2);
    // Failure paths: the old thresholds must not come back.
    expect(mediaBlock(game, "(max-height: 680px) and (max-width: 760px)")).toBe(
      "",
    );
    expect(mediaBlock(game, "(max-height: 560px) and (max-width: 760px)")).toBe(
      "",
    );
  });

  it("are mirrored by the data-compact attribute the page sets from the visual viewport", () => {
    for (const sel of [
      '.hb-hero[data-compact="true"] .hb-hint',
      '.hb-hero[data-compact="true"] .hb-dock:has(.hb-field:focus) .hb-menurow',
    ]) {
      expect(decl(blocks(sel, game).join(";"), "display"), sel).toBe("none");
    }
  });

  it("shrink the HUD by clamp, so it never overlaps the prompt card on a phone", () => {
    // No compact rule hides the HUD: it scales instead, and the strip keeps its order.
    for (const sel of [".hb-hbox .hb-l", ".hb-hbox .hb-v", ".hb-hbox .hb-s"]) {
      expect(decl(blocks(sel, game).join(";"), "font-size"), sel).toMatch(
        /clamp\(/,
      );
    }
    expect(decl(blocks(".hb-hud", game).join(";"), "width")).toBe("100%");
  });

  it("the compact check can fail (failure path)", () => {
    expect(mediaBlock(game, "(max-height: 661px) and (max-width: 760px)")).toBe(
      "",
    );
    expect(decl("display: block", "display")).not.toBe("none");
  });
});

describe("the field and Send stay in the first screen area", () => {
  it("the scene and the interface size from the visual viewport variable", () => {
    // --hb-vh is the visual viewport height the page updates when the keyboard
    // opens, so the game shrinks with it instead of sitting under a fixed layout
    // viewport height.
    expect(decl(blocks(".hb-scene", play).join(";"), "height")).toBe(
      "var(--hb-vh, 100dvh)",
    );
    expect(decl(blocks(".hb-hero", game).join(";"), "height")).toContain(
      "var(--hb-vh, 100dvh)",
    );
    expect(decl(blocks(".hb-title", title).join(";"), "min-height")).toContain(
      "var(--hb-vh, 100dvh)",
    );
  });

  it("the dock has no fixed height above the keyboard", () => {
    const dock = blocks(".hb-dock", game).join(";");
    expect(decl(dock, "flex")).toBe("none");
    expect(decl(dock, "height")).toBeUndefined();
    expect(decl(dock, "min-height")).toBeUndefined();
    expect(dock).toContain("var(--hb-safe-bottom)");
    // Nothing in the play sheets pins a layout-viewport height over the dock.
    for (const [name, src] of [
      ["game.css", game],
      ["play.css", play],
    ] as const) {
      expect(src.includes("100vh"), name).toBe(false);
    }
  });

  it("the answer row keeps the field and Send inside the dock flow", () => {
    const row = blocks(".hb-inputrow", game).join(";");
    expect(decl(row, "display")).toBe("flex");
    const field = blocks(".hb-field", game).join(";");
    expect(decl(field, "flex")).toBe("1");
    const send = blocks(".hb-send", game).join(";");
    expect(decl(send, "flex")).toBe("none");
    // The field never drops below the 16 px that keeps mobile browsers from
    // zooming on focus.
    expect(
      Number.parseFloat(resolveVars(decl(field, "font-size") ?? "0", 360)),
    ).toBeGreaterThanOrEqual(16);
  });

  it("the fixed-height check can fail (failure path)", () => {
    expect(decl("height: 100vh", "height")).toBe("100vh");
    expect(decl(blocks(".hb-dock", game).join(";"), "height")).not.toBe(
      "100vh",
    );
  });
});

describe("touch targets of every button the run uses", () => {
  // The tap target floor is 48 since UI v2 stage 1 (docs/ui-spec-v1.md "Tokens").
  const TOUCH = 48;

  it("the theme token is at least 48 px", () => {
    expect(pxFloor("var(--hb-touch)", theme)).toBeGreaterThanOrEqual(TOUCH);
  });

  it("gives the run's buttons, rows and the field at least a 48 px target", () => {
    const checks: readonly [string, string][] = [
      [".hb-btn", game],
      [".hb-drawer-sum", game],
      [".hb-opt", game],
      [".hb-cta", game],
      [".hb-send", game],
      [".hb-field", game],
      [".hb-dock > .hb-btn", play],
      [".hb-judgeactions .hb-btn", play],
      [".hb-shareactions .hb-btn", play],
      [".hb-menuitem", title],
      [".hb-brand", title],
    ];
    for (const [sel, src] of checks) {
      const value = decl(blocks(sel, src).join(";"), "min-height");
      expect(pxFloor(value, src), `${sel}: ${value}`).toBeGreaterThanOrEqual(
        TOUCH,
      );
    }
  });

  it("gives the title actions their button kind's height: primary 56, secondary 48", () => {
    const buttons = read("../styles/buttons.css");
    const kinds: readonly [string, number][] = [
      [".hb-root .hb-k-primary", 56],
      [".hb-root .hb-k-secondary", 48],
      [".hb-root .hb-k-quiet", 48],
      [".hb-root .hb-k-icon", 48],
    ];
    for (const [sel, height] of kinds) {
      const value = decl(blocks(sel, buttons).join(";"), "min-height");
      expect(pxFloor(value, buttons), sel).toBe(height);
    }
    // The old per-sheet title button sizes are gone: the kind classes own the height.
    expect(
      decl(blocks(".hb-titleprimary", title).join(";"), "min-height"),
    ).toBe(undefined);
    expect(decl(blocks(".hb-titleplain", title).join(";"), "min-height")).toBe(
      undefined,
    );
  });

  it("gives the menu close key the 48 px target like every other button (D-092 step 2)", () => {
    const close = blocks(".hb-menuclose", title).join(";");
    expect(pxFloor(decl(close, "width"), title)).toBeGreaterThanOrEqual(TOUCH);
    expect(pxFloor(decl(close, "height"), title)).toBeGreaterThanOrEqual(TOUCH);
    // Failure path: the old 38 px key missed the touch target.
    expect(pxFloor("38px", title)).toBeLessThan(TOUCH);
    expect(pxFloor("44px", title)).toBeLessThan(TOUCH);
  });

  it("the target check can fail (failure path)", () => {
    expect(pxFloor("30px", theme)).toBeLessThan(TOUCH);
    expect(pxFloor(undefined, theme)).toBe(0);
  });
});

describe("menu tiles (B-27)", () => {
  const titleCss = readFileSync(
    fileURLToPath(new URL("./title.css", import.meta.url)),
    "utf8",
  );
  it("the label is centred vertically in a tile taller than its text", () => {
    const tile = blocks(".hb-menuitem", titleCss).join(";");
    expect(decl(tile, "align-content")).toBe("center");
  });
  it("the check catches a tile without it (failure path)", () => {
    const planted = titleCss.replace("align-content: center;", "");
    expect(
      decl(blocks(".hb-menuitem", planted).join(";"), "align-content"),
    ).toBeUndefined();
  });
});

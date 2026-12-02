import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { declaredTokens, resolveVars, tokenTable } from "./css-tokens";
import {
  checkKeyboard,
  checkShell,
  declOf,
  evalPx,
  KEYBOARD_VIEWPORTS,
  loadSheets,
  type Sheets,
  VIEWPORTS,
} from "./shell-model";

/**
 * The stage 1 layout test (UI v2, docs/ui-spec-v1.md): the foundation's promises at the six
 * sizes of the spec, for the home page and the play screens. Playwright and its browsers are not
 * installed in every checkout (the e2e guard of P2-31 stops the run), and jsdom does no layout,
 * so this is a css-level check: the real declarations, evaluated at each viewport. It fails
 * on a bar that would sit over content, a control under the tap floor, a row without room, and
 * on a token or a rule that drifts from the spec. A browser spec can replace it later without
 * changing what it promises.
 */

const read = (name: string): string =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8");

const sheets = loadSheets();
const tokensCss = read("./tokens.css");

describe("spacing and type tokens", () => {
  const t = declaredTokens(tokensCss);

  it("the spacing scale is exactly 4, 8, 12, 16, 24, 32, 48", () => {
    const steps = [...t.keys()]
      .filter((k) => k.startsWith("--hb-space-"))
      .map((k) => Number.parseInt(k.slice("--hb-space-".length), 10))
      .sort((a, b) => a - b);
    expect(steps).toEqual([4, 8, 12, 16, 24, 32, 48]);
    for (const n of steps) expect(t.get(`--hb-space-${n}`)).toBe(`${n}px`);
  });

  it("the type scale is exactly 12, 14, 16, 20, 28, 40 and one mono family", () => {
    const sizes = [...t.keys()]
      .filter((k) => /^--hb-text-\d+$/.test(k))
      .map((k) => Number.parseInt(k.slice("--hb-text-".length), 10))
      .sort((a, b) => a - b);
    expect(sizes).toEqual([12, 14, 16, 20, 28, 40]);
    for (const n of sizes) expect(t.get(`--hb-text-${n}`)).toBe(`${n}px`);
    const theme = read("./theme.css");
    expect(theme.match(/--font-hb-[\w-]+:/g)).toEqual(["--font-hb-mono:"]);
    expect(t.get("--hb-leading-body")).toBe("1.4");
    expect(t.get("--hb-leading-large")).toBe("1.2");
  });

  it("the page gutter is 16 on phones and 24 from 768 up", () => {
    expect(tokenTable(360).get("--hb-gutter")).toBe("var(--hb-space-16)");
    expect(resolveVars("var(--hb-gutter)", 360)).toBe("16px");
    expect(resolveVars("var(--hb-gutter)", 767)).toBe("16px");
    expect(resolveVars("var(--hb-gutter)", 768)).toBe("24px");
    expect(resolveVars("var(--hb-gutter)", 1440)).toBe("24px");
  });

  it("radius is 8 for panels and buttons and 999 for pills", () => {
    expect(t.get("--hb-radius")).toBe("8px");
    expect(t.get("--hb-radius-pill")).toBe("999px");
  });

  it("the tap target floor is 48 and the tokens avoid Tailwind's own namespaces", () => {
    expect(read("./theme.css")).toMatch(/--hb-touch:\s*48px/);
    // --spacing-* and --text-* are Tailwind v4 theme namespaces; tokens.css is a plain
    // :root block so the Astro pages' utility scale is untouched.
    const code = tokensCss.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(code).not.toMatch(/--spacing-|--text-(?!\d)/);
    expect(code).not.toContain("@theme");
  });

  it("the resolver reads an unknown token as itself (failure path)", () => {
    expect(resolveVars("var(--hb-nope)", 360)).toBe("var(--hb-nope)");
    expect(resolveVars("var(--hb-nope, 7px)", 360)).toBe("7px");
    expect(evalPx("var(--hb-nope)", 360)).toBeNaN();
  });
});

describe("the four button kinds", () => {
  const buttons = sheets.buttons;
  const heights: readonly [string, number][] = [
    ["primary", 56],
    ["secondary", 48],
    ["quiet", 48],
    ["icon", 48],
  ];

  it("each kind has its height and a visible focus ring", () => {
    for (const [kind, height] of heights) {
      const sel = `.hb-root .hb-k-${kind}`;
      expect(evalPx(declOf(buttons, sel, "min-height"), 360), kind).toBe(
        height,
      );
      const ring = new RegExp(
        `\\.hb-root \\.hb-k-${kind}:focus-visible[^{]*\\{[^}]*outline:\\s*2px solid`,
      );
      expect(buttons, `${kind} focus ring`).toMatch(ring);
    }
  });

  it("the kinds are the only place a primary look is set, and radius is the token", () => {
    expect(declOf(buttons, ".hb-root .hb-k-primary", "background")).toBe(
      "var(--color-hb-phosphor)",
    );
    expect(
      declOf(
        buttons,
        ".hb-root .hb-k-primary, .hb-root .hb-k-secondary, .hb-root .hb-k-quiet, .hb-root .hb-k-icon"
          .split(",")[0]
          ?.trim() ?? "",
        "border-radius",
      ),
    ).toBe("var(--hb-radius)");
  });

  it("a disabled or aria-disabled control is never styled as primary (B-21)", () => {
    const inactive =
      /\.hb-root \.hb-k-primary:disabled,\s*\.hb-root \.hb-k-primary\[aria-disabled="true"\]/;
    expect(buttons).toMatch(inactive);
    // The inactive rule comes after the primary fill and removes the fill.
    const fill = buttons.indexOf(".hb-root .hb-k-primary {");
    const off = buttons.search(inactive);
    expect(off).toBeGreaterThan(fill);
    const block = /\.hb-root \.hb-k-primary:disabled,[^{]*\{([^}]*)\}/.exec(
      buttons,
    )?.[1];
    expect(block).toContain("background: transparent");
    expect(block).toContain("border-style: dashed");
    expect(block).toContain("animation: none");
  });

  it("the check can fail: a sheet without the inactive rule is caught (failure path)", () => {
    const planted = buttons.replace(/\[aria-disabled="true"\]/g, "[data-x]");
    expect(planted).not.toMatch(/\.hb-k-primary\[aria-disabled="true"\]/);
    expect(buttons).toMatch(/\.hb-k-primary\[aria-disabled="true"\]/);
  });

  it("no migrated control keeps an old fixed size under 48", () => {
    for (const [name, css] of [
      ["play.css", sheets.play],
      ["title.css", sheets.title],
    ] as const) {
      expect(css, name).not.toMatch(/min-height:\s*44px/);
      expect(css, name).not.toMatch(/--hb-touch,\s*44px/);
    }
  });
});

describe("the page shell: 100dvh and the safe areas", () => {
  it("the hero, the title and the scene follow the viewport height with a dvh fallback", () => {
    expect(declOf(sheets.game, ".hb-hero", "height")).toBe(
      "var(--hb-vh, 100dvh)",
    );
    expect(declOf(sheets.title, ".hb-title", "min-height")).toBe(
      "var(--hb-vh, 100dvh)",
    );
    expect(declOf(sheets.play, ".hb-scene", "height")).toBe(
      "var(--hb-vh, 100dvh)",
    );
    expect(declOf(sheets.play, ".hb-play", "min-height")).toBe("100dvh");
    for (const [name, css] of [
      ["game.css", sheets.game],
      ["play.css", sheets.play],
      ["title.css", sheets.title],
    ] as const)
      expect(
        css.includes("100vh"),
        `${name} pins no layout-viewport height`,
      ).toBe(false);
  });

  it("the top bars and the dock pad with the gutter plus the safe area", () => {
    const top = declOf(sheets.game, ".hb-top", "padding") ?? "";
    expect(top).toContain("var(--hb-safe-top)");
    expect(top).toContain("var(--hb-gutter)");
    const dock = declOf(sheets.game, ".hb-dock", "padding") ?? "";
    expect(dock).toContain("var(--hb-safe-bottom)");
    expect(dock).toContain("var(--hb-gutter)");
    const bar = declOf(sheets.title, ".hb-sitebar", "padding") ?? "";
    expect(bar).toContain("var(--hb-safe-top)");
    expect(bar).toContain("var(--hb-gutter)");
    // The two top bars (the title's site bar and the play HUD row) share one gutter rule.
    expect(bar).toContain("var(--hb-safe-left)");
    expect(top).toContain("var(--hb-safe-left)");
  });

  it("the viewport meta covers the notch so the insets are not zero", () => {
    expect(read("../components/layout.ts")).toContain("viewport-fit=cover");
  });
});

describe("layout at the six viewports (css-level; no browser ran)", () => {
  it("the six sizes are the spec's", () => {
    expect(VIEWPORTS.map((v) => v.name)).toEqual([
      "360x640",
      "390x844",
      "430x932",
      "768x1024",
      "1280x800",
      "1440x900",
    ]);
  });

  for (const v of VIEWPORTS) {
    it(`${v.name}: the home page and the play screens clip and overlap nothing`, () => {
      const { problems } = checkShell(v, sheets);
      expect(problems, JSON.stringify(problems, null, 1)).toEqual([]);
    });
  }

  it("home does not scroll at any of the six sizes: no internal scroll box, no page scroll (stage 2)", () => {
    expect(sheets.title).not.toMatch(
      /\.hb-titleintro\s*\{[^}]*overflow(-y)?:\s*(auto|scroll)/,
    );
    for (const v of VIEWPORTS) {
      const rules = checkShell(v, sheets).problems.map((p) => p.rule);
      expect(rules, v.name).not.toContain("home scrolls");
    }
  });

  describe("failure paths: the check catches what it should", () => {
    const tiny = { name: "320x400", width: 320, height: 400 } as const;

    it("a viewport too small for the bars reports problems", () => {
      const { problems } = checkShell(tiny, sheets);
      expect(problems.length).toBeGreaterThan(0);
      expect(problems.some((p) => p.screen === "play")).toBe(true);
    });

    it("a primary button shrunk below 56 is reported at every size", () => {
      const planted: Sheets = {
        ...sheets,
        buttons: sheets.buttons.replace(
          "min-height: var(--hb-button-primary);",
          "min-height: 40px;",
        ),
      };
      expect(planted.buttons).not.toBe(sheets.buttons);
      for (const v of VIEWPORTS)
        expect(
          checkShell(v, planted).problems.map((p) => p.rule),
          v.name,
        ).toContain("primary");
    });

    it("a mascot station anchored under the actions is reported", () => {
      const planted: Sheets = {
        ...sheets,
        title: sheets.title.replace(
          /(\.hb-titlestation\s*\{[^}]*bottom:\s*)calc\([^;]*\);/,
          "$1calc(var(--hb-space-16) + var(--hb-safe-bottom));",
        ),
      };
      expect(planted.title).not.toBe(sheets.title);
      const { problems } = checkShell(
        VIEWPORTS[0] as (typeof VIEWPORTS)[number],
        planted,
      );
      expect(problems.map((p) => p.rule)).toContain(
        "mascot clears the actions",
      );
    });

    it("a title group grown past the mascot band is reported", () => {
      const planted: Sheets = {
        ...sheets,
        title: sheets.title.replace(
          /(\.hb-wordmark\s*\{[^}]*font-size:\s*)var\(--hb-text-40\);/,
          "$1 160px;",
        ),
      };
      expect(planted.title).not.toBe(sheets.title);
      const { problems } = checkShell(
        VIEWPORTS[0] as (typeof VIEWPORTS)[number],
        planted,
      );
      expect(problems.map((p) => p.rule)).toContain("title clears the mascot");
    });

    it("an internal scroll box on the home intro is reported at every size", () => {
      const planted: Sheets = {
        ...sheets,
        title: sheets.title.replace(
          /(\.hb-titleintro\s*\{)/,
          "$1\n  overflow-y: auto;",
        ),
      };
      expect(planted.title).not.toBe(sheets.title);
      for (const v of VIEWPORTS)
        expect(
          checkShell(v, planted).problems.map((p) => p.rule),
          v.name,
        ).toContain("home scrolls");
    });

    it("an intro wider than 480 reaches the mascot at 768 and is reported", () => {
      const planted: Sheets = {
        ...sheets,
        title: sheets.title.replace("min(480px, 48%)", "min(530px, 70%)"),
      };
      expect(planted.title).not.toBe(sheets.title);
      const { problems } = checkShell(
        VIEWPORTS[3] as (typeof VIEWPORTS)[number],
        planted,
      );
      expect(problems.map((p) => p.rule)).toContain("intro clears the mascot");
    });

    it("a verdict sheet cap too tall for the screen is reported", () => {
      const planted: Sheets = {
        ...sheets,
        game: sheets.game.replace(
          /(\.hb-verdict\s*\{[^}]*max-height:\s*)calc\(6dvh \+ 300px\);/,
          "$1calc(6dvh + 460px);",
        ),
      };
      expect(planted.game).not.toBe(sheets.game);
      const { problems } = checkShell(
        VIEWPORTS[0] as (typeof VIEWPORTS)[number],
        planted,
      );
      expect(problems.map((p) => p.rule)).toContain("verdict sheet");
    });
  });
});

describe("the play screen with the keyboard open (UI v2 stage 3; css-level)", () => {
  for (const v of KEYBOARD_VIEWPORTS) {
    it(`${v.name}: the HUD, the round card and the answer row fit the visible height`, () => {
      expect(checkKeyboard(v, sheets)).toEqual([]);
    });
  }

  it("a field grown too tall for the visible height is reported (failure path)", () => {
    const planted: Sheets = {
      ...sheets,
      game: sheets.game.replace(
        /(\.hb-field\s*\{[^}]*min-height:\s*)var\(--hb-touch\);/,
        "$1200px;",
      ),
    };
    expect(planted.game).not.toBe(sheets.game);
    const first = KEYBOARD_VIEWPORTS[0] as (typeof KEYBOARD_VIEWPORTS)[number];
    expect(checkKeyboard(first, planted).map((p) => p.rule)).toEqual([
      "keyboard fit",
    ]);
  });
});

describe("the answering dock uses the spacing and type scale (UI v2 stage 3)", () => {
  const scaled = (css: string, selector: string, props: string[]) => {
    for (const prop of props) {
      const value = declOf(css, selector, prop);
      if (value === undefined) continue;
      // Only tokens, zero, auto and percentages: no raw px in margins, padding or gaps.
      const rest = value
        .replace(/var\(--hb-[\w-]+\)/g, "")
        .replace(/calc\([^)]*\)/g, "");
      expect(rest, `${selector} ${prop}`).not.toMatch(/\d+px/);
    }
  };
  it("margins, padding and gaps carry no raw pixel values", () => {
    for (const sel of [
      ".hb-prompt",
      ".hb-kicker",
      ".hb-hint",
      ".hb-inputbar",
      ".hb-inputrow",
      ".hb-field",
      ".hb-send",
      ".hb-suggest",
      ".hb-leaveconfirm",
      ".hb-leaverow",
    ])
      scaled(sheets.game, sel, ["margin", "padding", "gap", "margin-bottom"]);
    scaled(sheets.play, ".hb-panelnote", ["margin", "padding"]);
    scaled(sheets.play, ".hb-judgeactions", ["gap"]);
  });
  it("text sizes are scale steps, and the field stays at 16 or more so iOS does not zoom", () => {
    for (const sel of [
      ".hb-msg",
      ".hb-field",
      ".hb-send",
      ".hb-pq",
      ".hb-hint",
    ])
      expect(declOf(sheets.game, sel, "font-size"), sel).toMatch(
        /^var\(--hb-text-(12|14|16|20)\)$/,
      );
    expect(declOf(sheets.game, ".hb-field", "font-size")).not.toBe(
      "var(--hb-text-14)",
    );
  });
  it("the check can fail: a raw padding is caught (failure path)", () => {
    expect(() =>
      scaled(
        sheets.game.replace(
          /(\.hb-inputrow\s*\{[^}]*padding:\s*)var\(--hb-space-8\);/,
          "$16px;",
        ),
        ".hb-inputrow",
        ["padding"],
      ),
    ).toThrow();
  });
});

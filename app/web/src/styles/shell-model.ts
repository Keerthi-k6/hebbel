import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolveVars } from "./css-tokens";

/**
 * A css-level model of the page shell (UI v2 stage 1, docs/ui-spec-v1.md "Layout"). jsdom does
 * no layout and Playwright is not always present (the e2e guard of P2-31), so this module does
 * the arithmetic the shell's rules promise: given a viewport it reads the real declarations
 * (tokens.css, buttons.css, title.css, game.css, play.css) and reports every place where a bar
 * would sit over content, a control would fall under the tap floor, or a row would run out of
 * width. It is an estimate of the CSS, not a measurement of a browser. The real check is a
 * Playwright layout spec once browsers exist; this model catches a bad token or rule today.
 */

export interface Viewport {
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

/** The six sizes of the spec: three phones, a tablet, a laptop and a large laptop. */
export const VIEWPORTS: readonly Viewport[] = [
  { name: "360x640", width: 360, height: 640 },
  { name: "390x844", width: 390, height: 844 },
  { name: "430x932", width: 430, height: 932 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "1280x800", width: 1280, height: 800 },
  { name: "1440x900", width: 1440, height: 900 },
];

/** The phone breakpoint of title.css, in px. */
const PHONE_MAX = 680;
/** The mono glyph width as a share of the font size (an estimate, as in game-css.test.ts). */
const MONO_EM = 0.6;
/** The mascot band on the title: the 108 px mascot plus its pad (estimate, from title.css). */
const MASCOT_BAND = 120;
/** The network needs this much free height between the bars to read as a scene. */
const SCENE_MIN = 120;

const read = (name: string): string =>
  readFileSync(fileURLToPath(new URL(name, import.meta.url)), "utf8");

export interface Sheets {
  readonly buttons: string;
  readonly title: string;
  readonly game: string;
  readonly play: string;
}

export function loadSheets(): Sheets {
  return {
    buttons: read("./buttons.css"),
    title: read("../play/title.css"),
    game: read("./game.css"),
    play: read("../play/play.css"),
  };
}

const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** The last declaration of a property in the rules whose selector list holds `sel`. */
export function declOf(
  css: string,
  sel: string,
  prop: string,
): string | undefined {
  let found: string | undefined;
  for (const m of strip(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (m[1] ?? "").split(",").map((s) => s.trim());
    if (!selectors.includes(sel)) continue;
    const v = new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+)`).exec(
      m[2] ?? "",
    )?.[1];
    if (v) found = v.trim();
  }
  return found;
}

/** The declarations of a selector inside the first @media block that starts with `query`. */
function mediaDecl(
  css: string,
  query: string,
  sel: string,
  prop: string,
): string | undefined {
  const bare = strip(css);
  const at = bare.indexOf(`@media ${query}`);
  if (at < 0) return undefined;
  const open = bare.indexOf("{", at);
  let depth = 0;
  for (let j = open; j < bare.length; j++) {
    if (bare[j] === "{") depth++;
    else if (bare[j] === "}") {
      depth--;
      if (depth === 0) return declOf(bare.slice(open + 1, j), sel, prop);
    }
  }
  return undefined;
}

/**
 * Evaluates a length made of px terms, plain numbers, + - * and calc() or parentheses, with
 * tokens and the safe-area insets resolved. NaN when it holds anything else (a dvh, a clamp).
 */
export function evalPx(
  value: string | undefined,
  width: number,
  safe = 0,
): number {
  if (!value) return Number.NaN;
  const r = resolveVars(value, width, {
    "safe-area-inset-top": safe,
    "safe-area-inset-bottom": safe,
  })
    .replace(/calc\(/g, "(")
    .replace(/px/g, "")
    .replace(/\s+/g, "");
  if (!/^[\d.+\-*()]+$/.test(r)) return Number.NaN;
  let i = 0;
  const num = (): number => {
    if (r[i] === "(") {
      i++;
      const v = sum();
      i++;
      return v;
    }
    const m = /^-?[\d.]+/.exec(r.slice(i));
    if (!m) return Number.NaN;
    i += m[0].length;
    return Number(m[0]);
  };
  const prod = (): number => {
    let v = num();
    while (r[i] === "*") {
      i++;
      v *= num();
    }
    return v;
  };
  function sum(): number {
    let v = prod();
    while (r[i] === "+" || r[i] === "-") {
      const op = r[i++];
      const t = prod();
      v = op === "+" ? v + t : v - t;
    }
    return v;
  }
  const out = sum();
  return i === r.length ? out : Number.NaN;
}

export interface ShellProblem {
  readonly screen: "home" | "play";
  readonly viewport: string;
  readonly rule: string;
  readonly detail: string;
}

export interface ShellReport {
  readonly problems: ShellProblem[];
}

/** Notch and home-indicator estimates for a tall phone with browser chrome; none elsewhere. */
function safeFor(v: Viewport): { top: number; bottom: number } {
  if (v.width > PHONE_MAX || v.height < 800) return { top: 0, bottom: 0 };
  return { top: 47, bottom: 34 };
}

const textWidth = (chars: number, fontPx: number): number =>
  chars * fontPx * MONO_EM;

/**
 * Reports the shell's problems at one viewport. `sheets` is injectable so a test can plant a
 * broken rule and watch the check fail.
 */
export function checkShell(v: Viewport, sheets: Sheets): ShellReport {
  const problems: ShellProblem[] = [];
  const add = (screen: "home" | "play", rule: string, detail: string) => {
    problems.push({ screen, viewport: v.name, rule, detail });
  };
  const w = v.width;
  const h = v.height;
  const safe = safeFor(v);
  const tok = (name: string): number =>
    Number.parseFloat(resolveVars(`var(${name})`, w));
  const gutter = tok("--hb-gutter");
  const touch = tok("--hb-touch");
  // The heights the kind classes really set, not the token they should come from.
  const kindHeight = (kind: string): number =>
    evalPx(declOf(sheets.buttons, `.hb-root .hb-k-${kind}`, "min-height"), w);
  const primary = kindHeight("primary");
  const secondary = kindHeight("secondary");
  const quiet = kindHeight("quiet");
  const icon = kindHeight("icon");
  const s4 = tok("--hb-space-4");
  const s8 = tok("--hb-space-8");
  const s12 = tok("--hb-space-12");
  const s24 = tok("--hb-space-24");

  // Scale and floors: a missing or shrunk token fails at every size.
  if (!(gutter >= 16)) add("home", "gutter", `gutter ${gutter} is under 16`);
  if (w >= 768 && gutter !== 24)
    add("home", "gutter", `gutter ${gutter}, expected 24 from 768 up`);
  if (!(touch >= 48))
    add("home", "tap target", `--hb-touch ${touch} is under 48`);
  if (!(primary >= 56))
    add("home", "primary", `primary height ${primary} is under 56`);
  if (!(secondary >= 48))
    add("home", "secondary", `secondary height ${secondary} is under 48`);
  if (!(quiet >= 48))
    add("home", "quiet", `quiet hit area ${quiet} is under 48`);
  if (!(icon >= 48)) add("home", "icon", `icon height ${icon} is under 48`);
  const content = w - 2 * gutter;
  if (content < 280)
    add("home", "width", `content ${content} cannot hold a button label`);

  // The dock (bottom bar) of the play screens: the 48 touch row inside the Controls pill's own
  // vertical padding, the dock's 8 padding and the home indicator.
  const pillPad = evalPx(
    declOf(sheets.game, ".hb-drawer", "padding")?.split(" ")[0],
    w,
  );
  const dockRow = touch + 2 * (Number.isNaN(pillPad) ? 0 : pillPad);
  const dock = dockRow + s8 + safe.bottom;

  // ---- Home (UI v2 stage 2): one screen, no scroll, no dock ----
  // The top bar is one row: the mark on the left, the Menu key and the sound icon on the right.
  const brandW = textWidth(6, 16) + 14 + 8;
  const navW = textWidth(4, 14) + 24 + 48 + s8; // Menu (icon kind, 12 side padding) + sound
  if (brandW + navW + s8 > content)
    add(
      "home",
      "top bar",
      `the mark and the nav need ${Math.round(brandW + navW + s8)} px, the row has ${content}`,
    );
  const topBar = safe.top + s8 + touch;
  // The tallest actions stack, read from the kinds and the sheet: the facts line (or the
  // finished day's score line), the primary, the "Come back tomorrow" note and the quiet row.
  const comeBack = evalPx(
    declOf(
      sheets.title,
      ".hb-root .hb-titleactions .hb-titlecomeback",
      "min-height",
    ),
    w,
  );
  const factsH = 12 * 1.4;
  const actionsH =
    factsH + primary + (Number.isNaN(comeBack) ? 0 : comeBack) + quiet + 3 * s8;
  // The title group: wordmark and headline sizes come from the sheet, so a planted bigger one
  // is caught. Two note lines of allowance (a load notice and a storage note).
  const wordmark = evalPx(declOf(sheets.title, ".hb-wordmark", "font-size"), w);
  const headline = evalPx(
    declOf(sheets.title, ".hb-titlehead", "font-size"),
    w,
  );
  const heroH =
    (Number.isNaN(wordmark) ? 0 : wordmark) * 1.2 +
    s8 +
    (Number.isNaN(headline) ? 0 : headline) * 1.2 +
    s8 +
    2 * (12 * 1.4);
  const challengeCap = evalPx(
    declOf(sheets.title, ".hb-titleintro .hb-challenge", "max-height"),
    w,
  );
  const intro = declOf(sheets.title, ".hb-titleintro", "overflow");
  const introY = declOf(sheets.title, ".hb-titleintro", "overflow-y");
  const phoneIntroY = mediaDecl(
    sheets.title,
    "(max-width: 680px)",
    ".hb-titleintro",
    "overflow-y",
  );
  for (const o of [intro, introY, phoneIntroY])
    if (o && /auto|scroll/.test(o))
      add("home", "home scrolls", `the home intro has overflow ${o}`);

  if (w <= PHONE_MAX) {
    const phone = "(max-width: 680px)";
    const margin = mediaDecl(sheets.title, phone, ".hb-titleintro", "margin")
      ?.split(/\s+(?=calc\()/)
      .map((t) => t.trim());
    // top, right, bottom, left: the bottom term is the gap under the actions.
    const bottomGap = evalPx(margin?.[2], w, safe.bottom);
    const stationBottom = evalPx(
      mediaDecl(sheets.title, phone, ".hb-titlestation", "bottom"),
      w,
      safe.bottom,
    );
    if (Number.isNaN(bottomGap))
      add("home", "intro margin", "the intro's bottom margin is unreadable");
    // The mascot stands above the actions stack, its pad bottom 8 clear of it.
    const actionsTop = bottomGap + actionsH;
    if (Number.isNaN(stationBottom) || stationBottom < actionsTop + s8)
      add(
        "home",
        "mascot clears the actions",
        `station bottom ${stationBottom} < actions ${Math.round(actionsTop)} + 8`,
      );
    // The title group ends above the mascot's band, even with a challenge block.
    const titleEnd = topBar + s12 + heroH;
    const mascotTop =
      h - (Number.isNaN(stationBottom) ? 0 : stationBottom) - MASCOT_BAND;
    if (titleEnd > mascotTop)
      add(
        "home",
        "title clears the mascot",
        `title group ends at ${Math.round(titleEnd)}, the mascot band starts at ${Math.round(mascotTop)}`,
      );
    const withChallenge =
      titleEnd + s8 + (Number.isNaN(challengeCap) ? 0 : challengeCap);
    if (withChallenge > mascotTop)
      add(
        "home",
        "challenge clears the mascot",
        `with a challenge block the title group ends at ${Math.round(withChallenge)}, the mascot band starts at ${Math.round(mascotTop)}`,
      );
    // Nothing scrolls: the title group and the actions must both fit in the viewport.
    if (titleEnd > h - actionsTop)
      add(
        "home",
        "home scrolls",
        `title group ends at ${Math.round(titleEnd)}, the actions start at ${Math.round(h - actionsTop)}`,
      );
  } else {
    // Absolute intro, centred between the bars, in the left column (no wider than 480); the
    // mascot sits at 75.2%.
    const introLeft = Math.max(28, (w - 1160) / 2);
    const cap = /min\(\s*(\d+)px,\s*(\d+)%\s*\)/.exec(
      // The base rule only: the phone media block resets the width to auto.
      declOf(
        sheets.title.split("@media")[0] ?? "",
        ".hb-titleintro",
        "width",
      ) ?? "",
    );
    const introW = cap
      ? Math.min(Number(cap[1]), (w * Number(cap[2])) / 100)
      : Number.POSITIVE_INFINITY;
    if (!cap || Number(cap[1]) > 480)
      add("home", "intro width", "the intro column is not capped at 480 px");
    const mascotLeft = w * 0.752 - 54;
    if (introLeft + introW > mascotLeft - s8)
      add(
        "home",
        "intro clears the mascot",
        `intro right ${Math.round(introLeft + introW)} reaches the mascot at ${Math.round(mascotLeft)}`,
      );
    // heroH counts two note lines; the intro's own 24 gap sits between the groups.
    const needed = heroH + s24 + actionsH;
    const top = h / 2 - 0.45 * needed;
    const bottom = h / 2 + 0.55 * needed;
    if (top < topBar || bottom > h - s8)
      add(
        "home",
        "intro fits",
        `intro ${Math.round(needed)} high runs from ${Math.round(top)} to ${Math.round(bottom)}; the bars leave ${Math.round(topBar)} to ${Math.round(h - s8)}`,
      );
  }

  // ---- Play ----
  const hud = 2 * s4 + 18 * 1.1 + 2 * (12 * 1.4); // padding, value, two labels (estimate)
  const topPlay = safe.top + s8 + hud;
  const qFont = 20; // --hb-text-20, the prompt line
  const compact = w <= 760 && h <= 660;
  const prompt =
    2 * (w > 760 ? 16 : s12) +
    (12 * 1.5 + 4) +
    (w <= 430 ? 3 : 1) * qFont * 1.25 + // a long prompt wraps to three lines on a phone
    (compact ? 0 : 12 * 1.5 + s8);
  const inputRow = 2 * s8 + touch; // row padding 8, field and Send at the touch floor
  const dockAnswer = prompt + inputRow + 1.4 * 14 + 3 * s8 + dock;
  // The verdict panel (stage 3) and the result sheet replace the prompt and the input row:
  // each one's cap plus the Controls row. Both caps are checked against the free scene.
  const capOf = (selector: string): number => {
    const m = /calc\(\s*([\d.]+)dvh\s*\+\s*([\d.]+)px\s*\)/.exec(
      declOf(sheets.game, selector, "max-height") ?? "",
    );
    return m ? (Number(m[1]) * h) / 100 + Number(m[2]) : Number.NaN;
  };
  const dockVerdict = capOf(".hb-verdict") + s8 + dock;
  const dockSheet = capOf(".hb-reveal.hb-sheet") + s8 + dock;
  for (const [what, dockH] of [
    ["answering dock", dockAnswer],
    ["verdict sheet", dockVerdict],
    ["result sheet", dockSheet],
  ] as const) {
    const free = h - topPlay - dockH;
    if (Number.isNaN(free) || free < SCENE_MIN)
      add(
        "play",
        what,
        `free scene height ${Math.round(free)} < ${SCENE_MIN} (top bar ${Math.round(topPlay)}, dock ${Math.round(dockH)})`,
      );
  }
  // The send row: timer 48, Send 64 at least, two gaps and the row padding, inside the gutters.
  const field = content - (48 + 64 + 2 * s8 + s12);
  if (field < 120)
    add("play", "answer row", `the field would be ${field} px wide`);
  return { problems };
}

/** The keyboard heights the spec cares about: the visual viewport left above an open keyboard. */
export const KEYBOARD_VIEWPORTS: readonly Viewport[] = [
  { name: "360x340", width: 360, height: 340 },
  { name: "390x450", width: 390, height: 450 },
  { name: "430x480", width: 430, height: 480 },
];

/**
 * With the keyboard open the visual viewport is short. The play screen keeps the HUD, the round
 * card (a three-line prompt on a phone), the message line and the answer row, and nothing else:
 * the hint and the menu row step aside. Reports a problem when those do not fit the visible
 * height, so the keyboard would cover the field. Reads the declarations from `sheets`.
 */
export function checkKeyboard(v: Viewport, sheets: Sheets): ShellProblem[] {
  const w = v.width;
  const tok = (name: string): number =>
    Number.parseFloat(resolveVars(`var(${name})`, w));
  const s4 = tok("--hb-space-4");
  const s8 = tok("--hb-space-8");
  const s12 = tok("--hb-space-12");
  const field = evalPx(declOf(sheets.game, ".hb-field", "min-height"), w);
  const rowPad = evalPx(declOf(sheets.game, ".hb-inputrow", "padding"), w);
  const hud = 2 * s4 + 18 * 1.1 + 2 * (12 * 1.4);
  const prompt = 2 * s12 + (12 * 1.5 + s4) + (w <= 430 ? 3 : 2) * 20 * 1.25;
  const row = 2 * (Number.isNaN(rowPad) ? 0 : rowPad) + field;
  const total = s8 + hud + prompt + 1.4 * 14 + s4 + row + 2 * s8;
  if (Number.isNaN(field) || total > v.height)
    return [
      {
        screen: "play",
        viewport: v.name,
        rule: "keyboard fit",
        detail: `HUD, round card and answer row need ${Math.round(total)} px, the keyboard leaves ${v.height}`,
      },
    ];
  return [];
}

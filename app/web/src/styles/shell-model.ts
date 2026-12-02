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
  /** Notes, not problems: the home intro scrolls inside its own panel at this size. */
  readonly scrolls: string[];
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
  const scrolls: string[] = [];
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

  // The dock (bottom bar): the 48 touch row inside the Controls pill's own vertical padding,
  // the dock's 8 padding and the home indicator.
  const pillPad = evalPx(
    declOf(sheets.game, ".hb-drawer", "padding")?.split(" ")[0],
    w,
  );
  const dockRow = touch + 2 * (Number.isNaN(pillPad) ? 0 : pillPad);
  const dock = dockRow + s8 + safe.bottom;

  // ---- Home ----
  const brandW = textWidth(6, 16) + 14 + 8;
  const navW =
    textWidth(11, 14) + // How to play (quiet, 8 side padding, 14 px in the nav)
    16 +
    textWidth(12, 14) + // Hall of Fame
    16 +
    textWidth(4, 14) + // Menu (icon kind, 12 side padding)
    24 +
    2 * s8;
  if (navW > content)
    add(
      "home",
      "top bar",
      `the nav needs ${Math.round(navW)} px, the row has ${content}`,
    );
  const barRows = brandW + navW + s8 <= content ? 1 : 2;
  const topBar = safe.top + s8 + barRows * touch + (barRows - 1) * s4;
  const bodyChars = 107; // TITLE_BODY, estimate

  if (w <= PHONE_MAX) {
    const phone = "(max-width: 680px)";
    const reserve = evalPx(
      mediaDecl(sheets.title, phone, ".hb-titleintro", "margin")
        ?.split(/\s+(?=calc\()/)
        .find((t) => t.includes("*")),
      w,
      safe.bottom,
    );
    const stationBottom = evalPx(
      mediaDecl(sheets.title, phone, ".hb-titlestation", "bottom"),
      w,
      safe.bottom,
    );
    if (Number.isNaN(stationBottom) || stationBottom < dock + s8)
      add(
        "home",
        "mascot clears the dock",
        `station bottom ${stationBottom} < dock ${dock} + 8`,
      );
    if (Number.isNaN(reserve) || reserve < stationBottom + MASCOT_BAND)
      add(
        "home",
        "intro clears the mascot",
        `reserve ${reserve} < station ${stationBottom} + band ${MASCOT_BAND}`,
      );
    const room = h - topBar - s12 - (Number.isNaN(reserve) ? 0 : reserve);
    // The wordmark, the headline and the primary must show without scrolling.
    const head = 40 * 1.2 + s8 + 20 * 1.2 + s8;
    if (room < head + primary)
      add(
        "home",
        "primary in view",
        `intro room ${Math.round(room)} < title block ${Math.round(head + primary)}`,
      );
    const body = Math.ceil(textWidth(bodyChars, 14) / content) * 14 * 1.4;
    const needed =
      head + body + s12 + primary + 2 * (s8 + secondary) + 16 + 12 * 1.4;
    if (needed > room)
      scrolls.push(
        `${v.name}: the home intro scrolls inside its own panel (${Math.round(needed)} > ${Math.round(room)})`,
      );
  } else {
    // Absolute intro, centred between the bars, in the left column; the mascot sits at 75.2%.
    const introLeft = Math.max(28, (w - 1160) / 2);
    const introW = Math.min(530, w * 0.48);
    const mascotLeft = w * 0.752 - 54;
    if (introLeft + introW > mascotLeft - s8)
      add(
        "home",
        "intro clears the mascot",
        `intro right ${Math.round(introLeft + introW)} reaches the mascot at ${Math.round(mascotLeft)}`,
      );
    const lineW = Math.min(introW, textWidth(44, 14));
    const body = Math.ceil(textWidth(bodyChars, 14) / lineW) * 14 * 1.4;
    const needed =
      40 * 1.2 +
      s8 +
      20 * 1.2 +
      s8 +
      body +
      s24 +
      primary +
      s8 +
      secondary +
      16 +
      12 * 1.4;
    const room = h - topBar - dock;
    if (needed > room)
      add(
        "home",
        "intro fits",
        `intro ${Math.round(needed)} is taller than the ${Math.round(room)} between the bars`,
      );
  }

  // ---- Play ----
  const hud = 2 * s4 + 18 * 1.1 + 2 * (12 * 1.4); // padding, value, two labels (estimate)
  const topPlay = safe.top + s8 + hud;
  const qFont = Math.max(19, Math.min((w * 5.6) / 100, 26));
  const compact = w <= 760 && h <= 660;
  const prompt =
    2 * 10 +
    (12 * 1.5 + 4) +
    (w <= 430 ? 2 : 1) * qFont * 1.25 +
    (compact ? 0 : 13 * 1.5 + 6);
  const inputRow = 6 + Math.max(52, touch) + 6;
  const dockAnswer = prompt + inputRow + 1.4 * 15 + 3 * s8 + dock;
  // The result sheet replaces the prompt and the input row: its cap plus the Controls row.
  const cap = /calc\(\s*([\d.]+)dvh\s*\+\s*([\d.]+)px\s*\)/.exec(
    declOf(sheets.game, ".hb-reveal.hb-sheet", "max-height") ?? "",
  );
  const sheet = cap ? (Number(cap[1]) * h) / 100 + Number(cap[2]) : Number.NaN;
  const dockVerdict = sheet + s8 + dock;
  for (const [what, dockH] of [
    ["answering dock", dockAnswer],
    ["verdict sheet", dockVerdict],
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
  return { problems, scrolls };
}

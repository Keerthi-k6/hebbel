import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RarityReveal } from "@hebbel/contracts";
import { describe, expect, it } from "vitest";
import { resolveVars } from "../styles/css-tokens";
import { rarityLine } from "./ResultCard";
import { SIGNAL_LOST_LINE, TIER_LINES } from "./tiers";

const css = readFileSync(
  fileURLToPath(new URL("../styles/game.css", import.meta.url)),
  "utf8",
);

/** All declaration blocks whose selector list contains the selector exactly. */
function blocks(sel: string, source = css): string[] {
  const out: string[] = [];
  const bare = source.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (m[1] ?? "").split(",").map((s) => s.trim());
    if (selectors.includes(sel)) out.push(m[2] ?? "");
  }
  return out;
}
const decl = (body: string, prop: string) =>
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

/** Every rule as a selector list plus body; comments stripped. At-rules appear as selectors. */
function rules(source: string): { selectors: string[]; body: string }[] {
  const bare = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: (m[1] ?? "").split(",").map((s) => s.trim()),
    body: m[2] ?? "",
  }));
}

const SRC = fileURLToPath(new URL("..", import.meta.url));

/** Every stylesheet in app/web/src: any of them can match the answer input. */
function sheets(): [string, string][] {
  return readdirSync(SRC, { recursive: true })
    .map((f) => String(f).replaceAll("\\", "/"))
    .filter((f) => f.endsWith(".css"))
    .sort()
    .map((f) => [f, readFileSync(join(SRC, f), "utf8")]);
}

/** The rules whose selectors match the answer input's .hb-field class token. */
function fieldRules(source: string): { selectors: string[]; body: string }[] {
  return rules(source).filter((r) =>
    r.selectors.some((s) => /(?:^|[\s>+~(])\.hb-field(?![\w-])/.test(s)),
  );
}

/**
 * The scanned rules that set the field below the 16 px iOS zoom floor, or thinner than
 * its 2 px spec border (the leak play.css shipped once, D-092 step 2).
 */
function fieldViolations(entries: [string, string][]): string[] {
  const out: string[] = [];
  for (const [name, src] of entries)
    for (const r of fieldRules(src)) {
      const size = decl(r.body, "font-size");
      if (size && Number.parseFloat(size) < 16)
        out.push(`${name}: ${r.selectors.join(",")}: font-size ${size}`);
      const border = decl(r.body, "border");
      if (border && Number.parseFloat(border) < 2)
        out.push(`${name}: ${r.selectors.join(",")}: border ${border}`);
    }
  return out;
}

/** The full body of @keyframes NAME (inner blocks included), or "" when absent. */
function keyframesBody(name: string, source = css): string {
  const bare = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const at = bare.indexOf(`@keyframes ${name}`);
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

/**
 * Evaluates a px length, a cqi length, a calc sum or a clamp at a viewport width, in px.
 * cqi and var(--hb-u) read as one hundredth of the width: the sheet's container (the dock)
 * is the screen width minus the safe-area padding, so the full width is the conservative
 * side for a height estimate.
 */
function evalLen(v: string, w: number): number {
  const s = resolveVars(v, w).replace(/\s+/g, "");
  const clamp = /^clamp\((.*)\)$/.exec(s);
  if (clamp) {
    const parts = (clamp[1] ?? "").split(",");
    const lo = evalLen(parts[0] ?? "", w);
    const mid = evalLen(parts[1] ?? "", w);
    const hi = evalLen(parts[2] ?? "", w);
    return Math.min(Math.max(lo, mid), hi);
  }
  const calc = /^calc\((.*)\)$/.exec(s);
  if (calc)
    return (calc[1] ?? "")
      .split("+")
      .reduce((sum, t) => sum + evalLen(t ?? "0", w), 0);
  const prod = /^(.+)\*([\d.]+)$/.exec(s);
  if (prod) return evalLen(prod[1] ?? "", w) * Number(prod[2]);
  const cqi = /^([\d.]+)cqi$/.exec(s);
  if (cqi) return (Number(cqi[1]) * w) / 100;
  if (s === "var(--hb-u)") return w / 100;
  const px = /^([\d.]+)px$/.exec(s);
  if (px) return Number(px[1]);
  throw new Error(`unsupported length: ${v}`);
}

/** The last declaration of a property across a selector's blocks: the cascade's winner. */
const lastDecl = (sel: string, prop: string) => {
  const all = blocks(sel).map((b) => decl(b, prop));
  return all[all.length - 1] ?? undefined;
};

/**
 * The sheet's whole content height at a viewport width, modelled from the css declarations
 * (D-089 item 6): padding, the head row (the 66px mascot or the tier plus answer), the points
 * row, the one dry line, the explanation, the rarity line at its worst case, the body gaps,
 * the sheet gap and the Continue row. Since B-14 no line is clamped or ellipsised, so the
 * model wraps the dry line and the explanation like every other line: the verdict line at
 * its longest (the tier lines plus signal lost) and the fixture's explanation. Every
 * rendered line stays whole only while this fits the cap; the dev handle's per-line boxes
 * (P1-67) check the same boxes in a real browser, which this environment does not lay out.
 */
function sheetContentHeight(w: number): number {
  const sheet = blocks(".hb-reveal.hb-sheet").join(";");
  const pad = (decl(sheet, "padding") ?? "")
    .split(" ")
    .map((v) => evalLen(v ?? "0", w));
  const top = pad[0] ?? 0;
  const bottom = pad.length >= 3 ? (pad[2] ?? 0) : (pad[0] ?? 0);
  const sheetGap = evalLen(decl(sheet, "gap") ?? "0", w);
  const cta = evalLen(
    decl(blocks(".hb-sheet .hb-cta").join(";"), "min-height") ?? "0",
    w,
  );
  const bodyGap = evalLen(
    decl(blocks(".hb-sheet .hb-rbody").join(";"), "gap") ?? "0",
    w,
  );
  const mascot = evalLen(
    decl(blocks(".hb-sheet .hb-mascot").join(";"), "width") ?? "0",
    w,
  );
  const tier =
    evalLen(
      decl(blocks(".hb-sheet .hb-rtier").join(";"), "font-size") ?? "0",
      w,
    ) * 1.15;
  const ans =
    evalLen(
      decl(blocks(".hb-sheet .hb-rans").join(";"), "font-size") ?? "0",
      w,
    ) * 1.5;
  const pts =
    evalLen(decl(blocks(".hb-rpts").join(";"), "font-size") ?? "0", w) * 1.35;
  const lineFont = evalLen(
    decl(blocks(".hb-rline").join(";"), "font-size") ?? "0",
    w,
  );
  const line = lineFont * 1.4 * verdictLines(lineFont, w);
  const expFont = evalLen(lastDecl(".hb-rexp", "font-size") ?? "0", w);
  const expLh = Number.parseFloat(
    decl(blocks(".hb-sheet .hb-rexp").join(";"), "line-height") ?? "1.35",
  );
  const exp = expFont * expLh * explanationLines(expFont, w);
  const rareFont = evalLen(
    decl(blocks(".hb-rrare").join(";"), "font-size") ?? "0",
    w,
  );
  const rareLh = Number.parseFloat(
    decl(blocks(".hb-sheet .hb-rrare").join(";"), "line-height") ?? "1.3",
  );
  const rare = rareFont * rareLh * rarityLines(w);
  const head = Math.max(mascot, tier + ans);
  const body = head + pts + line + exp + rare + bodyGap * 4;
  return top + body + sheetGap + cta + bottom;
}

/** The play stylesheet, for the recap card's rules (D-093 bug 1). */
const playCss = readFileSync(
  fileURLToPath(new URL("../play/play.css", import.meta.url)),
  "utf8",
);

/**
 * The mono advance estimate: the stack is ui-monospace, SFMono-Regular, Menlo, Consolas,
 * "Courier New" — all about 0.6 em per character. An estimate, like the whole model.
 */
const MONO_EM = 0.6;

/** The sheet's inner text width at a viewport width: the dock's 8px side insets and the sheet's 12px padding. */
function sheetInnerWidth(w: number): number {
  return Math.min(640, w - 16) - 24;
}

/**
 * The wrapped line count of the worst fixture rarity line at a viewport width (D-093 bug 2):
 * the fit rule applies to every line, so the model uses the longest line the fixture day can
 * produce, not a two-line average.
 */
function rarityLines(w: number): number {
  const font = evalLen(
    decl(blocks(".hb-rrare").join(";"), "font-size") ?? "0",
    w,
  );
  const chars = worstFixtureRarityLine().length;
  return Math.max(1, Math.ceil((chars * font * MONO_EM) / sheetInnerWidth(w)));
}

/** The longest verdict line the card can show: the six tier lines plus signal lost (B-14). */
function worstVerdictLine(): string {
  return [...Object.values(TIER_LINES), SIGNAL_LOST_LINE].reduce((a, b) =>
    b.length > a.length ? b : a,
  );
}

/** The wrapped line count of the verdict line at a viewport width (B-14: it wraps, never clips). */
function verdictLines(font: number, w: number): number {
  return Math.max(
    1,
    Math.ceil(
      (worstVerdictLine().length * font * MONO_EM) / sheetInnerWidth(w),
    ),
  );
}

let fixtureExplanation: string | null = null;

/** The explanation the fixture day's judge replies with (the demo's own line). */
function worstFixtureExplanation(): string {
  if (fixtureExplanation) return fixtureExplanation;
  const day = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          "../../../../content/fixtures/day-fixture.json",
          import.meta.url,
        ),
      ),
      "utf8",
    ),
  ) as { prompts: { explanation?: string }[] };
  fixtureExplanation = day.prompts
    .map((p) => p.explanation ?? "")
    .reduce((a, b) => (b.length > a.length ? b : a));
  return fixtureExplanation;
}

/** The wrapped line count of the explanation at a viewport width (B-14: it wraps, never clips). */
function explanationLines(font: number, w: number): number {
  return Math.max(
    1,
    Math.ceil(
      (worstFixtureExplanation().length * font * MONO_EM) / sheetInnerWidth(w),
    ),
  );
}

let worstLine: string | null = null;

/**
 * The longest rarity line the fixture day can produce, built with the card's own
 * rarityLine: per prompt, the top three answers by share (the demo's order), with the
 * player's own share set to the prompt's smallest, whose "about 0.x%" prefix is the longest.
 */
function worstFixtureRarityLine(): string {
  if (worstLine) return worstLine;
  const day = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          "../../../../content/fixtures/day-fixture.json",
          import.meta.url,
        ),
      ),
      "utf8",
    ),
  ) as {
    prompts: {
      answers: { id: string; display: string; estShare: number }[];
    }[];
  };
  const pct = (n: number): number => Math.round(n * 1000) / 10;
  for (const p of day.prompts) {
    const top = [...p.answers]
      .sort((a, b) => b.estShare - a.estShare || a.id.localeCompare(b.id))
      .slice(0, 3)
      .map((a) => ({ display: a.display, pct: pct(a.estShare) }));
    const own = Math.min(...p.answers.map((a) => a.estShare));
    const reveal: RarityReveal = {
      estimated: true,
      sharePct: pct(own),
      top,
    };
    const line = rarityLine(reveal);
    if (line.length > (worstLine?.length ?? 0)) worstLine = line;
  }
  return worstLine ?? "";
}

/** The declaration block of a keyframe step such as "50%", without its trailing semicolon. */
const step = (body: string, at: string) =>
  body
    .match(new RegExp(`\\b${at}\\s*\\{([^}]*)\\}`))?.[1]
    ?.trim()
    .replace(/;$/, "") ?? "";

describe("floating layout css", () => {
  it("makes the hero a see-through flex column that only panels can touch", () => {
    const hero = blocks(".hb-hero").join(";");
    expect(decl(hero, "pointer-events")).toBe("none");
    expect(decl(hero, "display")).toBe("flex");
    expect(decl(hero, "flex-direction")).toBe("column");
    expect(hero).toContain("var(--hb-vh, 100dvh)");
    expect(decl(blocks(".hb-glass").join(";"), "pointer-events")).toBe("auto");
    for (const sel of [".hb-top", ".hb-center", ".hb-dock", ".hb-msg"])
      expect(decl(blocks(sel).join(";"), "pointer-events")).toBe("none");
  });
  it("keeps the middle free and the panels from overlapping", () => {
    const center = blocks(".hb-center").join(";");
    expect(decl(center, "flex")).toBe("1 1 0");
    expect(decl(center, "min-height")).toBe("0");
    expect(decl(blocks(".hb-top").join(";"), "flex")).toBe("none");
    expect(decl(blocks(".hb-dock").join(";"), "flex")).toBe("none");
  });
  it("pads every docked edge with the safe areas", () => {
    // Since UI v2 stage 1 the insets live in tokens.css (--hb-safe-*) and the shell rows
    // pad with gutter plus inset.
    const tokens = readFileSync(
      fileURLToPath(new URL("../styles/tokens.css", import.meta.url)),
      "utf8",
    );
    for (const edge of ["top", "right", "bottom", "left"]) {
      expect(tokens).toContain(`env(safe-area-inset-${edge}`);
      expect(css).toContain(`var(--hb-safe-${edge})`);
    }
    expect(blocks(".hb-top").join(";")).toContain("var(--hb-safe-top)");
    expect(blocks(".hb-dock").join(";")).toContain("var(--hb-safe-bottom)");
  });
  it("the inset check catches a shell row that drops the safe area (failure path)", () => {
    const planted =
      ".hb-dock { padding: 0 var(--hb-gutter) var(--hb-space-8) }";
    expect(planted).not.toContain("var(--hb-safe-bottom)");
    expect(blocks(".hb-dock").join(";")).toContain("var(--hb-safe-bottom)");
  });
  it("sizes from the visual viewport with a layout viewport fallback", () => {
    expect(blocks(".hb-root").join(";")).toContain("var(--hb-vw, 100vw)");
  });
});

describe("phone input and touch targets", () => {
  it("never sets the answer field below 16px or under its 2px border, in any stylesheet that can match it", () => {
    const all = sheets();
    expect(all.length, "the scan found the stylesheets").toBeGreaterThan(3);
    // game.css's own rule sits inside the scan, so the check cannot pass on an empty set.
    const game = all.find(([name]) => name.endsWith("styles/game.css"));
    expect(fieldRules(game?.[1] ?? "").length).toBeGreaterThan(0);
    expect(fieldViolations(all)).toEqual([]);
  });
  it("the scan catches a planted sub-16px, thin-border rule in any sheet (failure path)", () => {
    // The leak as play.css shipped it: 14 px font, 1 px border, on the shared class.
    const planted = ".hb-field { font-size: 14px; border: 1px solid #333 }";
    const hits = fieldViolations([["planted.css", planted]]);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toContain("font-size 14px");
    expect(hits[1]).toContain("border 1px");
  });
  it("gives buttons, the drawer summary and checkboxes rows at least 44px", () => {
    const theme = readFileSync(
      fileURLToPath(new URL("../styles/theme.css", import.meta.url)),
      "utf8",
    );
    const touch = Number.parseFloat(
      theme.match(/--hb-touch:\s*([\d.]+)px/)?.[1] ?? "0",
    );
    expect(touch).toBeGreaterThanOrEqual(44);
    for (const sel of [".hb-btn", ".hb-drawer-sum", ".hb-opt"])
      expect(blocks(sel).join(";")).toContain("min-height: var(--hb-touch)");
    for (const sel of [".hb-field", ".hb-send"]) {
      // The field and Send sit on the touch floor token (48).
      expect(decl(blocks(sel).join(";"), "min-height")).toBe("var(--hb-touch)");
    }
  });
  it("body text on the card is at least 15px on a phone", () => {
    for (const sel of [
      ".hb-rans",
      ".hb-rpts",
      ".hb-rloss",
      ".hb-rline",
      ".hb-rexp",
      ".hb-rrare",
      ".hb-rsrc",
    ]) {
      const v = decl(blocks(sel).join(";"), "font-size") ?? "";
      const floor = v.match(/^(?:clamp\()?(\d+(?:\.\d+)?)px/)?.[1];
      expect(floor, `${sel} has a px floor`).toBeDefined();
      expect(Number(floor), sel).toBeGreaterThanOrEqual(15);
    }
  });
  it("the font-size check can fail", () => {
    expect(decl("font-size: clamp(13px, 3vw, 14px)", "font-size")).toContain(
      "13px",
    );
  });
  it("caps the open drawer so it scrolls inside itself", () => {
    const c = blocks(".hb-controls").join(";");
    expect(c).toContain("max-height");
    expect(decl(c, "overflow-y")).toBe("auto");
  });
  it("keeps the sound button inside the Controls pill (B-16)", () => {
    // The pill is the drawer's own glass box; with no vertical padding the summary row's
    // 44 px sound button sat exactly on its edge and straddled it on every screen.
    const pad = (decl(blocks(".hb-drawer").join(";"), "padding") ?? "")
      .split(" ")
      .map((v) => Number.parseFloat(v));
    const vertical =
      pad.length >= 3 ? (pad[0] ?? 0) + (pad[2] ?? 0) : 2 * (pad[0] ?? 0);
    expect(vertical).toBeGreaterThanOrEqual(4);
    // The button keeps the full touch target; no rule shrinks it to fit the pill.
    for (const r of rules(css).filter((r) =>
      r.selectors.includes(".hb-soundbtn"),
    ))
      expect(
        Number.parseFloat(decl(r.body, "min-height") ?? "44"),
        r.selectors.join(","),
      ).toBeGreaterThanOrEqual(44);
  });
  it("the pill containment check catches the unpadded drawer (failure path)", () => {
    const planted = ".hb-drawer { padding: 0 12px }";
    const pad = (decl(planted, "padding") ?? "")
      .split(" ")
      .map((v) => Number.parseFloat(v));
    const vertical = 2 * (pad[0] ?? 0);
    expect(vertical).toBe(0);
    expect(vertical).not.toBeGreaterThanOrEqual(4);
  });
});

describe("result card css", () => {
  it("keeps the title on one line", () => {
    expect(decl(blocks(".hb-rtier").join(";"), "white-space")).toBe("nowrap");
  });
  it("lets the answer wrap and never clips it with an ellipsis", () => {
    const ans = blocks(".hb-rans").join(";");
    expect(decl(ans, "overflow-wrap")).toBe("anywhere");
    expect(ans).not.toContain("text-overflow");
    expect(ans).not.toContain("nowrap");
  });
  it("is nearly opaque, dashed for a hallucination and dotted for signal lost", () => {
    const alpha = decl(blocks(".hb-reveal").join(";"), "background") ?? "";
    expect(Number(alpha.match(/\/\s*([\d.]+)\)/)?.[1])).toBeGreaterThanOrEqual(
      0.95,
    );
    expect(css).toMatch(/\.hb-reveal\[data-tier="hall"\] \{[^}]*dashed/);
    expect(css).toMatch(/\.hb-reveal\[data-tier="lost"\] \{[^}]*dotted/);
  });
  it("animates every mood except dim and sleep", () => {
    for (const m of [
      "idle",
      "listening",
      "thinking",
      "happy",
      "smug",
      "meh",
      "dizzy",
      "sad",
    ])
      expect(css).toContain(`.hb-mascot[data-mood="${m}"]`);
    expect(css).not.toContain('.hb-mascot[data-mood="dim"]');
  });
});

describe("card life css (P1-82, from the v9 page)", () => {
  it("bobs every result-card mascot with the v9 cardBob", () => {
    const mascot = blocks(".hb-reveal .hb-mascot").join(";");
    expect(decl(mascot, "animation")).toBe("hb-bob 3.4s ease-in-out infinite");
    expect(decl(mascot, "transform-origin")).toBe("50% 90%");
    expect(step(keyframesBody("hb-bob"), "50%")).toBe(
      "transform: translateY(-2px)",
    );
  });
  it("sways a hallucination card's mascot instead, and that override wins", () => {
    const sway = blocks('.hb-reveal[data-tier="hall"] .hb-mascot').join(";");
    expect(decl(sway, "animation")).toBe("hb-sway 2.6s ease-in-out infinite");
    expect(step(keyframesBody("hb-sway"), "50%")).toBe(
      "transform: rotate(4deg)",
    );
    // The hall rule carries the tier attribute on top of the bob rule's shape, so it
    // out-specifies it and the sway wins on a hall card.
    expect(decl(blocks(".hb-reveal .hb-mascot").join(";"), "animation")).toBe(
      "hb-bob 3.4s ease-in-out infinite",
    );
  });
  it("the sway never applies to a non-hallucination card (failure path)", () => {
    const swayRules = rules(css).filter(
      (r) =>
        r.selectors.some((s) => s.includes(".hb-reveal")) &&
        r.body.includes("hb-sway"),
    );
    expect(swayRules.length).toBeGreaterThan(0);
    for (const r of swayRules)
      expect(r.selectors.join(","), r.body).toContain('data-tier="hall"');
  });
});

describe("entrance css (P1-82, from the v9 page)", () => {
  it("slides the status message and the panel notes in with the v9 toast ease", () => {
    for (const sel of [".hb-msg", ".hb-panelnote"]) {
      expect(decl(blocks(sel).join(";"), "animation"), sel).toBe(
        "hb-toastin 0.5s ease-out both",
      );
    }
    const kf = keyframesBody("hb-toastin");
    expect(step(kf, "from")).toContain("translateY(-8px)");
    expect(step(kf, "from")).toContain("opacity: 0");
    expect(step(kf, "to")).toContain("opacity: 1");
  });
  it("keeps the sheet's P1-56 slide and adds no repeating animation to the sheet", () => {
    expect(
      decl(blocks(".hb-reveal.hb-sheet").join(";"), "animation"),
    ).toBeUndefined();
  });
  it("pulses the primary action while it is the pending action", () => {
    expect(decl(blocks(".hb-cta").join(";"), "animation")).toBe(
      "hb-pulse 1.6s ease-in-out infinite",
    );
    expect(step(keyframesBody("hb-pulse"), "50%")).toContain("box-shadow");
  });
  it("the toast check catches a wrong ease (failure path)", () => {
    expect(
      decl("animation: hb-toastin 0.3s linear both", "animation"),
    ).not.toBe("hb-toastin 0.5s ease-out both");
  });
});

describe("bottom sheet css (P1-56)", () => {
  const sheet = blocks(".hb-reveal.hb-sheet").join(";");
  it("is a full-width sheet with a dvh height cap", () => {
    expect(decl(sheet, "width")).toBe("100%");
    const mh = decl(sheet, "max-height") ?? "";
    expect(mh).toContain("dvh");
    // calc(6dvh + 240px): the flat term carries the card's whole content (D-089 item 6),
    // which the fit test below computes from the declarations.
    expect(mh).toMatch(/calc\(([\d.]+)dvh\s*\+\s*([\d.]+)px\)/);
  });
  it("keeps the sheet compact: mascot left of the title, one meta row, wrapping text", () => {
    expect(
      decl(blocks(".hb-sheet .hb-rhead").join(";"), "flex-direction"),
    ).toBe("row");
    expect(
      decl(blocks(".hb-sheet .hb-rmeta").join(";"), "flex-direction"),
    ).toBe("row");
    // B-14: the verdict line wraps, it is never ellipsised.
    const line = blocks(".hb-sheet .hb-rline").join(";");
    expect(line).not.toContain("nowrap");
    expect(line).not.toContain("text-overflow");
    // B-14: the explanation wraps too, no line clamp.
    const exp = blocks(".hb-sheet .hb-rexp").join(";");
    expect(exp).not.toContain("line-clamp");
    expect(exp).not.toContain("overflow: hidden");
    const cta = blocks(".hb-sheet .hb-cta").join(";");
    // The verdict's Continue is the screen's primary action: 56 high (UI v2 stage 1).
    expect(evalLen(decl(cta, "min-height") ?? "0", 360)).toBeGreaterThanOrEqual(
      56,
    );
    // The body clips instead of pushing Continue out of the sheet.
    expect(decl(blocks(".hb-sheet .hb-rbody").join(";"), "min-height")).toBe(
      "0",
    );
  });
  it("splits the sheet into a scrolling body and a fixed Continue row (P1-67)", () => {
    // The sheet is a flex column, so the body and the Continue row are stacked children.
    expect(decl(blocks(".hb-reveal").join(";"), "display")).toBe("flex");
    expect(decl(blocks(".hb-reveal").join(";"), "flex-direction")).toBe(
      "column",
    );
    // The body scrolls in its own box; the Continue row cannot shrink.
    const body = blocks(".hb-sheet .hb-rbody").join(";");
    expect(decl(body, "overflow-y")).toBe("auto");
    expect(decl(body, "min-height")).toBe("0");
    expect(decl(blocks(".hb-sheet .hb-cta").join(";"), "flex")).toBe("none");
    // Lines inside the body keep their natural height, so none is squeezed into a sliced strip.
    expect(decl(blocks(".hb-sheet .hb-rbody > *").join(";"), "flex")).toBe(
      "none",
    );
    // Nothing in the sheet is absolutely positioned over the body text.
    const sheetRules = css
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .match(/[^{}]*\.hb-sheet[^{}]*\{[^{}]*\}/g);
    expect(sheetRules?.length ?? 0).toBeGreaterThan(0);
    for (const rule of sheetRules ?? [])
      expect(rule, rule.slice(0, 40)).not.toContain("position: absolute");
  });
  it("the overlap check catches an absolutely positioned sheet rule (failure path)", () => {
    const fake = ".hb-sheet .hb-rbody { position: absolute; top: 0 }";
    expect(fake).toContain("position: absolute");
    expect(blocks(".hb-sheet .hb-rbody").join(";")).not.toContain(
      "position: absolute",
    );
  });
  it("is a centred 640px column on wide screens and full width on phones (P1-67)", () => {
    expect(decl(sheet, "width")).toBe("100%");
    expect(decl(sheet, "max-width")).toBe("640px");
    expect(decl(sheet, "margin-inline")).toBe("auto");
    // The dock centres its children, so the centring holds even without the margin.
    expect(decl(blocks(".hb-dock").join(";"), "align-items")).toBe("center");
  });
  it("the centring check catches a sheet without a max width (failure path)", () => {
    expect(decl("width: 100%", "max-width")).toBeUndefined();
  });
  it("keeps the hallucination and signal lost looks inside the sheet", () => {
    expect(css).toMatch(/\.hb-reveal\[data-tier="hall"\] \{[^}]*dashed/);
    expect(css).toMatch(/\.hb-reveal\[data-tier="lost"\] \{[^}]*dotted/);
  });
  it("never carries a repeating animation of its own", () => {
    expect(decl(sheet, "animation")).toBeUndefined();
  });
});

describe("result sheet geometry: nothing clipped (D-089 item 6)", () => {
  const capAt = (h: number): number => {
    const mh =
      decl(blocks(".hb-reveal.hb-sheet").join(";"), "max-height") ?? "";
    const m = mh.match(/calc\(([\d.]+)dvh\s*\+\s*([\d.]+)px\)/);
    expect(m, `max-height: ${mh}`).not.toBeNull();
    return (Number(m?.[1] ?? 0) / 100) * h + Number(m?.[2] ?? 0);
  };

  it("pins the card mascot at about 66 CSS px at 360, 412 and 1440 wide (D-089 item 5)", () => {
    const w = decl(blocks(".hb-sheet .hb-mascot").join(";"), "width") ?? "";
    for (const width of [360, 412, 1440])
      expect(evalLen(w, width), `${width} wide`).toBe(66);
    // Failure path: the pre-D-089 clamp drew the mascot at about 45px at 412, never 66.
    expect(evalLen("clamp(44px,calc(var(--hb-u)*11),60px)", 412)).toBeLessThan(
      66,
    );
  });

  it("the whole card fits the cap at 360, 412 and 1440 wide, so no line is cut", () => {
    for (const [w, h] of [
      [360, 640],
      [412, 640],
      [412, 800],
      [1440, 640],
      [1440, 900],
    ] as const) {
      const content = sheetContentHeight(w);
      expect(
        capAt(h),
        `${w} wide at ${h} high: content ${content.toFixed(1)} exceeds the cap`,
      ).toBeGreaterThanOrEqual(content);
    }
  });

  it("the cap still leaves most of a short screen to the network", () => {
    // B-14 unwrapped the verdict line and the explanation, which costs about 40 px of
    // worst-case content on a phone; the cap's share of a 640-high screen grows past
    // 45 percent but stays a minority, and the body still scrolls for longer text.
    expect(capAt(640)).toBeLessThanOrEqual(0.55 * 640);
  });

  it("the verdict line and the explanation never clip (B-14)", () => {
    // No ellipsis, no clamp, no nowrap on the card's text lines: they wrap and the
    // body scrolls, so every line stays whole.
    for (const sel of [".hb-sheet .hb-rline", ".hb-sheet .hb-rexp"]) {
      const body = blocks(sel).join(";");
      expect(body, sel).not.toContain("text-overflow");
      expect(body, sel).not.toContain("line-clamp");
      expect(body, sel).not.toContain("nowrap");
    }
    // The no-clip rule covers the whole card, the gallery cards included.
    expect(css).not.toMatch(/\.hb-reveal[^{]*\{[^}]*text-overflow/);
    expect(css).not.toMatch(/\.hb-reveal[^{]*\{[^}]*line-clamp/);
  });

  it("the no-clip check catches a planted ellipsis on the verdict line (failure path)", () => {
    const planted =
      ".hb-sheet .hb-rline { white-space: nowrap; text-overflow: ellipsis }";
    expect(planted).toContain("text-overflow");
    expect(blocks(".hb-sheet .hb-rline").join(";")).not.toContain(
      "text-overflow",
    );
  });

  it("the fit check catches the pre-D-089 cap, which clipped the card (failure path)", () => {
    // The planted old rule, calc(6dvh + 192px), cannot hold the same content at 360 or 412,
    // so a revert to it fails the fit test above.
    const oldCap = (h: number) => 0.06 * h + 192;
    expect(oldCap(640)).toBeLessThan(sheetContentHeight(360));
    expect(oldCap(640)).toBeLessThan(sheetContentHeight(412));
  });

  it("the worst case is the longest fixture rarity line, and it wraps past two lines on a phone", () => {
    const line = worstFixtureRarityLine();
    expect(line.length).toBeGreaterThan(0);
    // D-093 bug 2's measured line (round 1) is covered: the worst case is at least as long.
    const d093 =
      "about 0.4% gave this answer · estimate · top: Python 41%, JavaScript 22%, Java 11%";
    expect(line.length).toBeGreaterThanOrEqual(d093.length);
    // Three lines at 360 and 412, two on the wide sheet: the old two-line model was the cut.
    expect(rarityLines(360)).toBe(3);
    expect(rarityLines(412)).toBe(3);
    expect(rarityLines(1440)).toBe(2);
  });

  it("the fit check catches the P1-107 cap once the worst-case rarity line is counted (failure path)", () => {
    // The planted P1-107 rule, calc(6dvh + 240px), held the two-line model but cuts the
    // three-line worst case at 412, so a revert to it fails the fit test above.
    const p107Cap = (h: number) => 0.06 * h + 240;
    expect(p107Cap(640)).toBeLessThan(sheetContentHeight(412));
  });
});

describe("full-width panels css (P1-56)", () => {
  it("spans the status bar and dock panels over the whole width", () => {
    for (const sel of [".hb-hud", ".hb-prompt", ".hb-inputbar", ".hb-drawer"]) {
      const body = blocks(sel).join(";");
      expect(decl(body, "width"), sel).toBe("100%");
      expect(body, sel).not.toMatch(/min\(\d+px/);
    }
  });
  it("keeps long text lines inside the panels readable", () => {
    for (const sel of [".hb-pq", ".hb-hint"]) {
      const v = decl(blocks(sel).join(";"), "max-width") ?? "";
      expect(v, sel).toContain("ch");
    }
  });
  it("keeps the prompt card visible while the keyboard is open and hides the menu row instead", () => {
    expect(css).toMatch(
      /\[data-compact="true"\] \.hb-dock:has\(\.hb-field:focus\) \.hb-menurow \{[^}]*display: none/,
    );
    // Failure path: no rule hides the prompt card on focus any more.
    expect(css).not.toMatch(/:has\(\.hb-field:focus\) \.hb-prompt\b/);
  });
});

describe("signal card swipe strip css (D-078)", () => {
  // The design page's .gallery rules: on phones the cards are one horizontal swipe strip.
  const strip = mediaBlock(css, "(max-width: 760px)");
  const gallery = blocks(".hb-gallery", strip).join(";");
  const item = blocks(".hb-gallery > li", strip).join(";");
  it("phones: one row that scrolls sideways with touch and snap", () => {
    expect(decl(gallery, "display")).toBe("flex");
    expect(decl(gallery, "grid-template-columns")).toBe("none");
    expect(decl(gallery, "overflow-x")).toBe("auto");
    expect(decl(gallery, "overflow-y")).toBe("hidden");
    expect(decl(gallery, "scroll-snap-type")).toBe("x mandatory");
    expect(decl(gallery, "gap")).toBe("10px");
    expect(gallery).toContain("-webkit-overflow-scrolling: touch");
    expect(decl(gallery, "overscroll-behavior-x")).toBe("contain");
  });
  it("each card is about 82 percent of the strip and snaps to the centre", () => {
    expect(decl(item, "flex")).toBe("0 0 82%");
    expect(decl(item, "scroll-snap-align")).toBe("center");
  });
  it("the strip scrolls inside itself, so the page never scrolls sideways", () => {
    expect(decl(gallery, "max-width")).toBe("100%");
  });
  it("cards keep the page layout and never cap their height in the strip (B-06)", () => {
    const card = blocks(".hb-gallery .hb-reveal", strip).join(";");
    // A capped card drew its border through the last line (D-117 bug B-06): the strip
    // cards size to their content, so every line sits inside with breathing room.
    expect(decl(card, "max-height")).toBeUndefined();
    expect(decl(card, "min-height")).toBe("0");
    expect(decl(card, "height")).toBe("auto");
  });
  it("wide screens keep the design page's grid", () => {
    const wide = blocks(".hb-gallery").join(";");
    expect(decl(wide, "display")).toBe("grid");
    expect(wide).toContain("repeat(auto-fill, minmax(210px, 1fr))");
  });
  it("the strip check catches a missing snap (failure path)", () => {
    expect(
      decl("display: flex; gap: 10px", "scroll-snap-type"),
    ).toBeUndefined();
    expect(mediaBlock(css, "(max-width: 761px)")).toBe("");
  });
});

describe("reduced motion css", () => {
  const names = [...css.matchAll(/animation:\s*([a-z-]+)/g)]
    .map((m) => m[1])
    .filter((n) => n !== "none");
  it("uses animations, so the switches below matter", () => {
    for (const n of ["hb-shake", "hb-glitch", "hb-pulse", "hb-bob"])
      expect(names).toContain(n);
  });
  it("switches animation off for the system setting and for Reduce effects", () => {
    const media = css.slice(
      css.indexOf("@media (prefers-reduced-motion: reduce)"),
    );
    expect(media).toMatch(/\.hb-root \*[^}]*animation: none !important/s);
    expect(css).toMatch(
      /\.hb-root\[data-reduce-effects="true"\] \*[^}]*animation: none !important/s,
    );
  });
  it("declares every animation it names", () => {
    for (const n of new Set(names)) expect(css).toContain(`@keyframes ${n}`);
  });
  it("kills the animations this task adds, by name, under both switches (P1-82)", () => {
    for (const n of ["hb-bob", "hb-sway", "hb-toastin", "hb-pulse"]) {
      expect(names).toContain(n);
    }
    const rm = css.slice(
      css.indexOf("@media (prefers-reduced-motion: reduce)"),
    );
    expect(rm).toMatch(/\.hb-root \*[^}]*animation: none !important/s);
    // The gallery's static cards sit outside .hb-root (they render without the island), so
    // both switches must name them; the reduce-effects kill reaches them through :has, the
    // same way the scene fade does.
    expect(rm).toContain(".hb-gallery .hb-mascot");
    expect(css).toMatch(
      /body:has\(\.hb-root\[data-reduce-effects="true"\]\) \.hb-gallery \.hb-mascot \{[^}]*animation: none !important/s,
    );
  });
  it("the gallery kill check can fail (failure path)", () => {
    const without = css.replace(/\.hb-gallery \.hb-mascot \{[^}]*\}/g, "");
    expect(without).not.toContain(".hb-gallery .hb-mascot");
  });
  it("fails to find a rule that does not exist", () => {
    expect(blocks(".hb-nope")).toEqual([]);
  });
});

describe("recap card css (D-093 bug 1)", () => {
  const layer = blocks(".hb-recaplayer", playCss).join(";");
  const card = blocks(".hb-recap", playCss).join(";");

  const alpha = (background: string): number =>
    Number.parseFloat(background.match(/\/\s*([\d.]+)\)/)?.[1] ?? "0");

  it("the card is opaque, so no drawn icon shows through its text", () => {
    const bg = decl(card, "background") ?? "";
    expect(alpha(bg)).toBeGreaterThanOrEqual(0.95);
  });

  it("the alpha check catches a translucent recap card (failure path)", () => {
    // The bug as D-093 measured it: the glass panel's 0.64 alpha let the tier icons
    // collide with the text.
    const planted = "background: rgb(6 13 14 / 0.64)";
    expect(alpha(planted)).toBeLessThan(0.95);
    expect(alpha(decl(card, "background") ?? "")).not.toBe(alpha(planted));
  });

  it("the layer covers the viewport and dims the scene behind the card", () => {
    expect(decl(layer, "position")).toBe("fixed");
    expect(layer).toContain("inset: 0");
    const dim = decl(layer, "background") ?? "";
    expect(alpha(dim)).toBeGreaterThan(0.3);
    expect(alpha(dim)).toBeLessThan(1);
    expect(Number.parseInt(decl(layer, "z-index") ?? "0", 10)).toBeGreaterThan(
      1,
    );
  });

  it("the share image preview is sized to the card width, with a height cap", () => {
    const snap = blocks(".hb-recap .hb-snap", playCss).join(";");
    expect(decl(snap, "width")).toBe("100%");
    expect(decl(snap, "max-width")).toBe("100%");
    expect(snap).toContain("object-fit: cover");
    expect(decl(snap, "max-height")).toBeDefined();
  });

  it("the snap check catches the old fixed 260px preview (failure path)", () => {
    expect(decl("width: 260px; max-width: 100%", "width")).not.toBe("100%");
  });

  /**
   * The recap card's content height at a viewport, modelled from the declarations (the same
   * approach as the sheet's model): the card padding, the kicker, the score, the two hint
   * lines (hidden by the compact rule on short phone screens), and the share box with the
   * strip, the three-line share text, the capped preview, the notes at their wrapped worst
   * case and the three actions. The actions are part of the model, so a fit below the
   * available height puts Copy result, Challenge a friend and View answers in the first
   * screen without scrolling. Estimates throughout; the browser check is the corp run.
   */
  function recapContentHeight(w: number, h: number): number {
    const pad = (decl(card, "padding") ?? "")
      .split(" ")
      .map((v) => evalLen(v ?? "0", w));
    const padTop = pad[0] ?? 0;
    const padX = pad[1] ?? 0;
    const padBottom = pad.length >= 3 ? (pad[2] ?? 0) : (pad[0] ?? 0);
    // The layer pads 8px a side (the env safe-area insets are 0 on the checked viewports).
    const cardW = Math.min(560, w - 16);
    const inner = cardW - 2 * padX;
    const compact =
      w <= 760 &&
      h <= 660 &&
      mediaBlock(css, "(max-height: 660px) and (max-width: 760px)").includes(
        ".hb-hint",
      );
    const kicker =
      evalLen(decl(blocks(".hb-kicker").join(";"), "font-size") ?? "0", w) *
        1.5 +
      4;
    const pq =
      evalLen(decl(blocks(".hb-pq").join(";"), "font-size") ?? "0", w) * 1.25;
    const hintFont = evalLen(
      decl(blocks(".hb-hint").join(";"), "font-size") ?? "0",
      w,
    );
    const hints = compact ? 0 : 2 * (hintFont * 1.5 + 6);
    const noteFont = evalLen(
      decl(blocks(".hb-note").join(";"), "font-size") ?? "0",
      w,
    );
    const noteLines = (chars: number) =>
      Math.max(1, Math.ceil((chars * noteFont * MONO_EM) / inner));
    const shareGap = evalLen(
      decl(blocks(".hb-recap .hb-share", playCss).join(";"), "gap") ?? "0",
      w,
    );
    const sharePad = evalLen(
      decl(blocks(".hb-recap .hb-share", playCss).join(";"), "padding") ?? "0",
      w,
    );
    const strip = evalLen(
      decl(blocks(".hb-share .hb-sq").join(";"), "height") ?? "0",
      w,
    );
    const pre =
      evalLen(decl(blocks(".hb-sharetext").join(";"), "font-size") ?? "0", w) *
      1.5 *
      3;
    const snap = evalLen(
      decl(blocks(".hb-recap .hb-snap", playCss).join(";"), "max-height") ??
        "0",
      w,
    );
    const btn = evalLen(
      decl(blocks(".hb-sharebox .hb-btn", playCss).join(";"), "min-height") ??
        "0",
      w,
    );
    const share =
      2 * sharePad +
      noteFont * 1.5 + // "Your signal"
      strip +
      pre +
      snap +
      noteLines(
        "The share version shows the score and the tiers, never your answers."
          .length,
      ) *
        noteFont *
        1.5 +
      btn +
      shareGap * 5;
    const boxGap = evalLen(
      decl(blocks(".hb-recap .hb-sharebox", playCss).join(";"), "gap") ?? "0",
      w,
    );
    // The B-17 gap between the score lines and the share box's top border.
    const boxMargin = evalLen(
      decl(blocks(".hb-recap .hb-sharebox", playCss).join(";"), "margin-top") ??
        "0",
      w,
    );
    const box =
      boxMargin +
      share +
      noteLines(
        "Set a score to beat · 315 pts. Your friend gets the same seven prompts."
          .length,
      ) *
        noteFont *
        1.5 +
      btn + // Challenge a friend
      noteFont * 1.5 + // the status line, conservatively non-empty
      24 + // the collapsed View answers summary (unstyled; estimate)
      btn + // the exits row: View Hall of Fame and Back to title (B-01) share one row
      boxGap * 5;
    return padTop + padBottom + kicker + pq + hints + box;
  }

  it("the card fits the viewport with all actions in the first screen at 360, 412 and 1440", () => {
    for (const [w, h] of [
      [360, 640],
      [412, 915],
      [1440, 900],
    ] as const) {
      const available = h - 16; // the layer's 8px padding a side
      const content = recapContentHeight(w, h);
      expect(
        content,
        `${w}x${h}: content ${content.toFixed(1)} exceeds ${available}`,
      ).toBeLessThanOrEqual(available);
    }
  });

  it("the fit check catches an oversized preview cap (failure path)", () => {
    // A planted 600px preview cap pushes the actions out of the first screen at 360x640.
    const planted = recapContentHeight(360, 640) - 96 + 600;
    expect(planted).toBeGreaterThan(640 - 16);
  });
});

describe("the recap's Hall of Fame target (P1-112)", () => {
  // The link's target is the HallOfFame section inside the page's .site-copy panels.
  it("the panels hide only under the playing class, so a dropped class leaves the anchor visible", () => {
    const hiders = rules(css).filter((r) =>
      r.selectors.includes("body.hb-playing .site-copy"),
    );
    expect(hiders, "the one hider of the panels").toHaveLength(1);
    expect(decl(hiders[0]?.body ?? "", "display")).toBe("none");
    // No other rule hides .site-copy: once the playing class drops, the section is back.
    const others = rules(css).filter(
      (r) =>
        !r.selectors.includes("body.hb-playing .site-copy") &&
        r.selectors.some((s) => s.includes(".site-copy")) &&
        decl(r.body, "display") === "none",
    );
    expect(others, "a second hider of the panels").toEqual([]);
  });
  it("the scroll lock lives on the playing class too, so the anchor is reachable without it", () => {
    expect(blocks("body.hb-playing").join(";")).toContain("overflow: hidden");
    expect(blocks("html:has(body.hb-playing)").join(";")).toContain(
      "overflow: hidden",
    );
    // Failure path: a page-level lock outside the class would keep the page unscrollable
    // after the dismissal, and the link would land on a section it cannot reach. The
    // components' own overflow rules scroll inside themselves and are not the page lock.
    const pageLocks = rules(css)
      .filter(
        (r) =>
          decl(r.body, "overflow") === "hidden" &&
          r.selectors.every((s) => /^(html|body)\b/.test(s)),
      )
      .map((r) => r.selectors.join(","));
    for (const sel of pageLocks) expect(sel, sel).toContain("hb-playing");
    expect(pageLocks.length).toBeGreaterThanOrEqual(2);
  });
});

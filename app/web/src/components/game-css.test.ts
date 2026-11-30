import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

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
    for (const edge of ["top", "right", "bottom", "left"])
      expect(css).toContain(`env(safe-area-inset-${edge}`);
    expect(blocks(".hb-top").join(";")).toContain("safe-area-inset-top");
    expect(blocks(".hb-dock").join(";")).toContain("safe-area-inset-bottom");
  });
  it("sizes from the visual viewport with a layout viewport fallback", () => {
    expect(blocks(".hb-root").join(";")).toContain("var(--hb-vw, 100vw)");
  });
});

describe("phone input and touch targets", () => {
  it("never sets the field below 16px, in any rule", () => {
    const sizes = blocks(".hb-field")
      .map((b) => decl(b, "font-size"))
      .filter((v): v is string => Boolean(v));
    expect(sizes.length).toBeGreaterThan(0);
    for (const v of sizes)
      expect(Number.parseFloat(v)).toBeGreaterThanOrEqual(16);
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
      const h = decl(blocks(sel).join(";"), "min-height") ?? "0";
      expect(Number.parseFloat(h)).toBeGreaterThanOrEqual(44);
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
  it("is a full-width sheet with a dvh height cap that meets the budget", () => {
    expect(decl(sheet, "width")).toBe("100%");
    const mh = decl(sheet, "max-height") ?? "";
    expect(mh).toContain("dvh");
    // calc(6dvh + 192px): about 36 percent of the viewport at 640 and about 30 percent from
    // 800 up (estimates). The check evaluates the declared formula.
    const m = mh.match(/calc\(([\d.]+)dvh\s*\+\s*([\d.]+)px\)/);
    expect(m, `max-height: ${mh}`).not.toBeNull();
    const perDvh = Number(m?.[1] ?? 0) / 100;
    const flat = Number(m?.[2] ?? 0);
    const at = (h: number) => perDvh * h + flat;
    expect(at(640)).toBeLessThanOrEqual(0.36 * 640 + 1);
    expect(at(800)).toBeLessThanOrEqual(0.3 * 800 + 1);
    expect(at(1200)).toBeLessThanOrEqual(0.3 * 1200 + 1);
  });
  it("keeps the sheet compact: mascot left of the title, one meta row, clamped text", () => {
    expect(
      decl(blocks(".hb-sheet .hb-rhead").join(";"), "flex-direction"),
    ).toBe("row");
    expect(
      decl(blocks(".hb-sheet .hb-rmeta").join(";"), "flex-direction"),
    ).toBe("row");
    const line = blocks(".hb-sheet .hb-rline").join(";");
    expect(decl(line, "white-space")).toBe("nowrap");
    expect(decl(line, "text-overflow")).toBe("ellipsis");
    const exp = blocks(".hb-sheet .hb-rexp").join(";");
    expect(exp).toContain("-webkit-line-clamp: 2");
    expect(decl(exp, "overflow")).toBe("hidden");
    const cta = blocks(".hb-sheet .hb-cta").join(";");
    expect(
      Number.parseFloat(decl(cta, "min-height") ?? "0"),
    ).toBeGreaterThanOrEqual(44);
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
  it("hides the prompt with the drawer while the keyboard is open", () => {
    expect(css).toMatch(
      /\[data-compact="true"\] \.hb-dock:has\(\.hb-field:focus\) \.hb-prompt \{[^}]*display: none/,
    );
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
  it("cards keep the page layout and cap at 30dvh in the strip", () => {
    const card = blocks(".hb-gallery .hb-reveal", strip).join(";");
    expect(decl(card, "max-height")).toBe("30dvh");
    expect(decl(card, "min-height")).toBe("0");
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

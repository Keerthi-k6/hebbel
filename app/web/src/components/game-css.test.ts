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
  it("fails to find a rule that does not exist", () => {
    expect(blocks(".hb-nope")).toEqual([]);
  });
});

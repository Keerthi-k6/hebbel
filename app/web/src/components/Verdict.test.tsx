import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type RarityReveal, TIER_IDS, TIERS } from "@hebbel/contracts";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReduceEffectsContext } from "./motion-props";
import { SIGNAL_LOST_LINE, TIER_LINES } from "./tiers";
import { Verdict } from "./Verdict";

const noop = () => {};
const rarity: RarityReveal = {
  estimated: true,
  sharePct: 6,
  top: [
    { display: "Secret Answer", pct: 71 },
    { display: "Other Answer", pct: 14 },
  ],
};
const LONG =
  "Dev stub: this explanation is deliberately long so that it has to wrap across several lines on a narrow phone and must never be cut with an ellipsis or hidden behind the button below it.";

describe("Verdict", () => {
  it("shows the tier word, answer, points, rarity and quip for every tier", () => {
    for (const tier of TIER_IDS) {
      const html = render(
        <Verdict
          result={{
            kind: "scored",
            tier,
            display: "Qdrant",
            rarity: tier === "hall" ? { ...rarity, sharePct: null } : rarity,
          }}
          onNext={noop}
        />,
      );
      expect(html).toContain(TIERS[tier].name);
      expect(html).toContain("Qdrant");
      expect(html).toContain(`+${TIERS[tier].points} pts`);
      expect(html).toContain(TIER_LINES[tier].replace(/’/g, "’"));
      expect(html).toContain(`data-tier="${tier}"`);
      expect(html).toContain("Next round in 3");
      expect(html).toContain(">Next</button>");
    }
  });

  it("the rarity line reads about N% for a hit", () => {
    const html = render(
      <Verdict
        result={{ kind: "scored", tier: "fine", display: "Qdrant", rarity }}
        onNext={noop}
      />,
    );
    expect(html).toContain("about 6% gave this answer");
  });

  it("a miss says no match and puts no accepted answer in the DOM (B-03)", () => {
    const html = render(
      <Verdict
        result={{
          kind: "scored",
          tier: "hall",
          display: null,
          answer: "asdf",
          rarity: { ...rarity, sharePct: null },
        }}
        onNext={noop}
      />,
    );
    expect(html).toContain("no match");
    expect(html).toContain("asdf");
    expect(html).not.toContain("Secret Answer");
    expect(html).not.toContain("Other Answer");
    expect(html).not.toContain("top:");
  });

  it("a long explanation is shown in full: no clamp, no ellipsis, outside the button row", () => {
    const html = render(
      <Verdict
        result={{
          kind: "scored",
          tier: "slop",
          display: "x",
          explanation: LONG,
          rarity,
        }}
        onNext={noop}
      />,
    );
    expect(html).toContain(LONG);
    expect(html).not.toContain("…");
    expect(html.indexOf(LONG)).toBeLessThan(html.indexOf("hb-vfoot"));
  });

  it("signal lost shows the lost line and 0 points", () => {
    const html = render(<Verdict result={{ kind: "lost" }} onNext={noop} />);
    expect(html).toContain("Signal lost");
    expect(html).toContain(SIGNAL_LOST_LINE);
    expect(html).toContain("+0 pts");
    expect(html).toContain('data-tier="lost"');
  });

  it("the last round shows See result as the primary button and no countdown", () => {
    const html = render(
      <Verdict
        last
        result={{ kind: "scored", tier: "fine", display: "x", rarity }}
        onNext={noop}
      />,
    );
    expect(html).toContain(">See result</button>");
    expect(html).toContain("hb-k-primary");
    expect(html).not.toContain("Next round in");
    expect(html).not.toContain(">Next</button>");
  });

  it("reduced motion: no countdown, tap only", () => {
    const html = render(
      <ReduceEffectsContext.Provider value>
        <Verdict
          result={{ kind: "scored", tier: "fine", display: "x", rarity }}
          onNext={noop}
        />
      </ReduceEffectsContext.Provider>,
    );
    expect(html).not.toContain("Next round in");
    expect(html).toContain(">Next</button>");
  });

  it("the countdown is not a live region; the result announcer stays the only one", () => {
    const html = render(
      <Verdict
        result={{ kind: "scored", tier: "fine", display: "x", rarity }}
        onNext={noop}
      />,
    );
    expect(html).not.toContain("aria-live");
    expect(html).not.toContain('role="status"');
    expect(html).toMatch(/<span class="hb-vhint" aria-hidden="true">/);
  });

  it("a source link renders only for an http(s) url", () => {
    const ok = render(
      <Verdict
        result={{
          kind: "scored",
          tier: "fine",
          display: "x",
          source: { url: "https://example.com/a", title: "Docs" },
        }}
        onNext={noop}
      />,
    );
    expect(ok).toContain('href="https://example.com/a"');
    const bad = render(
      <Verdict
        result={{
          kind: "scored",
          tier: "fine",
          display: "x",
          source: { url: "javascript:alert(1)" },
        }}
        onNext={noop}
      />,
    );
    expect(bad).not.toContain("javascript:");
  });
});

describe("verdict css", () => {
  const css = readFileSync(
    fileURLToPath(new URL("../styles/game.css", import.meta.url)),
    "utf8",
  );
  const block = (sel: string) =>
    new RegExp(
      `${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
    ).exec(css)?.[1] ?? "";

  it("never truncates text: no ellipsis, no line clamp, no hidden overflow on the lines", () => {
    const all = [".hb-verdict", ".hb-vbody", ".hb-vbody > *", ".hb-vtier"]
      .map(block)
      .join("\n");
    expect(all).not.toMatch(/text-overflow|line-clamp|-webkit-box/);
    expect(block(".hb-vbody > *")).toContain("overflow-wrap: anywhere");
    expect(block(".hb-vbody > *")).toContain("white-space: normal");
    // Only the body scrolls; the Next row is a separate flex child outside it.
    expect(block(".hb-vbody")).toContain("overflow-y: auto");
    expect(block(".hb-vfoot")).toContain("flex: none");
  });

  it("the tier word is 28 and uses spacing tokens only", () => {
    expect(block(".hb-vtier")).toContain("var(--hb-text-28)");
    expect(block(".hb-verdict")).not.toMatch(/\d+px\s+\d+px/);
  });
});

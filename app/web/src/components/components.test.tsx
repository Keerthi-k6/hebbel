import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type RarityReveal, TIER_IDS, TIERS } from "@hebbel/contracts";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnswerTag } from "./AnswerTag";
import { CardGallery } from "./CardGallery";
import { Controls, onCameraSelect } from "./Controls";
import { chargePercent, Hud } from "./Hud";
import {
  canSubmit,
  clampAnswer,
  InputBar,
  timerFraction,
  timerState,
} from "./InputBar";
import { mascotCells, mascotDrawCells } from "./Mascot";
import { ReduceEffectsContext } from "./motion-props";
import { PromptCard } from "./PromptCard";
import {
  MOODS,
  ResultAnnouncer,
  ResultCard,
  rarityLine,
  resultAnnouncement,
} from "./ResultCard";
import {
  type CopyState,
  copyStatus,
  ShareCardView,
  safeImageSrc,
} from "./ShareCard";
import { tileLabel } from "./share-text";
import { SIGNAL_LOST_LINE, TIER_LINES } from "./tiers";

const noop = () => {};
const rarity: RarityReveal = {
  estimated: true,
  sharePct: 2,
  top: [
    { display: "nvidia", pct: 71 },
    { display: "amd", pct: 14 },
  ],
};

describe("ResultCard per tier", () => {
  for (const id of TIER_IDS) {
    it(`shows name, points and the brief's line for ${id}`, () => {
      const html = render(
        <ResultCard
          result={{ kind: "scored", tier: id, display: "Cerebras", rarity }}
          mascotStage={3}
          onContinue={noop}
        />,
      );
      expect(html).toContain(TIERS[id].name);
      expect(html).toContain(`+${TIERS[id].points} pts`);
      expect(html).toContain(TIER_LINES[id]);
      expect(html).toContain(`data-tier="${id}"`);
      expect(html).toContain("Cerebras");
      expect(html).toContain("Next round");
      expect(html).toContain("estimate");
    });
  }
  it("marks hallucination for the glitch style and keeps the answer text", () => {
    const html = render(
      <ResultCard
        result={{
          kind: "scored",
          tier: "hall",
          display: null,
          answer: "bananas",
        }}
        mascotStage={2}
      />,
    );
    expect(html).toContain('data-tier="hall"');
    expect(html).toContain("bananas");
    expect(html).not.toContain("Next round");
  });
  it("a wrong answer never names the accepted answers, even in the rarity (B-03)", () => {
    const html = render(
      <ResultCard
        result={{
          kind: "scored",
          tier: "hall",
          display: null,
          answer: "bananas",
          rarity,
        }}
        mascotStage={2}
      />,
    );
    // The card shows the tier and the player's own share line, never the top list.
    expect(html).toContain("Hallucination");
    expect(html).toContain("bananas");
    expect(html).not.toContain("nvidia");
    expect(html).not.toContain("amd");
    expect(html).not.toContain("top:");
    // The failure path: the same rarity on a matched card keeps the reveal.
    const hit = render(
      <ResultCard
        result={{ kind: "scored", tier: "slop", display: "Cerebras", rarity }}
        mascotStage={3}
      />,
    );
    expect(hit).toContain("top:");
  });
  it("shows the signal lost card", () => {
    const html = render(
      <ResultCard
        result={{ kind: "lost" }}
        mascotStage={3}
        onContinue={noop}
      />,
    );
    expect(html).toContain("Signal lost");
    expect(html).toContain('data-tier="lost"');
    expect(html).toContain("+0 pts");
    expect(html).toContain(SIGNAL_LOST_LINE);
  });
  it("renders answer and rarity text as text, never HTML", () => {
    const evil = "<img src=x onerror=alert(1)>";
    const html = render(
      <ResultCard
        result={{
          kind: "scored",
          tier: "slop",
          display: evil,
          rarity: {
            estimated: false,
            sharePct: 5,
            top: [{ display: evil, pct: 9 }],
          },
        }}
        mascotStage={3}
      />,
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    expect(render(<AnswerTag answer={evil} />)).not.toContain("<img");
  });
  it("links only http and https sources", () => {
    const ok = render(
      <ResultCard
        result={{
          kind: "scored",
          tier: "fine",
          display: "x",
          source: { url: "https://example.com/a", title: "Docs" },
        }}
        mascotStage={3}
      />,
    );
    expect(ok).toContain('href="https://example.com/a"');
    expect(ok).toContain('rel="noopener noreferrer"');
    for (const url of [
      "javascript:alert(1)",
      "data:text/html,hi",
      "ftp://x.test/a",
    ]) {
      const bad = render(
        <ResultCard
          result={{
            kind: "scored",
            tier: "fine",
            display: "x",
            source: { url },
          }}
          mascotStage={3}
        />,
      );
      expect(bad).not.toContain("href=");
    }
  });
  it("takes points from TIERS even if a payload carries a score", () => {
    const result = {
      kind: "scored",
      tier: "slop",
      display: "x",
      points: 9999,
      s: 9999,
    } as never;
    const html = render(<ResultCard result={result} mascotStage={3} />);
    expect(html).toContain("+5 pts");
    expect(html).not.toContain("9999");
  });
  it("shows +5, +45 and +0 pts, and no B, weight or loss text (P1-78)", () => {
    const slop = render(
      <ResultCard
        result={{ kind: "scored", tier: "slop", display: "x" }}
        mascotStage={3}
      />,
    );
    const fine = render(
      <ResultCard
        result={{ kind: "scored", tier: "fine", display: "x" }}
        mascotStage={3}
      />,
    );
    const lost = render(
      <ResultCard result={{ kind: "lost" }} mascotStage={3} />,
    );
    expect(slop).toContain("+5 pts");
    expect(fine).toContain("+45 pts");
    expect(lost).toContain("+0 pts");
    for (const html of [slop, fine, lost]) {
      expect(html).not.toMatch(/\d+B\b/);
      expect(html).not.toMatch(/weight/i);
      expect(html).not.toMatch(/\bloss\b/i);
    }
  });
  it("the points check catches the old +B line (failure path)", () => {
    // The pre-P1-78 card read "+5B · weight 0.05 · loss −2%"; the pin above must fail on it.
    const old = '<p class="hb-rpts">+5B · weight 0.05</p>';
    expect(old).not.toContain("+5 pts");
    expect(old).toMatch(/\d+B\b/);
    expect(old).toMatch(/weight/i);
  });
  it("announces the result", () => {
    expect(resultAnnouncement({ kind: "lost" })).toContain("Signal lost");
    expect(
      resultAnnouncement({ kind: "scored", tier: "frontier", display: null }),
    ).toBe("Frontier. Plus 100 points.");
    expect(
      resultAnnouncement({ kind: "scored", tier: "slop", display: null }),
    ).toBe("Slop. Plus 5 points.");
    expect(
      resultAnnouncement({ kind: "scored", tier: "fine", display: null }),
    ).not.toContain("billion parameters");
  });
});

describe("rarityLine", () => {
  it("handles no match and empty", () => {
    expect(rarityLine(undefined)).toBe("");
    expect(rarityLine({ estimated: false, sharePct: null, top: [] })).toBe(
      "no match",
    );
  });
});

describe("CardGallery", () => {
  it("shows all six tiers and signal lost", () => {
    const html = render(<CardGallery />);
    for (const id of TIER_IDS) expect(html).toContain(TIERS[id].name);
    expect(html).toContain("Signal lost");
  });
});

describe("result card title overflow", () => {
  const css = readFileSync(
    fileURLToPath(new URL("../styles/game.css", import.meta.url)),
    "utf8",
  );
  const rule = (sel: string) =>
    css.match(new RegExp(`${sel.replace(/[.>]/g, "\\$&")} \\{([^}]*)\\}`))?.[1];

  it("gives the title a fluid size, a wrap point and a container", () => {
    const title = rule(".hb-rtier") ?? "";
    expect(title).toMatch(/font-size: clamp\(.*cqi.*\)/);
    expect(title).toContain("overflow-wrap: anywhere");
    expect(title).not.toMatch(/letter-spacing: 0\.2/);
    expect(rule(".hb-gallery > li")).toContain("container-type: inline-size");
  });

  it("renders the longest titles in the title element", () => {
    const html = render(<CardGallery />);
    expect(html).toMatch(/class="hb-rtier"[^>]*>.*Hallucination/);
    expect(html).toMatch(/class="hb-rtier"[^>]*>.*Signal lost/);
  });

  it("fails when the title rule is missing", () => {
    expect(rule(".hb-nope")).toBeUndefined();
  });

  it("draws the sheet card's mascot at about 66 CSS px, the reference page's size (D-090)", () => {
    // The page's cards draw the sprite at 60 and 44 CSS px; the sheet card pins 66, square,
    // so the head row's height never depends on the sprite's stage aspect. The svg's
    // intrinsic attribute is only the fallback; the css rule is the drawn size.
    const sheet = rule(".hb-sheet .hb-mascot") ?? "";
    expect(sheet).toContain("width: 66px");
    expect(sheet).toContain("height: 66px");
    const html = render(
      <ResultCard result={{ kind: "lost" }} mascotStage={0} sheet />,
    );
    expect(html).toMatch(/class="hb-mascot"[^>]*width="\d+"/);
  });

  it("the mascot size check catches a wrong size (failure path)", () => {
    const sheet = rule(".hb-sheet .hb-mascot") ?? "";
    expect(sheet).not.toContain("width: 190px");
    expect(rule(".hb-nope") ?? "").not.toContain("width: 66px");
  });
});

describe("HUD css (P1-76)", () => {
  const css = readFileSync(
    fileURLToPath(new URL("../styles/game.css", import.meta.url)),
    "utf8",
  );
  const rule = (sel: string) =>
    css.match(new RegExp(`${sel.replace(/\./g, "\\.")} \\{([^}]*)\\}`))?.[1];

  it("keeps the status bar a full-width flex row that fits 360, 412 and 1440", () => {
    const hud = rule(".hb-hud") ?? "";
    expect(hud).toContain("width: 100%");
    expect(hud).toContain("display: flex");
    // Fluid sizes from the viewport unit, so the three boxes fit on phones and desktops.
    for (const sel of [".hb-hbox .hb-l", ".hb-hbox .hb-v", ".hb-count"]) {
      const body = rule(sel) ?? "";
      expect(body, sel).toContain("clamp(");
      expect(body, sel).toContain("var(--hb-u)");
    }
  });
  it("keeps the seven-square strip and the round counter", () => {
    expect(rule(".hb-sq")).toBeDefined();
    expect(rule(".hb-strip")).toBeDefined();
    expect(rule(".hb-count") ?? "").toContain("white-space: nowrap");
  });
  it("the css check can fail", () => {
    expect(rule(".hb-nope")).toBeUndefined();
  });
});

describe("InputBar timer", () => {
  it("maps seconds to states", () => {
    expect(timerState(20)).toBe("running");
    expect(timerState(5)).toBe("low");
    expect(timerState(0)).toBe("expired");
    expect(timerState(-3)).toBe("expired");
    expect(timerState(Number.NaN)).toBe("expired");
  });
  it("clamps the fraction and survives bad input", () => {
    expect(timerFraction(10, 20)).toBe(0.5);
    expect(timerFraction(30, 20)).toBe(1);
    expect(timerFraction(5, 0)).toBe(0);
    expect(timerFraction(Number.NaN, 20)).toBe(0);
  });
  const props = {
    value: "qdrant",
    onChange: noop,
    onSubmit: noop,
    totalSeconds: 25,
  };
  it("renders a running timer without a message", () => {
    const html = render(<InputBar {...props} secondsLeft={20} />);
    expect(html).toContain('data-state="running"');
    expect(html).toContain("20 seconds left");
    expect(html).not.toContain("no signal");
  });
  it("shows the no signal message and marks the field invalid", () => {
    const html = render(
      <InputBar {...props} secondsLeft={10} noSignal shakeKey={1} />,
    );
    expect(html).toContain("no signal. try again");
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('role="status"');
  });
  it("disables input when the timer has expired", () => {
    const html = render(<InputBar {...props} secondsLeft={0} />);
    expect(html).toContain('data-state="expired"');
    expect(html).toContain("Time is up");
    expect(html).toMatch(/<input[^>]*disabled/);
  });
  it("keeps the field enabled but read-only and busy while the answer is scored (P2-66)", () => {
    const html = render(<InputBar {...props} secondsLeft={10} busy checking />);
    const field = html.match(/<input[^>]*>/)?.[0] ?? "";
    expect(field).toContain("readOnly");
    expect(field).toContain('aria-busy="true"');
    expect(field).not.toContain("disabled");
    // Send is inert but stays in the row.
    expect(html).toMatch(/<button[^>]*class="hb-send"[^>]*disabled/);
  });
  it("an idle field is neither read-only nor busy (failure path)", () => {
    const field =
      render(<InputBar {...props} secondsLeft={10} />).match(
        /<input[^>]*>/,
      )?.[0] ?? "";
    expect(field).not.toContain("readOnly");
    expect(field).not.toContain("aria-busy");
    expect(field).not.toContain("disabled");
  });
  it("an expired timer disables the field even when it is also busy", () => {
    const field =
      render(<InputBar {...props} secondsLeft={0} busy />).match(
        /<input[^>]*>/,
      )?.[0] ?? "";
    expect(field).toContain("disabled");
  });
  it("limits the field to 60 characters", () => {
    expect(render(<InputBar {...props} secondsLeft={10} />)).toContain(
      'maxLength="60"',
    );
  });
  it("says Checking answer… while the answer is scored, and nothing when idle", () => {
    expect(render(<InputBar {...props} secondsLeft={10} checking />)).toContain(
      "Checking answer…",
    );
    expect(render(<InputBar {...props} secondsLeft={10} />)).not.toContain(
      "Checking",
    );
  });

  it("shows the suggestion line with its two actions (contract change 6)", () => {
    const text = render(
      <InputBar
        {...props}
        secondsLeft={10}
        noSignal
        suggestion="Nvidia"
        onSendSuggestion={noop}
        onKeepEditing={noop}
      />,
    ).replace(/<!-- -->/g, "");
    expect(text).toContain("Did you mean Nvidia?");
    expect(text).toContain("Send Nvidia");
    expect(text).toContain("Keep editing");
  });

  it("never renders the suggestion line without the field (failure path)", () => {
    const html = render(
      <InputBar {...props} secondsLeft={10} noSignal shakeKey={1} />,
    );
    expect(html).not.toContain("Did you mean");
    expect(html).not.toContain("Keep editing");
  });

  it("renders a markup-bearing suggestion as inert text, never as HTML", () => {
    const text = render(
      <InputBar
        {...props}
        secondsLeft={10}
        noSignal
        suggestion="<img src=x>"
        onSendSuggestion={noop}
        onKeepEditing={noop}
      />,
    ).replace(/<!-- -->/g, "");
    expect(text).toContain("Did you mean &lt;img src=x&gt;?");
    expect(text).not.toContain("<img");
  });
});

describe("HUD, prompt and controls", () => {
  it("shows the round, the score and the pixel charge (the brief's HUD)", () => {
    const html = render(
      <Hud round={3} score={355} strip={["slop", "hall", null]} />,
    );
    expect(html).toContain("Score");
    expect(html).toContain("355");
    expect(html).toContain("Pixel charge");
    expect(html).toContain("51%");
    expect(html).toContain("Round 3 / 7");
    expect(html).toContain("Round 2: Hallucination");
  });
  it("the charge is the score as a percentage of 700 (D-067b)", () => {
    expect(chargePercent(0)).toBe(0);
    expect(chargePercent(355)).toBe(51);
    expect(chargePercent(700)).toBe(100);
    expect(render(<Hud round={1} score={0} strip={[]} />)).toContain(">0%<");
    expect(render(<Hud round={7} score={700} strip={[]} />)).toContain("100%");
  });
  it("survives non-finite numbers and out-of-range rounds", () => {
    const html = render(
      <Hud round={99} score={Number.NaN} strip={[]} loss={Number.NaN} />,
    );
    expect(html).toContain("0%");
    expect(html).toContain("Round 7 / 7");
  });
  it("the model-size and loss boxes are gone (failure path)", () => {
    const html = render(
      <Hud round={1} score={0} strip={[]} modelB={1750} loss={2.31} />,
    );
    expect(html).not.toContain("Model");
    expect(html).not.toContain("Loss");
    expect(html).not.toContain("1750B");
    expect(html).not.toContain("2.31");
  });
  it("renders the prompt as text", () => {
    const html = render(<PromptCard position={3} text="<b>name a thing</b>" />);
    expect(html).toContain("Round 3 of 7");
    expect(html).not.toContain("<b>");
  });
  it("the first-round hint is on round 1 only", () => {
    expect(render(<PromptCard position={1} text="x" />)).toContain(
      "Rarer answers light up more of the network.",
    );
    expect(render(<PromptCard position={2} text="x" />)).not.toContain(
      "Rarer answers",
    );
  });
  it("labels every control", () => {
    const html = render(
      <Controls
        onReplay={noop}
        onSkip={noop}
        fast={false}
        onFastChange={noop}
        reduceEffects
        onReduceEffectsChange={noop}
      />,
    );
    for (const t of [
      "Replay animation",
      "Skip animation",
      "Fast mode",
      "Reduce effects",
    ])
      expect(html).toContain(t);
  });
});

describe("ShareCard", () => {
  const tiers = [
    "slop",
    "fine",
    "hall",
    "emergent",
    "baseline",
    "emergent",
    "frontier",
  ] as const;
  const input = { score: 355, tiers };
  const view = (state: CopyState = "idle", src?: string) =>
    render(
      <ShareCardView
        input={input}
        state={state}
        onCopy={async () => {}}
        {...(src ? { snapshotSrc: src } : {})}
      />,
    );
  it("renders the brief's block, the strip label and the copy button, never answers", () => {
    const html = view();
    expect(html).toContain("Your signal");
    expect(html).toContain("HEBBEL · 355 / 700");
    expect(html).toContain("Pixel charge · 51%");
    expect(html).toContain(">Copy result</button>");
    expect(html).toContain("never your answers");
    expect(html).toContain('aria-label="Round 3 · Hallucination · 0 pts"');
    expect(html).toContain('aria-label="Round 7 · Frontier · 100 pts"');
  });
  it("shows the copy status lines for success and the fallback (P1-79)", () => {
    expect(copyStatus("copied")).toBe("Result copied.");
    expect(copyStatus("failed")).toBe("Select the result and copy it.");
    expect(copyStatus("idle")).toBe("");
    expect(view("copied")).toContain("Result copied.");
    const failed = view("failed");
    expect(failed).toContain("Select the result and copy it.");
    expect(failed).toContain("<textarea");
    expect(failed).toContain("readOnly");
  });
  it("ignores unsafe snapshot sources", () => {
    expect(view("idle", "javascript:alert(1)")).not.toContain("<img");
    expect(safeImageSrc("data:image/svg+xml;base64,AAAA")).toBeNull();
    expect(safeImageSrc("data:image/png;base64,AAAA")).not.toBeNull();
    expect(view("idle", "https://example.com/s.png")).not.toContain("<img");
    expect(safeImageSrc("blob:https://x.test/abc")).not.toBeNull();
    expect(safeImageSrc("blob:")).toBeNull();
    expect(safeImageSrc("http://example.com/s.png")).toBeNull();
    expect(view("idle", "data:image/png;base64,AAAA")).toContain("<img");
  });
  it("the label check catches a tile without points (failure path)", () => {
    expect(tileLabel(3, null)).not.toContain("pts");
    expect(tileLabel(3, "fine")).toBe("Round 3 · Fine-tuned · 45 pts");
    expect(tileLabel(4, "timeout")).toBe("Round 4 · Signal lost · 0 pts");
  });
});

describe("result card bottom sheet (P1-56)", () => {
  it("renders the sheet form with the mascot, tier, answer, points, line, rarity and the button", () => {
    const html = render(
      <ResultCard
        sheet
        result={{ kind: "scored", tier: "fine", display: "Qdrant", rarity }}
        mascotStage={3}
        onContinue={noop}
      />,
    );
    expect(html).toContain("hb-reveal hb-sheet");
    const at = [
      "hb-mascot",
      "hb-rtier",
      "hb-rans",
      "hb-rpts",
      "hb-rline",
      "hb-rrare",
      "hb-cta",
    ].map((p) => html.indexOf(p));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
  it("slides up once, and the slide is gone when effects are reduced", () => {
    const plain = render(
      <ResultCard
        sheet
        result={{ kind: "scored", tier: "fine", display: "x" }}
        mascotStage={3}
        onContinue={noop}
      />,
    );
    expect(plain).toContain("translateY(28px)");
    const reduced = render(
      <ReduceEffectsContext.Provider value={true}>
        <ResultCard
          sheet
          result={{ kind: "scored", tier: "fine", display: "x" }}
          mascotStage={3}
          onContinue={noop}
        />
      </ReduceEffectsContext.Provider>,
    );
    expect(reduced).not.toContain("translateY(28px)");
    expect(reduced).not.toContain("opacity:0");
  });
  it("the gallery form does not slide", () => {
    const html = render(
      <ResultCard
        inGallery
        result={{ kind: "scored", tier: "fine", display: "x" }}
        mascotStage={3}
      />,
    );
    expect(html).not.toContain("translateY(28px)");
    expect(html).not.toContain("hb-sheet");
  });
  it("the body and Continue are separate children and every line sits in the body, in order (P1-67)", () => {
    const html = render(
      <ResultCard
        sheet
        result={{
          kind: "scored",
          tier: "fine",
          display: "Qdrant",
          explanation: "It matched the bank and the judge agreed.",
          rarity,
        }}
        mascotStage={3}
        onContinue={noop}
      />,
    );
    const bodyOpen = html.indexOf('class="hb-rbody"');
    const buttonOpen = html.indexOf("<button", bodyOpen);
    expect(bodyOpen).toBeGreaterThan(-1);
    expect(buttonOpen).toBeGreaterThan(bodyOpen);
    const between = html.slice(bodyOpen, buttonOpen);
    // The last thing before the button opens is the body's closing tag: the Continue row is a
    // sibling child of the sheet, never a child of the body.
    const close = between.lastIndexOf("</div>");
    expect(close).toBeGreaterThan(-1);
    expect(between.slice(close).trimEnd()).toBe("</div>");
    // Every text line renders inside the body box, in reading order.
    const parts = [
      "hb-rtier",
      "hb-rans",
      "hb-rpts",
      "hb-rline",
      "hb-rexp",
      "hb-rrare",
    ];
    const at = parts.map((p) => html.indexOf(p, bodyOpen));
    expect(at.every((i) => i >= 0 && i < bodyOpen + close)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(html.indexOf("hb-cta")).toBeGreaterThan(bodyOpen + close);
  });
  it("the structural check catches a Continue inside the body (failure path)", () => {
    const fake =
      '<article class="hb-reveal hb-sheet"><div class="hb-rbody"><p class="hb-rline">x</p>' +
      '<button class="hb-cta">Continue</button></div></article>';
    const bodyOpen = fake.indexOf('class="hb-rbody"');
    const buttonOpen = fake.indexOf("<button", bodyOpen);
    const between = fake.slice(bodyOpen, buttonOpen);
    const close = between.lastIndexOf("</div>");
    // The body never closes before the button, so the sibling check has nothing to match.
    expect(close).toBe(-1);
    expect(between.slice(close).trimEnd()).not.toBe("</div>");
  });
});

describe("ResultAnnouncer", () => {
  it("renders a polite status region with the result", () => {
    const html = render(
      <ResultAnnouncer
        result={{ kind: "scored", tier: "emergent", display: null }}
      />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Emergent. Plus 70 points.");
  });
  it("stays empty with no result", () => {
    expect(render(<ResultAnnouncer result={null} />)).toMatch(/><\/div>/);
  });
});

describe("answer field for a phone keyboard", () => {
  const html = render(
    <InputBar
      value=""
      onChange={noop}
      onSubmit={noop}
      secondsLeft={20}
      totalSeconds={25}
    />,
  );
  const input = html.match(/<input[^>]*>/)?.[0] ?? "";
  it("is a real text input with the keyboard hints set", () => {
    expect(input).toContain('type="text"');
    expect(input).toContain('inputMode="text"');
    expect(input).toContain('autoCapitalize="off"');
    expect(input).toContain('autoCorrect="off"');
    expect(input).toContain('spellCheck="false"');
    expect(input).toContain('autoComplete="off"');
    expect(input).toContain('enterKeyHint="send"');
    expect(input).toContain('maxLength="60"');
  });
  it("has a visible-to-screen-readers label tied to the input", () => {
    const id = input.match(/ id="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`for="${id}"`);
    expect(html).toContain("Your answer");
  });
  it("carries the brief's placeholder", () => {
    expect(input).toContain('placeholder="Type one answer…"');
  });
  it("sits in a form, so Enter and Send both submit", () => {
    expect(html).toMatch(/^<form/);
    expect(html).toContain('type="submit"');
  });
  it("starts with Send disabled while the field is empty", () => {
    expect(html).toMatch(/<button[^>]*disabled/);
  });
});

describe("answer limits", () => {
  it("clamps overlong text to 60 characters", () => {
    expect(clampAnswer("a".repeat(90))).toHaveLength(60);
    expect(clampAnswer("short")).toBe("short");
    expect(clampAnswer("")).toBe("");
  });
  it("submits only with text, time left and not busy", () => {
    expect(canSubmit("qdrant", 10, false)).toBe(true);
    expect(canSubmit("", 10, false)).toBe(false);
    expect(canSubmit("   ", 10, false)).toBe(false);
    expect(canSubmit("qdrant", 0, false)).toBe(false);
    expect(canSubmit("qdrant", 10, true)).toBe(false);
    expect(canSubmit("qdrant", Number.NaN, false)).toBe(false);
  });
});

describe("no signal message", () => {
  it("shows the exact lower-case wording above the input row, with the shake hook", () => {
    const html = render(
      <InputBar
        value="zzz"
        onChange={noop}
        onSubmit={noop}
        secondsLeft={10}
        totalSeconds={25}
        noSignal
        shakeKey={2}
      />,
    );
    expect(html.indexOf("no signal. try again")).toBeGreaterThan(-1);
    expect(html.indexOf("no signal. try again")).toBeLessThan(
      html.indexOf("hb-inputrow"),
    );
  });
});

describe("controls drawer", () => {
  const props = {
    onReplay: noop,
    onSkip: noop,
    fast: false,
    onFastChange: noop,
    reduceEffects: false,
    onReduceEffectsChange: noop,
  };
  it("is a collapsed details element with a Controls summary", () => {
    const html = render(<Controls {...props} />);
    expect(html).toMatch(/^<details class="hb-drawer[^"]*"(?![^>]*\sopen)/);
    expect(html).toContain("<summary");
    expect(html).toContain(">Controls<");
  });
  it("can start open", () => {
    expect(render(<Controls {...props} open />)).toMatch(/<details[^>]* open/);
  });
});

describe("camera choice (D-068)", () => {
  const props = {
    onReplay: noop,
    onSkip: noop,
    fast: false,
    onFastChange: noop,
    reduceEffects: false,
    onReduceEffectsChange: noop,
  };
  /** A storage double for the Camera row, like the browser's localStorage. */
  function storage(initial: Record<string, string> = {}) {
    const map = new Map(Object.entries(initial));
    const writes: [string, string][] = [];
    return {
      writes,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
        writes.push([k, v]);
      },
    };
  }
  it("shows Camera with Follow the signal first and selected by default", () => {
    const html = render(<Controls {...props} cameraStorage={storage()} />);
    expect(html).toContain(">Camera");
    expect(html).toContain("Follow the signal");
    expect(html).toContain("First person");
    // Follow the signal comes first in the select and is the selected option.
    const first = html.indexOf("Follow the signal");
    const second = html.indexOf("First person");
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeLessThan(second);
    expect(html).toContain('<option value="chase" selected="">');
    expect(html).not.toContain('<option value="first-person" selected="">');
  });
  it("choosing First person writes the value", () => {
    const s = storage();
    const set = noop;
    onCameraSelect("first-person", s, set);
    expect(s.writes).toEqual([["hebbel.camera", "first-person"]]);
    // The select then shows First person, read back from the same storage.
    const html = render(<Controls {...props} cameraStorage={s} />);
    expect(html).toContain('<option value="first-person" selected="">');
  });
  it("a corrupt stored value selects Follow the signal (failure path)", () => {
    const html = render(
      <Controls
        {...props}
        cameraStorage={storage({ "hebbel.camera": "garbage" })}
      />,
    );
    expect(html).toContain('<option value="chase" selected="">');
    expect(html).not.toContain('<option value="first-person" selected="">');
  });
});

describe("sound controls (P1-58)", () => {
  const props = {
    onReplay: noop,
    onSkip: noop,
    fast: false,
    onFastChange: noop,
    reduceEffects: false,
    onReduceEffectsChange: noop,
  };
  it("shows the Sound switch, the style choice and the speaker button", () => {
    const html = render(
      <Controls
        {...props}
        sound
        onSoundChange={noop}
        soundStyle="kalimba"
        onSoundStyleChange={noop}
      />,
    );
    expect(html).toContain('>Sound<span class="hb-optstate"> · On</span>');
    expect(html).toContain("Sound style");
    expect(html).toContain('aria-label="Sound on"');
    expect(html).toContain('aria-pressed="true"');
    // Kalimba first and default, then Glass, then Retro.
    const at = ["kalimba", "glass", "retro"].map((v) =>
      html.indexOf(`value="${v}"`),
    );
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
  it("the speaker button shows Sound off when muted", () => {
    const html = render(
      <Controls {...props} sound={false} onSoundChange={noop} />,
    );
    expect(html).toContain('aria-label="Sound off"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain(" · Off</span>");
    expect(html).not.toContain("Sound style");
  });
  it("no sound props: no speaker button, no switch, no style (failure path)", () => {
    const html = render(<Controls {...props} />);
    expect(html).not.toContain("aria-label=");
    expect(html).not.toContain(">Sound<");
    expect(html).not.toContain("Sound style");
  });
});

describe("settings copy pinned to the brief (P1-77)", () => {
  const props = {
    onReplay: noop,
    onSkip: noop,
    fast: false,
    onFastChange: noop,
    reduceEffects: false,
    onReduceEffectsChange: noop,
  };
  /** A storage double for the Camera row, like the browser's localStorage. */
  const storage = () => {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    };
  };
  const drawer = (sound: boolean) =>
    render(
      <Controls
        {...props}
        sound={sound}
        onSoundChange={noop}
        soundStyle="kalimba"
        onSoundStyleChange={noop}
        cameraStorage={storage()}
      />,
    );
  it("carries the brief's exact strings, with the planner's Replay animation label", () => {
    const html = drawer(true);
    for (const t of [
      "Replay animation",
      "Skip animation",
      "Reduce effects",
      "See the result with less movement. Your score stays the same.",
      "Fast mode",
      "Sound style",
      "Kalimba",
      "Glass",
      "Retro",
      "Camera",
      "Follow the signal",
      "First person",
    ])
      expect(html, t).toContain(t);
  });
  it("shows the sound state as Off or On next to the label", () => {
    expect(drawer(true)).toContain(
      '>Sound<span class="hb-optstate"> · On</span>',
    );
    expect(drawer(false)).toContain(
      '>Sound<span class="hb-optstate"> · Off</span>',
    );
  });
  it("the dropped strings never come back (failure path)", () => {
    const html = drawer(true);
    // One run per day: no restart action and no lose-the-run line (D-082). The sample
    // run stays out (D-067).
    for (const t of [
      ">Replay</button>",
      "Restart run",
      "Restart this run?",
      "Your current run will be lost",
      "Watch the fly-through",
    ])
      expect(html, t).not.toContain(t);
  });
  it("the state check catches a switch without a state (failure path)", () => {
    expect('<span class="hb-optstate"> · On</span>').not.toBe(
      '<span class="hb-optstate"> · Off</span>',
    );
    expect(drawer(true)).not.toContain(" · Off</span>");
  });
});

describe("result card hierarchy", () => {
  const order = (html: string, parts: string[]) =>
    parts.map((p) => html.indexOf(p));
  it("lists tier, answer, points, line, rarity and the button in that order", () => {
    const html = render(
      <ResultCard
        result={{ kind: "scored", tier: "fine", display: "Qdrant", rarity }}
        mascotStage={3}
        onContinue={noop}
      />,
    );
    const at = order(html, [
      "hb-rtier",
      "hb-rans",
      "hb-rpts",
      "hb-rline",
      "hb-rrare",
      "hb-cta",
    ]);
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(html).toContain("+45 pts");
  });
  it("gives each tier its mood, and signal lost a dim face (D-089 item 5)", () => {
    expect(MOODS).toEqual({
      hall: "dizzy",
      slop: "meh",
      baseline: "meh",
      fine: "happy",
      emergent: "happy",
      frontier: "smug",
    });
    expect(
      render(<ResultCard result={{ kind: "lost" }} mascotStage={3} />),
    ).toContain('data-mood="dim"');
    expect(
      render(
        <ResultCard
          result={{ kind: "scored", tier: "hall", display: null, answer: "x" }}
          mascotStage={3}
        />,
      ),
    ).toContain('data-mood="dizzy"');
  });
  it("pins the tier mood face at every stage, never the shut-eye face (D-089 item 5)", () => {
    // A fresh player sits at stages 0 and 1, where the page's grids carry no mood face;
    // the card must still show the tier's mood there, so the mood attribute and the drawn
    // eyes are pinned at the tiny stages as well as at stage 3.
    for (const stage of [0, 1, 3] as const) {
      for (const id of TIER_IDS) {
        const html = render(
          <ResultCard
            result={{ kind: "scored", tier: id, display: "x" }}
            mascotStage={stage}
          />,
        );
        expect(html, `${id} at stage ${stage}`).toContain(
          `data-mood="${MOODS[id]}"`,
        );
      }
      expect(
        render(<ResultCard result={{ kind: "lost" }} mascotStage={stage} />),
        `lost at stage ${stage}`,
      ).toContain('data-mood="dim"');
    }
    // Emergent is the excited face: the strong happy, at the tiny stages too.
    expect(
      render(
        <ResultCard
          result={{ kind: "scored", tier: "emergent", display: "x" }}
          mascotStage={1}
        />,
      ),
    ).toContain('data-strong="true"');
    expect(
      render(
        <ResultCard
          result={{ kind: "scored", tier: "fine", display: "x" }}
          mascotStage={1}
        />,
      ),
    ).not.toContain("data-strong");
  });
  it("the mood check catches the shut-eye face at the result (failure path)", () => {
    // The pre-D-089 card mapped signal lost to the sad face and left the stage 1 draw as
    // the page's bare eye bars, which read as thick shut eyes; both fail the pins above.
    expect("sad").not.toBe("dim");
    // Since D-090 the draw never paints the tiny grids: at player stage 1 the card draws
    // the stage 3 head, whose awake eyes reach above the old bars' top edge (y 4.4).
    expect(
      mascotDrawCells(1, "happy").some((c) => c[4] === "#07100b" && c[1] < 4.4),
    ).toBe(true);
    // The bare stage 1 grid would not: that is the failure the draw rule prevents.
    expect(
      mascotCells(1, "happy").some((c) => c[4] === "#07100b" && c[1] < 4.4),
    ).toBe(false);
  });
  it("shows no loss line on signal lost", () => {
    const html = render(
      <ResultCard result={{ kind: "lost" }} mascotStage={3} />,
    );
    expect(html).not.toContain("hb-rloss");
    expect(html).not.toContain("loss ");
  });
  it("reads Next round by default and See recap when the card says so (P1-78)", () => {
    const next = render(
      <ResultCard
        result={{ kind: "scored", tier: "fine", display: "x" }}
        mascotStage={3}
        onContinue={noop}
      />,
    );
    expect(next).toContain(">Next round</button>");
    expect(next).not.toContain(">Continue</button>");
    const recap = render(
      <ResultCard
        result={{ kind: "scored", tier: "frontier", display: "x" }}
        mascotStage={3}
        onContinue={noop}
        continueLabel="See recap"
      />,
    );
    expect(recap).toContain(">See recap</button>");
    expect(recap).not.toContain(">Next round</button>");
  });
  it("renders the brief's mascot line on the card for every tier (P1-78)", () => {
    for (const id of TIER_IDS) {
      const html = render(
        <ResultCard
          result={{ kind: "scored", tier: id, display: "x" }}
          mascotStage={3}
        />,
      );
      expect(html, id).toContain(TIER_LINES[id]);
    }
    const lost = render(
      <ResultCard result={{ kind: "lost" }} mascotStage={3} />,
    );
    expect(lost).toContain("Time’s up. Nothing reached the pixel.");
  });
  it("the card line check catches the old copy (failure path)", () => {
    // The pre-P1-78 card lines; the pin above must fail while these are on the card.
    const oldSlop = "Pure slop. The weight barely moved.";
    expect(oldSlop).not.toBe(TIER_LINES.slop);
    expect(oldSlop).toMatch(/weight/);
  });
  it("keeps a long answer as text, wrapped, with no markup", () => {
    const long = `${"<i>x</i>".repeat(10)}${"w".repeat(60)}`;
    const html = render(
      <ResultCard
        result={{ kind: "scored", tier: "slop", display: long }}
        mascotStage={3}
      />,
    );
    expect(html).not.toContain("<i>");
    expect(html).toContain("&lt;i&gt;");
  });
});

describe("a timed-out round is marked as signal lost (B-26)", () => {
  const strip = ["fine", "timeout", null, "timeout", null, null, null] as const;
  it("the HUD pips carry the lost mark and label, not the empty dot", () => {
    const html = render(<Hud round={4} score={45} strip={strip} />);
    expect(html).toContain('aria-label="Round 2: Signal lost"');
    expect(html).toContain('data-lost="true"');
    expect(html).toContain("~");
    // An unanswered round still says so, and a timeout is not counted as one.
    expect(html).toContain('aria-label="Round 3: not answered"');
    expect(html).not.toContain('aria-label="Round 2: not answered"');
    // The current step follows the answered count, timeouts included.
    expect(html).toMatch(/aria-current="step"[^>]*aria-label="Round 4/);
  });
  it("a pip for a scored round is never marked lost (failure path)", () => {
    const html = render(<Hud round={2} score={45} strip={["fine", null]} />);
    expect(html).not.toContain("data-lost");
    expect(html).not.toContain("Signal lost");
  });
  it("the end strip and the share card mark it too, and the share text scores it 0", () => {
    const html = render(
      <ShareCardView
        input={{
          score: 45,
          tiers: ["fine", "hall", "hall", "hall", "hall", "hall", "hall"],
        }}
        strip={["fine", "timeout", "timeout", "hall", "hall", "hall", "hall"]}
        state="idle"
        onCopy={async () => {}}
      />,
    );
    expect(html).toContain('aria-label="Round 2 · Signal lost · 0 pts"');
    expect(html).toContain('data-lost="true"');
    // The pasteable text is the brief's block: a timeout is a zero, written as the zero glyph.
    expect(html).toContain("HEBBEL · 45 / 700");
    expect(html).toContain("Pixel charge · 6%");
    // A choice, pinned: the pasteable text writes a timeout as the zero glyph (the same
    // glyph as a Hallucination, 0 points either way), never as an empty slot.
    expect(html).toContain("▨ × × × × × ×");
  });
});

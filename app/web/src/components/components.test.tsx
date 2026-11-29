import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type RarityReveal, TIER_IDS, TIERS } from "@hebbel/contracts";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnswerTag } from "./AnswerTag";
import { CardGallery } from "./CardGallery";
import { Controls } from "./Controls";
import { Hud } from "./Hud";
import { InputBar, timerFraction, timerState } from "./InputBar";
import { PromptCard } from "./PromptCard";
import {
  ResultAnnouncer,
  ResultCard,
  rarityLine,
  resultAnnouncement,
} from "./ResultCard";
import { ShareCard, safeImageSrc } from "./ShareCard";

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
    it(`shows name, points and loss for ${id}`, () => {
      const html = render(
        <ResultCard
          result={{ kind: "scored", tier: id, display: "Cerebras", rarity }}
          mascotStage={3}
          onContinue={noop}
        />,
      );
      expect(html).toContain(TIERS[id].name);
      expect(html).toContain(`+${TIERS[id].points}B`);
      expect(html).toContain(`data-tier="${id}"`);
      expect(html).toContain("Cerebras");
      expect(html).toContain("Continue");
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
    expect(html).toContain("loss +12%");
    expect(html).toContain("weight lost");
    expect(html).not.toContain("Continue");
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
    expect(html).toContain("+0B");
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
    expect(html).toContain("+5B");
    expect(html).not.toContain("9999");
  });
  it("announces the result", () => {
    expect(resultAnnouncement({ kind: "lost" })).toContain("Signal lost");
    expect(
      resultAnnouncement({ kind: "scored", tier: "frontier", display: null }),
    ).toContain("Frontier");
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
  it("limits the field to 60 characters", () => {
    expect(render(<InputBar {...props} secondsLeft={10} />)).toContain(
      'maxLength="60"',
    );
  });
});

describe("HUD, prompt and controls", () => {
  it("shows size, today, epoch, batch and loss", () => {
    const html = render(
      <Hud
        modelB={1750}
        todayB={310}
        strip={["slop", "hall", null]}
        epoch={2}
        batch={2}
        loss={2.31}
      />,
    );
    expect(html).toContain("1750B");
    expect(html).toContain("+310B today");
    expect(html).toContain("Epoch 2 · batch 2 of 7");
    expect(html).toContain("2.31");
    expect(html).toContain("Batch 2: Hallucination");
  });
  it("survives non-finite numbers", () => {
    const html = render(
      <Hud
        modelB={Number.NaN}
        todayB={-5}
        strip={[]}
        epoch={0}
        batch={99}
        loss={Number.NaN}
      />,
    );
    expect(html).toContain("0B");
    expect(html).toContain("batch 7 of 7");
  });
  it("renders the prompt as text", () => {
    const html = render(<PromptCard position={3} text="<b>name a thing</b>" />);
    expect(html).toContain("Batch 3 of 7");
    expect(html).not.toContain("<b>");
  });
  it("labels every control", () => {
    const html = render(
      <Controls
        onReplay={noop}
        onSkip={noop}
        fast={false}
        onFastChange={noop}
        reduceEffects
        waitForContinue={false}
        onReduceEffectsChange={noop}
        onWaitForContinueChange={noop}
      />,
    );
    for (const t of [
      "Replay",
      "Skip animation",
      "Fast mode",
      "Reduce effects",
      "Wait for me to tap continue",
    ])
      expect(html).toContain(t);
  });
});

describe("ShareCard", () => {
  const share = {
    epoch: 1,
    gainedB: 310,
    tiers: [
      "slop",
      "fine",
      "hall",
      "emergent",
      "baseline",
      "emergent",
      "frontier",
    ] as const,
    mascotLine: "stage 3 (large)",
    lossFrom: 2.31,
    lossTo: 1.05,
    onCopy: async () => {},
  };
  it("renders the share text and the copy button, never answers", () => {
    const html = render(<ShareCard {...share} />);
    expect(html).toContain("HEBBEL #1  310B  ■ ▨ × ◆ □ ◆ ✚");
    expect(html).toContain("Copy");
    expect(html).toContain("never your answers");
  });
  it("ignores unsafe snapshot sources", () => {
    expect(
      render(<ShareCard {...share} snapshotSrc="javascript:alert(1)" />),
    ).not.toContain("<img");
    expect(safeImageSrc("data:image/svg+xml;base64,AAAA")).toBeNull();
    expect(safeImageSrc("data:image/png;base64,AAAA")).not.toBeNull();
    expect(
      render(<ShareCard {...share} snapshotSrc="https://example.com/s.png" />),
    ).not.toContain("<img");
    expect(safeImageSrc("blob:https://x.test/abc")).not.toBeNull();
    expect(safeImageSrc("blob:")).toBeNull();
    expect(safeImageSrc("http://example.com/s.png")).toBeNull();
    expect(
      render(<ShareCard {...share} snapshotSrc="data:image/png;base64,AAAA" />),
    ).toContain("<img");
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
    expect(html).toContain("Emergent. Plus 70 billion parameters.");
  });
  it("stays empty with no result", () => {
    expect(render(<ResultAnnouncer result={null} />)).toMatch(/><\/div>/);
  });
});

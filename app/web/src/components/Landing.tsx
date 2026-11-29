import { TIER_IDS } from "@hebbel/contracts";
import { CardGallery } from "./CardGallery";
import { ShareCard } from "./ShareCard";
import type { ShareInput } from "./share-text";

/**
 * The landing sections below the game (P1-72), in the order of the v8 and v7 demos:
 * hero, how it works, every card, the share card. The footer links stay in SiteCopy.astro.
 *
 * `Landing` is rendered to static HTML by Astro (no client directive): every word is
 * crawlable and no JavaScript ships for it. `LandingShare` is hydrated with client:visible
 * so the share card's Copy button works; Astro still renders its HTML on the server.
 * The copy is site text only: no answers, no day content, no player data.
 */

/** The hero pitch. The same text as the home page description in _pages.ts. */
export const LANDING_PITCH =
  "Hebbel is a daily trivia game about AI and software. Seven typed prompts a day, and the rarer your correct answer, the more your small neural network learns.";

export const LANDING_HERO_HEADING =
  "A neural network that trains on your answers";

/** How it works: three steps, one line each. */
export const LANDING_STEPS: readonly { label: string; line: string }[] = [
  {
    label: "Type an answer",
    line: "Seven typed prompts a day, each with a short timer.",
  },
  {
    label: "Watch the route",
    line: "Common answers are slop. Rare ones light wider routes through the network.",
  },
  {
    label: "Keep what it learns",
    line: "The rarer the answer, the more the network learns, and it keeps it for the next day.",
  },
];

export const LANDING_CARDS_HEADING = "Every card";
export const LANDING_CARDS_LEDE =
  "The seven result cards. The mascot reacts to each tier: dizzy on a hallucination, unimpressed on slop, pleased otherwise. Each card shows the weight the answer earned and how it moved the loss. The last card shows what happens when the timer runs out.";

export const LANDING_SHARE_HEADING = "The share card";
export const LANDING_SHARE_LEDE =
  "The strip and the text paste anywhere. It shows your tiers and model size, never your answers. The example below shows a finished epoch.";

/** Example data for the share preview: tiers and working numbers only, never answers. */
export const LANDING_SHARE_EXAMPLE: ShareInput = {
  epoch: 1,
  gainedB: 310,
  tiers: [
    "slop",
    "baseline",
    "fine",
    "hall",
    "emergent",
    "baseline",
    "frontier",
  ],
  mascotLine: "stage 3 (large)",
  lossFrom: 2.31,
  lossTo: 1.84,
};

/** Copies with the async clipboard. Rejects when the API is missing or the write fails. */
export async function copyText(
  text: string,
  clipboard?: Pick<Clipboard, "writeText">,
): Promise<void> {
  const c =
    clipboard ??
    (typeof navigator === "undefined" ? undefined : navigator.clipboard);
  if (!c?.writeText) throw new Error("clipboard unavailable");
  await c.writeText(text);
}

/** Hero, how it works and the card gallery. Static HTML: no client runtime. */
export default function Landing() {
  return (
    <div className="hb-landing">
      <header className="hb-landing-section hb-landing-hero">
        <p className="hb-landing-eyebrow">Hebbel</p>
        <h1>{LANDING_HERO_HEADING}</h1>
        <p className="hb-landing-lede">{LANDING_PITCH}</p>
      </header>
      <section className="hb-landing-section" aria-label="How it works">
        <h2>How it works</h2>
        <ol className="hb-landing-steps">
          {LANDING_STEPS.map((s) => (
            <li key={s.label}>
              <h3>{s.label}</h3>
              <p>{s.line}</p>
            </li>
          ))}
        </ol>
        <p className="hb-landing-more">
          <a href="/how-to-play/">Read the full guide.</a>
        </p>
      </section>
      <section
        className="hb-landing-section"
        aria-label={LANDING_CARDS_HEADING}
      >
        <h2>{LANDING_CARDS_HEADING}</h2>
        <p className="hb-landing-lede">{LANDING_CARDS_LEDE}</p>
        <CardGallery />
      </section>
    </div>
  );
}

/**
 * The share card section. Hydrated with client:visible so Copy works; the HTML is
 * still rendered on the server, so the text stays crawlable.
 */
export function LandingShare() {
  return (
    <div className="hb-landing">
      <section
        className="hb-landing-section"
        aria-label={LANDING_SHARE_HEADING}
      >
        <h2>{LANDING_SHARE_HEADING}</h2>
        <p className="hb-landing-lede">{LANDING_SHARE_LEDE}</p>
        <ShareCard
          {...LANDING_SHARE_EXAMPLE}
          onCopy={(text) => copyText(text)}
        />
      </section>
    </div>
  );
}

/** The seven card types the landing must show: the six tiers plus signal lost. */
export const LANDING_CARD_COUNT = TIER_IDS.length + 1;

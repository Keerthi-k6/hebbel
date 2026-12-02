import { TIER_IDS } from "@hebbel/contracts";
import { demoBasePath, withBasePath } from "../layouts/demo";
import {
  HOW_TO_PLAY_EXAMPLE,
  HOW_TO_PLAY_INTRO,
  HOW_TO_PLAY_STEPS,
} from "../layouts/site";
import { CardGallery } from "./CardGallery";

/**
 * The landing sections below the game (P1-80), the v9 page (D-065 item 5): the hero
 * lead-in, How to play with the two-routes example, and "What your signal can do".
 * The recap, Hall of Fame and FAQ sections follow in index.astro; the footer links
 * stay in SiteCopy.astro.
 *
 * `Landing` is rendered to static HTML by Astro (no client directive): every word is
 * crawlable and no JavaScript ships for it. The copy is site text only: no answers,
 * no day content, no player data. The how-to-play strings come from the shared
 * constants in layouts/site.ts (P1-75) — the same list the guide page renders, never
 * a second copy.
 */

/** The hero pitch. The same text as the home page description in _pages.ts. */
export const LANDING_PITCH =
  "Hebbel is a daily trivia game about AI and software. Seven typed prompts a day, and the rarer your correct answer, the more your small neural network learns.";

export const LANDING_HERO_HEADING =
  "A neural network that trains on your answers";

export const LANDING_HOW_HEADING = "How to play";

export const LANDING_CARDS_HEADING = "What your signal can do";

/** The gallery's lede, verbatim from the design page's outcome section. */
export const LANDING_CARDS_LEDE =
  "From a faint connection to a full-network reaction. Each tier has its own mascot expression and signal.";

/** The link to the full guide, base-path aware for the static demo build. */
export function guideHref(env: { PUBLIC_BASE_PATH?: unknown }): string {
  return withBasePath(demoBasePath(env), "/how-to-play/");
}

/** Hero, how to play and the card gallery. Static HTML: no client runtime. */
export default function Landing() {
  return (
    <div className="hb-landing">
      <header className="hb-landing-section hb-landing-hero">
        <p className="hb-landing-eyebrow">Hebbel</p>
        <h1>{LANDING_HERO_HEADING}</h1>
        <p className="hb-landing-lede">{LANDING_PITCH}</p>
      </header>
      <section
        className="hb-landing-section"
        id="how-it-works"
        aria-labelledby="hb-how-heading"
      >
        <h2 id="hb-how-heading">{LANDING_HOW_HEADING}</h2>
        <div className="hb-guide-layout">
          <div>
            <p className="hb-guide-intro">{HOW_TO_PLAY_INTRO}</p>
            <ol className="hb-landing-steps">
              {HOW_TO_PLAY_STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p className="hb-landing-more">
              <a href={guideHref(import.meta.env)}>Read the full guide.</a>
            </p>
          </div>
          <aside className="hb-example" aria-label={HOW_TO_PLAY_EXAMPLE.title}>
            <h3>{HOW_TO_PLAY_EXAMPLE.title}</h3>
            <p className="hb-example-prompt">
              <strong>{HOW_TO_PLAY_EXAMPLE.prompt}</strong>
            </p>
            {/* The rows stay one text node each: the built-site leak guard
                allowlists exactly these strings (D-071). */}
            <ul className="hb-example-rows">
              {HOW_TO_PLAY_EXAMPLE.rows.map((row) => (
                <li key={row}>{row}</li>
              ))}
            </ul>
            <p className="hb-example-small">{HOW_TO_PLAY_EXAMPLE.closing}</p>
          </aside>
        </div>
      </section>
      <section
        className="hb-landing-section"
        aria-labelledby="hb-cards-heading"
      >
        <h2 id="hb-cards-heading">{LANDING_CARDS_HEADING}</h2>
        <p className="hb-landing-lede">{LANDING_CARDS_LEDE}</p>
        <CardGallery />
      </section>
    </div>
  );
}

/** The seven card types the landing must show: the six tiers plus signal lost. */
export const LANDING_CARD_COUNT = TIER_IDS.length + 1;

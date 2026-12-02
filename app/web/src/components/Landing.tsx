import { TIER_IDS } from "@hebbel/contracts";
import { demoBasePath, withBasePath } from "../layouts/demo";
import { CardGallery } from "./CardGallery";

/**
 * The signal-tier guide, "What your signal can do" (P1-80, D-065 item 5). Since UI v2 stage 2
 * it lives on the How to play page with the rules, the two-routes example, the run recap
 * placeholder and the FAQ; the home page is one screen and holds none of it.
 *
 * `Landing` is rendered to static HTML by Astro (no client directive): every word is
 * crawlable and no JavaScript ships for it. The copy is site text only: no answers,
 * no day content, no player data.
 */

export const LANDING_CARDS_HEADING = "What your signal can do";

/** The gallery's lede, verbatim from the design page's outcome section. */
export const LANDING_CARDS_LEDE =
  "From a faint connection to a full-network reaction. Each tier has its own mascot expression and signal.";

/** The link to the full guide, base-path aware for the static demo build. */
export function guideHref(env: { PUBLIC_BASE_PATH?: unknown }): string {
  return withBasePath(demoBasePath(env), "/how-to-play/");
}

/** The card gallery under its heading. Static HTML: no client runtime. */
export default function Landing() {
  return (
    <div className="hb-landing">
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

/** The seven card types the guide must show: the six tiers plus signal lost. */
export const LANDING_CARD_COUNT = TIER_IDS.length + 1;

import { type Faq, HOW_TO_PLAY_FAQ } from "../layouts/site";

/**
 * The FAQ panel on the home page (P1-96, D-083): the eight how-to-play questions
 * as an expandable list, after the Hall of Fame, like the design page's #faq panel
 * (docs/demo/hebbel-v9-design.html). The questions come from the shared
 * HOW_TO_PLAY_FAQ constant (P1-75) — the same list the guide page and the JSON-LD
 * render from, never a second copy of the strings.
 *
 * Rendered to static HTML by Astro with no client directive: native
 * details/summary keeps every answer collapsed by default, opens it on tap or
 * click with no JavaScript, and keeps every word in the served markup for
 * crawlers and no-JavaScript visitors.
 */

export const FAQ_PANEL_HEADING = "FAQ";

/** The panel's anchor, as in the design page's menu link. */
export const FAQ_PANEL_HREF = "#faq";

/** The panel. `faq` defaults to the shared constant; tests pass a drifted list. */
export default function FaqPanel({
  faq = HOW_TO_PLAY_FAQ,
}: {
  faq?: readonly Faq[];
}) {
  return (
    <div className="hb-landing">
      <section
        className="hb-landing-section hb-faq"
        id={FAQ_PANEL_HREF.slice(1)}
        aria-labelledby="hb-faq-heading"
      >
        <h2 id="hb-faq-heading">{FAQ_PANEL_HEADING}</h2>
        {faq.map((f) => (
          <details key={f.question}>
            <summary>{f.question}</summary>
            <p>{f.answer}</p>
          </details>
        ))}
      </section>
    </div>
  );
}

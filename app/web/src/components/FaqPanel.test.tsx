import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HOW_TO_PLAY_FAQ } from "../layouts/site";
import FaqPanel, { FAQ_PANEL_HEADING, FAQ_PANEL_HREF } from "./FaqPanel";

const html = render(<FaqPanel />);

describe("FaqPanel static render (the served markup)", () => {
  it("carries the heading and the eight shared questions in order", () => {
    expect(html).toContain(FAQ_PANEL_HEADING);
    const summaries = [...html.matchAll(/<summary>(.*?)<\/summary>/g)].map(
      (m) => m[1],
    );
    expect(summaries).toEqual(HOW_TO_PLAY_FAQ.map((f) => f.question));
    expect(summaries).toHaveLength(8);
  });

  it("keeps every answer in the markup for crawlers", () => {
    for (const f of HOW_TO_PLAY_FAQ) {
      expect(html).toContain(f.answer);
    }
  });

  it("collapses every answer by default (failure path: an open detail would show)", () => {
    expect(html).not.toMatch(/<details[^>]*open/);
  });

  it("is the design page's anchor", () => {
    expect(FAQ_PANEL_HREF).toBe("#faq");
    expect(html).toContain(`id="${FAQ_PANEL_HREF.slice(1)}"`);
  });

  it("ends the panel on a question, so the last-question rule lands on a question (B-09)", () => {
    // The page bottom's css closes the list with .hb-faq details:last-of-type;
    // that rule only lands on a question if nothing but the heading and the
    // details elements sit inside the section.
    const section = /<section[^>]*id="faq"[^>]*>([\s\S]*?)<\/section>/.exec(
      html,
    )?.[1];
    expect(section).toBeTruthy();
    const tags = [...(section ?? "").matchAll(/<(h2|details)\b/g)].map(
      (m) => m[1],
    );
    expect(tags[0]).toBe("h2");
    expect(tags.length).toBe(9);
    expect(tags.slice(1).every((t) => t === "details")).toBe(true);
    expect((section ?? "").trimEnd().endsWith("</details>")).toBe(true);
    // Failure path: a trailing element after the last question would take the
    // closing rule's place and leave the real last question ruled off.
    const withTrailer = `${section ?? ""}<p class="hb-trailer">planted</p>`;
    expect(withTrailer.trimEnd().endsWith("</details>")).toBe(false);
  });

  it("renders from the shared constant: a drifted list changes the markup (failure path)", () => {
    const drifted = HOW_TO_PLAY_FAQ.map((f, i) =>
      i === 0 ? { ...f, answer: "drifted copy" } : f,
    );
    const driftedHtml = render(<FaqPanel faq={drifted} />);
    expect(driftedHtml).not.toBe(html);
    expect(driftedHtml).toContain("drifted copy");
    expect(html).not.toContain("drifted copy");
  });
});

describe("FaqPanel wiring", () => {
  const here = dirname(fileURLToPath(import.meta.url));

  it("renders from the shared constant, with no second copy of the strings", () => {
    const src = readFileSync(resolve(here, "./FaqPanel.tsx"), "utf8");
    expect(src).toContain("HOW_TO_PLAY_FAQ");
    for (const f of HOW_TO_PLAY_FAQ) {
      expect(src).not.toContain(f.question);
      expect(src).not.toContain(f.answer);
    }
  });

  it("sits at the end of How to play, not on home (UI v2 stage 2)", () => {
    const how = readFileSync(
      resolve(here, "../pages/how-to-play.astro"),
      "utf8",
    );
    const recap = how.indexOf("<LandingRecap");
    const faq = how.indexOf("<FaqPanel />");
    expect(recap).toBeGreaterThan(-1);
    expect(faq).toBeGreaterThan(recap);
    // Failure path: the home page carries no FAQ and no FAQPage data.
    const home = readFileSync(resolve(here, "../pages/index.astro"), "utf8");
    expect(home).not.toContain("FaqPanel");
    expect(home).not.toContain("faqLd");
  });
});

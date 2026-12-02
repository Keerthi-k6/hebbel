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

  it("sits after the Hall of Fame on the home page", () => {
    const src = readFileSync(resolve(here, "../pages/index.astro"), "utf8");
    const hof = src.indexOf("HallOfFame");
    const faq = src.indexOf("<FaqPanel />");
    expect(hof).toBeGreaterThan(-1);
    expect(faq).toBeGreaterThan(hof);
  });
});

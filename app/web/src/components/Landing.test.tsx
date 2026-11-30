import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TIER_IDS, TIERS } from "@hebbel/contracts";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  HOW_TO_PLAY_EXAMPLE,
  HOW_TO_PLAY_INTRO,
  HOW_TO_PLAY_STEPS,
} from "../layouts/site";
// The default binding must stay first in this statement: with it after the named ones,
// vitest's transform leaves the default import undefined.
import Landing, {
  guideHref,
  LANDING_CARD_COUNT,
  LANDING_CARDS_HEADING,
  LANDING_CARDS_LEDE,
  LANDING_HERO_HEADING,
  LANDING_HOW_HEADING,
  LANDING_PITCH,
} from "./Landing";
import LandingRecap from "./LandingRecap";

const here = dirname(fileURLToPath(import.meta.url));

/** Every answer string of the open fixture day: display names, ids and aliases. */
function fixtureAnswers(): string[] {
  const day = JSON.parse(
    readFileSync(
      new URL("../../../../content/fixtures/day-fixture.json", import.meta.url),
      "utf8",
    ),
  ) as {
    prompts: {
      answers: { id: string; display: string; aliases: string[] }[];
    }[];
  };
  return day.prompts.flatMap((p) =>
    p.answers.flatMap((a) => [a.display, a.id, ...a.aliases]),
  );
}

/** Word-boundary leak check, the same rule the built-site test uses. */
function findLeaks(text: string, answers: readonly string[]): string[] {
  return answers.filter((a) => {
    if (a.length < 3) return false;
    const escaped = a.replace(/[.*+?${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<!\\w)${escaped}(?!\\w)`, "i").test(text);
  });
}

/** The v9 sections in page order, each rendered the way Astro serves it. */
function pageHtml(): string {
  return [
    render(<Landing />),
    render(<LandingRecap />),
    // HallOfFame and FaqPanel are covered by their own files; the order check below
    // reads index.astro, the only place the section order exists.
  ].join("");
}

describe("Landing static render", () => {
  const html = render(<Landing />);

  it("has the hero heading and the one-paragraph pitch", () => {
    expect(html).toContain("<h1");
    expect(html).toContain(LANDING_HERO_HEADING);
    expect(html).toContain(LANDING_PITCH);
  });

  it("has How to play with the intro line and the three numbered steps", () => {
    expect(html).toContain(LANDING_HOW_HEADING);
    expect(html).toContain(HOW_TO_PLAY_INTRO);
    const items = [...html.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]);
    for (const step of HOW_TO_PLAY_STEPS) {
      expect(items).toContain(step);
    }
    expect(items.length).toBeGreaterThanOrEqual(HOW_TO_PLAY_STEPS.length);
  });

  it("has the two-routes example panel verbatim from the brief", () => {
    expect(html).toContain(HOW_TO_PLAY_EXAMPLE.title);
    expect(html).toContain(HOW_TO_PLAY_EXAMPLE.prompt);
    for (const row of HOW_TO_PLAY_EXAMPLE.rows) {
      expect(html).toContain(row);
    }
    expect(html).toContain("Pinecone — Slop — +5 pts");
    expect(html).toContain("Qdrant — Fine-tuned — +45 pts");
    expect(html).toContain(HOW_TO_PLAY_EXAMPLE.closing);
  });

  it("renders the seven card types with the real gallery under the v9 heading", () => {
    expect(html).toContain(LANDING_CARDS_HEADING);
    expect(html).toContain(LANDING_CARDS_LEDE);
    expect(html).toContain("hb-gallery");
    for (const id of TIER_IDS) expect(html).toContain(TIERS[id].name);
    expect(html).toContain("Signal lost");
    // Six tier cards plus the signal-lost card.
    expect(html.match(/data-tier=/g)).toHaveLength(LANDING_CARD_COUNT);
  });

  it("keeps the v9 section order: how to play, then the gallery", () => {
    expect(html.indexOf(LANDING_HOW_HEADING)).toBeLessThan(
      html.indexOf(LANDING_CARDS_HEADING),
    );
  });

  it("links the guide base-path aware", () => {
    expect(guideHref({})).toBe("/how-to-play/");
    expect(guideHref({ PUBLIC_BASE_PATH: "fly-through-demo" })).toBe(
      "/fly-through-demo/how-to-play/",
    );
    expect(html).toContain('href="/how-to-play/"');
  });

  it("keeps answers out of the landing copy (failure path: the check catches one)", () => {
    const answers = fixtureAnswers();
    expect(answers.length).toBeGreaterThan(5);
    // The example panel's two rows and closing line are the allowlisted exception
    // (D-071); everything else must be clean.
    const allowlisted = [
      ...HOW_TO_PLAY_EXAMPLE.rows,
      HOW_TO_PLAY_EXAMPLE.closing,
    ];
    const strip = (text: string) =>
      allowlisted.reduce((t, row) => t.replaceAll(row, ""), text);
    expect(findLeaks(strip(html), answers)).toEqual([]);
    // The check itself works: an answer planted in the copy is caught.
    expect(findLeaks(`<p>${answers[0]}</p>`, answers)).toContain(answers[0]);
  });
});

describe("the v9 page order", () => {
  it("serves the sections in order: how to play, signal, recap, hall of fame, faq", () => {
    const page = readFileSync(resolve(here, "../pages/index.astro"), "utf8");
    const marks = ["<Landing />", "<LandingRecap", "<HallOfFame", "<FaqPanel"];
    const at = marks.map((m) => page.indexOf(m));
    for (const i of at) expect(i).toBeGreaterThan(-1);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("every section's copy is server-rendered: only the game island is client-only (failure path)", () => {
    const page = readFileSync(resolve(here, "../pages/index.astro"), "utf8");
    const clientOnly = [...page.matchAll(/<(\w+)[^>]*client:only/g)].map(
      (m) => m[1],
    );
    expect(clientOnly).toEqual(["PlayIsland"]);
    // The hydrated sections still render their copy on the server.
    expect(render(<LandingRecap />)).toContain(
      "Finish a run to see your score",
    );
  });
});

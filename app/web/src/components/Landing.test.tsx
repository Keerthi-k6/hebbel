import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TIER_IDS, TIERS } from "@hebbel/contracts";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HOW_TO_PLAY_EXAMPLE, HOW_TO_PLAY_INTRO } from "../layouts/site";
// The default binding must stay first in this statement: with it after the named ones,
// vitest's transform leaves the default import undefined.
import Landing, {
  guideHref,
  LANDING_CARD_COUNT,
  LANDING_CARDS_HEADING,
  LANDING_CARDS_LEDE,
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

describe("Landing static render (the signal-tier guide)", () => {
  const html = render(<Landing />);

  it("renders the seven card types with the real gallery under the v9 heading", () => {
    expect(html).toContain(LANDING_CARDS_HEADING);
    expect(html).toContain(LANDING_CARDS_LEDE);
    expect(html).toContain("hb-gallery");
    for (const id of TIER_IDS) expect(html).toContain(TIERS[id].name);
    expect(html).toContain("Signal lost");
    // Six tier cards plus the signal-lost card.
    expect(html.match(/data-tier=/g)).toHaveLength(LANDING_CARD_COUNT);
  });

  it("no longer carries the hero or the rules: those moved with the home page (failure path)", () => {
    expect(html).not.toContain("<h1");
    expect(html).not.toContain("A neural network that trains on your answers");
    expect(html).not.toContain(HOW_TO_PLAY_INTRO);
    expect(html).not.toContain(HOW_TO_PLAY_EXAMPLE.title);
  });

  it("links the guide base-path aware", () => {
    expect(guideHref({})).toBe("/how-to-play/");
    expect(guideHref({ PUBLIC_BASE_PATH: "fly-through-demo" })).toBe(
      "/fly-through-demo/how-to-play/",
    );
  });

  it("keeps answers out of the guide copy (failure path: the check catches one)", () => {
    const answers = fixtureAnswers();
    expect(answers.length).toBeGreaterThan(5);
    expect(findLeaks(html, answers)).toEqual([]);
    // The check itself works: an answer planted in the copy is caught.
    expect(findLeaks(`<p>${answers[0]}</p>`, answers)).toContain(answers[0]);
  });
});

describe("the page split (UI v2 stage 2)", () => {
  const page = (name: string) =>
    readFileSync(resolve(here, `../pages/${name}`), "utf8");

  it("How to play serves the sections in order: rules, example, signal guide, recap, FAQ", () => {
    const how = page("how-to-play.astro");
    const marks = [
      "HOW_TO_PLAY_STEPS.map",
      "HOW_TO_PLAY_EXAMPLE.title",
      "<Landing />",
      "<LandingRecap",
      "<FaqPanel",
    ];
    const at = marks.map((m) => how.indexOf(m));
    for (const i of at) expect(i).toBeGreaterThan(-1);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("home holds none of the long sections, and the Hall of Fame is its own page (failure path)", () => {
    const home = page("index.astro");
    for (const gone of [
      "<Landing",
      "<LandingRecap",
      "<HallOfFame",
      "<FaqPanel",
      "faqLd",
      "<SiteCopy",
    ])
      expect(home, gone).not.toContain(gone);
    expect(page("hall-of-fame.astro")).toContain("<HallOfFame");
  });

  it("every section's copy is server-rendered: only the game island is client-only (failure path)", () => {
    const home = page("index.astro");
    const clientOnly = [...home.matchAll(/<(\w+)[^>]*client:only/g)].map(
      (m) => m[1],
    );
    expect(clientOnly).toEqual(["PlayIsland"]);
    expect(render(<LandingRecap />)).toContain(
      "Finish a run to see your score",
    );
  });
});

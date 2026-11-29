import { readFileSync } from "node:fs";
import { TIER_IDS, TIERS } from "@hebbel/contracts";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
// The default binding must stay first in this statement: with it after the named ones,
// vitest's transform leaves the default import undefined.
import Landing, {
  copyText,
  LANDING_CARD_COUNT,
  LANDING_CARDS_HEADING,
  LANDING_HERO_HEADING,
  LANDING_PITCH,
  LANDING_SHARE_EXAMPLE,
  LANDING_SHARE_HEADING,
  LANDING_STEPS,
  LandingShare,
} from "./Landing";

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

describe("Landing static render", () => {
  const html = render(<Landing />);

  it("has the hero heading and the one-paragraph pitch", () => {
    expect(html).toContain("<h1");
    expect(html).toContain(LANDING_HERO_HEADING);
    expect(html).toContain(LANDING_PITCH);
  });

  it("has how it works with three steps, one line each", () => {
    expect(html).toContain("How it works");
    for (const s of LANDING_STEPS) {
      expect(html).toContain(s.label);
      expect(html).toContain(s.line);
    }
    expect(html).toContain("/how-to-play/");
  });

  it("renders the seven card types with the real gallery", () => {
    expect(html).toContain(LANDING_CARDS_HEADING);
    expect(html).toContain("hb-gallery");
    for (const id of TIER_IDS) expect(html).toContain(TIERS[id].name);
    expect(html).toContain("Signal lost");
    // Six tier cards plus the signal-lost card.
    expect(html.match(/data-tier=/g)).toHaveLength(LANDING_CARD_COUNT);
  });

  it("keeps answers out of the landing copy (failure path: the check catches one)", () => {
    const answers = fixtureAnswers();
    expect(answers.length).toBeGreaterThan(5);
    expect(findLeaks(html, answers)).toEqual([]);
    expect(findLeaks(render(<LandingShare />), answers)).toEqual([]);
    // The check itself works: an answer planted in the copy is caught.
    expect(findLeaks(`<p>${answers[0]}</p>`, answers)).toContain(answers[0]);
  });
});

describe("LandingShare static render", () => {
  const html = render(<LandingShare />);

  it("has the share heading, the real share card and the example text", () => {
    expect(html).toContain(LANDING_SHARE_HEADING);
    expect(html).toContain("never your answers");
    expect(html).toContain("hb-share");
    expect(html).toContain("HEBBEL · 355 / 700");
    expect(html).toContain("Pixel charge · 51%");
    expect(html).toContain("Copy result");
  });

  it("shows every tier of the example and no player data", () => {
    for (const t of LANDING_SHARE_EXAMPLE.tiers) {
      if (t) expect(html).toContain(TIERS[t].name);
    }
    expect(html).not.toContain("stage 4");
  });
});

describe("copyText", () => {
  it("writes through the clipboard and rejects without one (failure path)", async () => {
    const ok = {
      writeText: async () => undefined,
    } satisfies Pick<Clipboard, "writeText">;
    await expect(copyText("x", ok)).resolves.toBeUndefined();
    const fails = {
      writeText: async () => {
        throw new Error("denied");
      },
    } satisfies Pick<Clipboard, "writeText">;
    await expect(copyText("x", fails)).rejects.toThrow("denied");
    await expect(copyText("x", undefined)).rejects.toThrow(
      "clipboard unavailable",
    );
  });
});

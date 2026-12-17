import { readFileSync } from "node:fs";
import { PLAYER_STATE_KEY } from "@hebbel/contracts";
import { createMemoryStorage } from "@hebbel/game-core";
import { renderToStaticMarkup as render } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import ArchiveAnswers, {
  AnswersFrame,
  AnswersView,
  explanationQuotesAnswer,
  hasPlayedDay,
  isHttpUrl,
} from "./ArchiveAnswers";
import { UNPLAYED_LINE } from "./SavedAnswers";

const ANSWERS = [
  {
    display: "Zstandard",
    estShare: 0.31,
    gem: false,
    sourceUrl: "https://facebook.github.io/zstd/",
  },
  { display: "Brotli", estShare: 0.0449, gem: true },
  {
    display: "Snappy",
    estShare: 0.1,
    gem: false,
    sourceUrl: "javascript:alert(1)",
  },
];

const state = (history: unknown[]) => ({
  version: 1,
  sessionId: "11111111-1111-4111-8111-111111111111",
  createdAt: "2026-12-01T12:00:00.000Z",
  history,
  totals: { pointsAllTime: 0, epochs: history.length, stage: 0 },
  streak: { current: 1, best: 1, lastDayId: "2026-12-01" },
  settings: {
    renderer: "auto",
    fastMode: false,
    reduceEffects: false,
    waitForContinue: false,
    sound: false,
  },
});
const played = (dayId: string) => ({
  dayId,
  tiers: Array(7).fill("fine"),
  timedOut: Array(7).fill(false),
  points: 200,
});
const stored = (history: unknown[]) =>
  createMemoryStorage({ [PLAYER_STATE_KEY]: JSON.stringify(state(history)) });

afterEach(() => vi.unstubAllGlobals());

describe("hasPlayedDay (the one played check)", () => {
  it("is true only for a day with a finished run on this device", () => {
    const storage = stored([played("2026-12-09")]);
    expect(hasPlayedDay(storage, "2026-12-09")).toBe(true);
    expect(hasPlayedDay(storage, "2026-12-08")).toBe(false);
  });

  it("is false for an empty, missing or corrupt state and never throws (failure path)", () => {
    expect(hasPlayedDay(createMemoryStorage({}), "2026-12-09")).toBe(false);
    expect(
      hasPlayedDay(
        createMemoryStorage({ [PLAYER_STATE_KEY]: "{not json" }),
        "2026-12-09",
      ),
    ).toBe(false);
    expect(hasPlayedDay(stored([{ dayId: "2026-12-09" }]), "2026-12-09")).toBe(
      false,
    );
  });
});

describe("AnswersView (the reveal decision)", () => {
  it("reveals the list on a played device, with the page's old markup", () => {
    const out = render(<AnswersView played answers={ANSWERS} />);
    expect(out).toContain('<ol class="hb-answers">');
    expect(out).toContain("Zstandard, about 31% of players (estimate)");
    expect(out).toContain("Brotli (rare gem), about 4% of players (estimate)");
    expect(out).toContain(
      '<a href="https://facebook.github.io/zstd/" rel="noopener noreferrer">Source</a>',
    );
  });

  it("renders no answer text, gem note, share line or link on an unplayed device (failure path)", () => {
    const out = render(
      <AnswersView played={false} answers={ANSWERS} explanation="Zstandard." />,
    );
    expect(out).toBe("");
    for (const leak of [
      "Zstandard",
      "Brotli",
      "rare gem",
      "of players",
      "Source",
      "href",
    ]) {
      expect(out).not.toContain(leak);
    }
  });

  it("never renders an unsafe link (failure path)", () => {
    const out = render(<AnswersFrame answers={ANSWERS} />);
    expect(out).toContain("Snappy, about 10% of players (estimate)");
    expect(out).not.toContain("javascript:");
  });

  it("renders every string as text, never as HTML (failure path)", () => {
    const out = render(
      <AnswersFrame
        answers={[
          {
            display: "<img src=x onerror=alert(1)>",
            estShare: 0.5,
            gem: false,
          },
        ]}
        explanation="<b>why</b>"
      />,
    );
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<b>");
    expect(out).toContain("&lt;img");
  });

  it("carries a gated explanation with the list", () => {
    const out = render(
      <AnswersView
        played
        answers={ANSWERS}
        explanation="Popular choices include Zstandard."
      />,
    );
    expect(out).toContain(
      '<p class="hb-answers-why">Popular choices include Zstandard.</p>',
    );
  });
});

describe("ArchiveAnswers (the island)", () => {
  it("renders nothing in the served HTML, with answers in the props (nothing before hydration)", () => {
    expect(
      render(<ArchiveAnswers dayId="2026-12-09" answers={ANSWERS} />),
    ).toBe("");
  });

  it("makes no network call and never writes player state", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const storage = stored([played("2026-12-09")]);
    const setItem = vi.spyOn(storage, "setItem");
    const removeItem = vi.spyOn(storage, "removeItem");
    expect(hasPlayedDay(storage, "2026-12-09")).toBe(true);
    render(<ArchiveAnswers dayId="2026-12-09" answers={ANSWERS} />);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  });

  it("keeps the calm line out of the answer islands (it lives in SavedAnswers, once)", () => {
    expect(
      render(<AnswersView played={false} answers={ANSWERS} />),
    ).not.toContain(UNPLAYED_LINE);
  });
});

describe("isHttpUrl", () => {
  it("accepts http and https only", () => {
    expect(isHttpUrl("https://example.com/")).toBe(true);
    expect(isHttpUrl("http://example.com/")).toBe(true);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("data:text/html,x")).toBe(false);
    expect(isHttpUrl("not a url")).toBe(false);
    expect(isHttpUrl(undefined)).toBe(false);
  });
});

describe("explanationQuotesAnswer", () => {
  const answers = [{ display: "Nginx" }, { display: "C++" }, { display: "Go" }];

  it("flags an explanation that names an answer, ignoring case", () => {
    expect(
      explanationQuotesAnswer(
        "Popular choices include nginx and others.",
        answers,
      ),
    ).toBe(true);
    expect(explanationQuotesAnswer("Written in c++ mostly.", answers)).toBe(
      true,
    );
  });

  it("leaves generic prose alone (failure path: no false gate on word parts)", () => {
    expect(
      explanationQuotesAnswer("Proxies sit in front of servers.", answers),
    ).toBe(false);
    expect(explanationQuotesAnswer("A good gopher tool.", answers)).toBe(false);
    expect(explanationQuotesAnswer(undefined, answers)).toBe(false);
    expect(explanationQuotesAnswer("Nginx", [{ display: "" }])).toBe(false);
  });
});

describe("the archive day page (source)", () => {
  const page = readFileSync(
    new URL("../pages/archive/[day].astro", import.meta.url),
    "utf8",
  );

  it("renders no static answer list: the list markup lives only in the island", () => {
    expect(page).not.toContain('hb-answers"');
    expect(page).not.toContain("<ol");
    expect(page).not.toContain("a.display");
    expect(page).not.toContain("estShare");
  });

  it("keeps the prompt headings and explanations static", () => {
    expect(page).toContain("<h2>{p.position}. {p.text}</h2>");
    expect(page).toMatch(
      /p\.explanation && !gated \? <p class="hb-answers-why">/,
    );
  });

  it("mounts the answers island once per prompt with client:visible and that prompt's answers as props", () => {
    expect(page.match(/<ArchiveAnswers/g)).toHaveLength(1);
    expect(page).toMatch(/<ArchiveAnswers\s+client:visible/);
    expect(page).toContain("answers={answers}");
    expect(page).toContain("dayId={day.dayId}");
    expect(page.indexOf("<ArchiveAnswers")).toBeGreaterThan(
      page.indexOf("<h2>{p.position}"),
    );
  });

  it("checks every source link with safeSourceUrl before it reaches the island", () => {
    expect(page).toContain("safeSourceUrl(sourceUrl)");
  });

  it("no longer promises answers to every visitor in the meta description", () => {
    const line = page
      .split("\n")
      .find((l) => l.startsWith("const description"));
    expect(line).toBeDefined();
    expect(line).not.toMatch(/top answers|rare gems|sources/);
    expect(line).toContain("prompts");
  });

  it("keeps the title as it was", () => {
    expect(page).toContain(
      "const title = `Hebbel #${day.number} answers, ${day.dayId}`;",
    );
  });
});

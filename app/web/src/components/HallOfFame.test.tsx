import { PLAYER_STATE_KEY } from "@hebbel/contracts";
import { createMemoryStorage } from "@hebbel/game-core";
import { renderToStaticMarkup as render } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HALL_OF_FAME_HREF } from "../play/ShareSection";
import HallOfFame, {
  HALL_OF_FAME_BOARD_UNAVAILABLE,
  HALL_OF_FAME_COLUMNS,
  HALL_OF_FAME_HEADING,
  HALL_OF_FAME_LEDE,
  HALL_OF_FAME_NO_RUN,
  HALL_OF_FAME_PENDING,
  HALL_OF_FAME_PERSONAL_LABEL,
  personalBestLine,
  readPersonalBestLine,
} from "./HallOfFame";

/** A stored finished day, the same shape the player-state contract keeps. */
const day = (dayId: string, points: number) => ({
  dayId,
  tiers: ["fine", "fine", "fine", "fine", "fine", "fine", "fine"] as const,
  timedOut: [false, false, false, false, false, false, false] as const,
  points,
});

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

const stored = (history: unknown[]) =>
  createMemoryStorage({ [PLAYER_STATE_KEY]: JSON.stringify(state(history)) });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("HallOfFame static render (the served markup)", () => {
  const html = render(<HallOfFame />);

  it("carries the section's static copy", () => {
    expect(html).toContain(HALL_OF_FAME_HEADING);
    expect(html).toContain(HALL_OF_FAME_LEDE);
    for (const c of HALL_OF_FAME_COLUMNS) expect(html).toContain(c);
    expect(html).toContain(HALL_OF_FAME_PERSONAL_LABEL);
  });

  it("carries the exact unavailable row string", () => {
    expect(html).toContain(HALL_OF_FAME_BOARD_UNAVAILABLE);
    // B-19, the B-05 class: the live site is not a preview, so the row says what is
    // true — the rankings are not available yet.
    expect(html).toContain("Public rankings are not available yet.");
    expect(html).not.toContain("in this preview");
  });

  it("carries no value before hydration: no score and no empty-state line", () => {
    expect(html).toContain(HALL_OF_FAME_PENDING);
    expect(html).not.toContain("/ 700");
    expect(html).not.toContain(HALL_OF_FAME_NO_RUN);
  });

  it("is the anchor the recap link and the siteBar link point at", () => {
    expect(HALL_OF_FAME_HREF).toBe("#hall-of-fame");
    expect(html).toContain(`id="${HALL_OF_FAME_HREF.slice(1)}"`);
  });

  it("makes no network call (failure path: a stubbed fetch would record it)", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<HallOfFame />);
    readPersonalBestLine(createMemoryStorage());
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("personalBestLine", () => {
  it("shows the score over the run maximum", () => {
    expect(personalBestLine(355)).toBe("355 / 700");
  });
  it("shows a full run as 700 / 700", () => {
    expect(personalBestLine(700)).toBe("700 / 700");
  });
  it("a zero run is still a run", () => {
    expect(personalBestLine(0)).toBe("0 / 700");
    expect(personalBestLine(0)).not.toBe(HALL_OF_FAME_NO_RUN);
  });
  it("invites a first run when nothing is recorded (failure path)", () => {
    expect(personalBestLine(null)).toBe(HALL_OF_FAME_NO_RUN);
    expect(personalBestLine(null)).not.toContain("/ 700");
  });
});

describe("readPersonalBestLine", () => {
  it("derives the maximum day score from the stored history", () => {
    expect(readPersonalBestLine(stored([day("2026-11-30", 120)]))).toBe(
      "120 / 700",
    );
    expect(
      readPersonalBestLine(
        stored([day("2026-11-30", 315), day("2026-12-01", 700)]),
      ),
    ).toBe("700 / 700");
  });
  it("a zero run reads as a run", () => {
    expect(readPersonalBestLine(stored([day("2026-12-01", 0)]))).toBe(
      "0 / 700",
    );
  });
  it("a missing state reads as no run and never throws (failure path)", () => {
    expect(readPersonalBestLine(createMemoryStorage())).toBe(
      HALL_OF_FAME_NO_RUN,
    );
  });
  it("a corrupt state reads as no run and never throws (failure path)", () => {
    for (const bad of ["{not json", "[]", "null", "42"]) {
      const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: bad });
      expect(readPersonalBestLine(storage)).toBe(HALL_OF_FAME_NO_RUN);
    }
  });
});

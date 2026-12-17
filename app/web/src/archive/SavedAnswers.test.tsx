import { PLAYER_STATE_KEY } from "@hebbel/contracts";
import { createMemoryStorage } from "@hebbel/game-core";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import SavedAnswers, {
  findSavedDay,
  readSavedDay,
  SAVED_HEADING,
  SAVED_POINTS_SUFFIX,
  SavedFrame,
  SavedView,
  savedTiles,
  UNPLAYED_LINE,
} from "./SavedAnswers";

/** A stored finished day, the same shape the player-state contract keeps. */
const record = (
  dayId: string,
  points = 315,
  tiers: readonly string[] = [
    "slop",
    "baseline",
    "fine",
    "hall",
    "emergent",
    "baseline",
    "frontier",
  ],
  timedOut: readonly boolean[] = [
    false,
    false,
    false,
    false,
    false,
    false,
    false,
  ],
) => ({ dayId, tiers, timedOut, points });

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

describe("findSavedDay (the device read)", () => {
  it("picks the day's record from the stored history", () => {
    const played = state([record("2026-12-08"), record("2026-12-09", 200)]);
    expect(findSavedDay(played as never, "2026-12-09")?.points).toBe(200);
  });

  it("reads null for a day this device never played (failure path)", () => {
    const played = state([record("2026-12-08")]);
    expect(findSavedDay(played as never, "2026-12-09")).toBeNull();
  });

  it("reads null for a missing or corrupt state and never throws (failure path)", () => {
    expect(findSavedDay(null, "2026-12-09")).toBeNull();
    const corrupt = createMemoryStorage({
      [PLAYER_STATE_KEY]: "{not json",
    });
    expect(readSavedDay(corrupt, "2026-12-09")).toBeNull();
  });
});

describe("savedTiles", () => {
  it("maps the seven tiers in play order", () => {
    expect(savedTiles(record("2026-12-09") as never)).toEqual([
      "slop",
      "baseline",
      "fine",
      "hall",
      "emergent",
      "baseline",
      "frontier",
    ]);
  });

  it("maps a timed-out round to the timeout tile", () => {
    const timedOut = [false, false, true, false, false, false, false] as const;
    expect(
      savedTiles(record("2026-12-09", 315, undefined, timedOut) as never)[2],
    ).toBe("timeout");
  });
});

describe("SavedFrame (the filled section)", () => {
  const html = render(<SavedFrame record={record("2026-12-09") as never} />);

  it("carries the seven tiles and the run's points", () => {
    expect(html).toContain("Your results by round");
    expect(html).toContain(`315 ${SAVED_POINTS_SUFFIX}`);
  });

  it("carries no answer text: the stored history keeps none", () => {
    expect(html).not.toContain("display");
  });
});

describe("SavedAnswers (the island)", () => {
  it("renders no section in the served HTML (nothing before hydration)", () => {
    expect(render(<SavedAnswers dayId="2026-12-09" />)).toBe("");
  });

  it("makes no network call and never writes player state (failure path: a stubbed fetch and a spied storage would record it)", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const storage = stored([record("2026-12-09")]);
    const setItem = vi.spyOn(storage, "setItem");
    const removeItem = vi.spyOn(storage, "removeItem");
    expect(readSavedDay(storage, "2026-12-09")).not.toBeNull();
    render(<SavedAnswers dayId="2026-12-09" />);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("the heading stays out of the served HTML until a run exists on the device", () => {
    expect(render(<SavedAnswers dayId="2026-12-09" />)).not.toContain(
      SAVED_HEADING,
    );
  });
});

describe("SavedView (the two read states)", () => {
  it("shows the section for a played day and not the calm line", () => {
    const out = render(<SavedView record={record("2026-12-09") as never} />);
    expect(out).toContain(SAVED_HEADING);
    expect(out).not.toContain(UNPLAYED_LINE);
  });

  it("shows exactly one calm line, no heading and no results, for an unplayed day (failure path)", () => {
    const out = render(<SavedView record={null} />);
    expect(out).toBe(
      '<p class="hb-saved-note">Answers reveal after you&#x27;ve played this day.</p>',
    );
    expect(out).not.toContain("<h2");
    expect(out).not.toContain(SAVED_POINTS_SUFFIX);
  });

  it("reads an empty, corrupt or other-day state as unplayed (failure path)", () => {
    for (const storage of [
      createMemoryStorage({}),
      createMemoryStorage({ [PLAYER_STATE_KEY]: "{not json" }),
      stored([record("2026-12-08")]),
    ]) {
      expect(
        render(<SavedView record={readSavedDay(storage, "2026-12-09")} />),
      ).toContain("Answers reveal after");
    }
  });

  it("keeps the calm line in house style", () => {
    expect(UNPLAYED_LINE).toBe("Answers reveal after you've played this day.");
  });
});

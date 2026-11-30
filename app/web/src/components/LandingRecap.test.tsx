import { PLAYER_STATE_KEY } from "@hebbel/contracts";
import { createMemoryStorage } from "@hebbel/game-core";
import { renderToStaticMarkup as render } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import LandingRecap, {
  lastRun,
  RECAP_CHARGE_PREFIX,
  RECAP_EMPTY,
  RECAP_HEADING,
  RECAP_RUN_LABEL,
  RECAP_SIGNAL_LABEL,
  RecapFrame,
  readLastRun,
} from "./LandingRecap";

/** A stored finished day, the same shape the player-state contract keeps. */
const day = (
  dayId: string,
  points: number,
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
) => ({
  dayId,
  tiers,
  timedOut,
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

describe("readLastRun", () => {
  it("reads the last finished run: score, charge and the seven tiles", () => {
    const run = readLastRun(
      stored([day("2026-11-30", 120), day("2026-12-01", 355)]),
    );
    expect(run).not.toBeNull();
    expect(run?.score).toBe(355);
    expect(run?.charge).toBe(51);
    expect(run?.tiles).toEqual([
      "slop",
      "baseline",
      "fine",
      "hall",
      "emergent",
      "baseline",
      "frontier",
    ]);
  });
  it("marks a timed-out round as signal lost", () => {
    const run = readLastRun(
      stored([
        day(
          "2026-12-01",
          65,
          ["slop", "slop", "slop", "slop", "slop", "slop", "slop"],
          [false, false, false, true, false, false, false],
        ),
      ]),
    );
    expect(run?.tiles[3]).toBe("timeout");
    expect(run?.tiles[2]).toBe("slop");
  });
  it("a zero run is still a run", () => {
    expect(readLastRun(stored([day("2026-12-01", 0)]))?.score).toBe(0);
  });
  it("a missing state reads as no run and never throws (failure path)", () => {
    expect(lastRun(undefined)).toBeNull();
    expect(readLastRun(createMemoryStorage())).toBeNull();
  });
  it("a corrupt state reads as no run and never throws (failure path)", () => {
    for (const bad of ["{not json", "[]", "null", "42", '{"version":2}']) {
      const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: bad });
      expect(readLastRun(storage)).toBeNull();
    }
  });
});

describe("LandingRecap static render (the served markup)", () => {
  const html = render(<LandingRecap />);

  it("carries the heading and the empty state, crawlable", () => {
    expect(html).toContain(RECAP_HEADING);
    expect(html).toContain(RECAP_EMPTY);
    expect(html).toContain('id="recap"');
  });

  it("carries no run data before hydration: no score, no label (failure path: a planted one fails)", () => {
    expect(html).not.toContain(RECAP_RUN_LABEL);
    expect(html).not.toContain("/ 700");
    expect(html).not.toContain(RECAP_SIGNAL_LABEL);
    expect(render(<LandingRecap />)).toBe(html);
  });

  it("makes no network call (failure path: a stubbed fetch would record it)", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<LandingRecap />);
    readLastRun(createMemoryStorage());
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("RecapFrame static render (the hydrated state)", () => {
  const run = readLastRun(stored([day("2026-12-01", 355)]));
  const html = run ? render(<RecapFrame run={run} />) : "";

  it("shows the run label, the score over 700 and the charge line", () => {
    expect(html).toContain(RECAP_RUN_LABEL);
    expect(html).toContain("355");
    expect(html).toContain("/ 700");
    expect(html).toContain(`${RECAP_CHARGE_PREFIX} · 51%`);
    expect(html).toContain(RECAP_SIGNAL_LABEL);
  });

  it("shows the seven tiles with the tiers of the run", () => {
    expect(html.match(/hb-sq/g)?.length).toBe(7);
    expect(html).toContain("Slop");
    expect(html).toContain("Frontier");
    expect(html).toContain("Round 7 · Frontier · 100 pts");
  });

  it("keeps the answers out: the frame has no answer text anywhere", () => {
    // The stored record holds tiers and points only; the frame renders nothing else.
    expect(html).not.toContain("View answers");
    expect(html).toContain("Results by round");
  });
});

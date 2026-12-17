import { readFileSync } from "node:fs";
import { PLAYER_STATE_KEY, type StatsResponse } from "@hebbel/contracts";
import { createMemoryStorage } from "@hebbel/game-core";
import { renderToStaticMarkup as render } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../game/api/errors";
import DayStats, {
  ArchiveDayStats,
  barHeights,
  barLabel,
  bucketTier,
  DayStatsView,
  errorLine,
  LOADING_LINE,
  NOBODY_LINE,
  ownBucketIndex,
  percentileLine,
  playersLine,
  type StatsLoader,
  type StatsState,
  shareLine,
  startStatsLoad,
} from "./DayStats";

const BUCKETS = [
  { minPoints: 0, maxPoints: 99, count: 3 },
  { minPoints: 300, maxPoints: 399, count: 12 },
  { minPoints: 400, maxPoints: 499, count: 6 },
];
const open = (over: Record<string, unknown> = {}): StatsResponse =>
  ({
    dayId: "2026-12-01",
    dayClosed: false,
    players: 21,
    estimated: false,
    distribution: BUCKETS,
    percentile: 62.4,
    ...over,
  }) as StatsResponse;
const closed = (over: Record<string, unknown> = {}): StatsResponse =>
  ({
    ...open(),
    dayClosed: true,
    mostCommon: {
      p1: [
        { display: "Python", pct: 31 },
        { display: "Rust", pct: 12 },
      ],
      p2: [],
      p3: [{ display: "<img src=x onerror=alert(1)>", pct: 9 }],
    },
    ...over,
  }) as StatsResponse;
const ready = (data: StatsResponse): StatsState => ({ kind: "ready", data });

describe("copy helpers", () => {
  it("reads one player as 1 player and labels estimates", () => {
    expect(playersLine(1, false, false)).toBe("1 player trained today");
    expect(playersLine(21, true, false)).toBe(
      "21 players trained today (estimate)",
    );
    expect(playersLine(21, false, true)).toBe("21 players trained on this day");
  });

  it("says matched or beat, never beat alone, and has no line for null", () => {
    expect(percentileLine(62.4, false, false)).toBe(
      "You matched or beat 62% of the network today.",
    );
    expect(percentileLine(62.4, true, true)).toBe(
      "You matched or beat 62% of the network on this day (estimate).",
    );
    expect(percentileLine(null, false, false)).toBeNull();
    expect(percentileLine(0, false, false)).toBe(
      "You matched or beat 0% of the network today.",
    );
  });

  it("words the closed error differently", () => {
    expect(errorLine(false)).toBe("Couldn't load today's stats.");
    expect(errorLine(true)).toBe("Couldn't load this day's stats.");
    expect(shareLine(31.4)).toBe("about 31% of players (estimate)");
  });
});

describe("bucketTier (the tier colour mapping)", () => {
  const b = (minPoints: number, maxPoints: number) => ({
    minPoints,
    maxPoints,
    count: 1,
  });
  it("picks the tier whose points sit inside the per-round average range", () => {
    expect(bucketTier(b(100, 199))).toBe("baseline");
    expect(bucketTier(b(300, 399))).toBe("fine");
    expect(bucketTier(b(400, 499))).toBe("emergent");
    expect(bucketTier(b(700, 700))).toBe("frontier");
  });
  it("takes the highest tier when several fit", () => {
    expect(bucketTier(b(0, 99))).toBe("slop");
  });
  it("is neutral (null) where no tier fits", () => {
    expect(bucketTier(b(200, 299))).toBeNull();
    expect(bucketTier(b(500, 599))).toBeNull();
    expect(bucketTier(b(600, 699))).toBeNull();
  });
});

describe("distribution helpers", () => {
  it("scales bars to the largest count", () => {
    expect(barHeights(BUCKETS)).toEqual([25, 100, 50]);
  });
  it("gives no bars for an empty or all-zero distribution (failure path)", () => {
    expect(barHeights([])).toEqual([]);
    expect(barHeights([{ minPoints: 0, maxPoints: 99, count: 0 }])).toEqual([]);
  });
  it("finds the player's bucket, or -1", () => {
    expect(ownBucketIndex(BUCKETS, 315)).toBe(1);
    expect(ownBucketIndex(BUCKETS, 200)).toBe(-1);
    expect(ownBucketIndex(BUCKETS, null)).toBe(-1);
    expect(ownBucketIndex(BUCKETS, undefined)).toBe(-1);
  });
  it("labels a bar for assistive tech", () => {
    expect(barLabel(BUCKETS[1] as never)).toBe("300 to 399 points: 12 players");
    expect(barLabel({ minPoints: 0, maxPoints: 99, count: 1 }, true)).toBe(
      "0 to 99 points: 1 player, your bucket",
    );
  });
});

describe("DayStatsView, open day", () => {
  const html = render(<DayStatsView state={ready(open())} points={315} />);

  it("shows players, the distribution and the percentile", () => {
    expect(html).toContain("21 players trained today");
    expect(html).toContain('aria-label="Score distribution"');
    expect(html).toContain("You matched or beat 62% of the network today.");
  });

  it("gives each bar an accessible label and scales heights", () => {
    expect(html).toContain('aria-label="300 to 399 points: 12 players');
    expect(html).toContain("height:100%");
    expect(html).toContain("height:25%");
  });

  it("marks the player's bucket in text, not only colour", () => {
    expect(html).toContain(
      'aria-label="300 to 399 points: 12 players, your bucket"',
    );
    expect(html).toContain('data-yours="true"');
    expect(html).toContain(">You<");
  });

  it("never shows a most-common section, even given a mostCommon key (failure path)", () => {
    const hostile = open({
      mostCommon: { p1: [{ display: "Leak", pct: 50 }] },
    });
    const out = render(<DayStatsView state={ready(hostile)} />);
    expect(out).not.toContain("Most common");
    expect(out).not.toContain("Leak");
  });

  it("carries no estimate label when estimated is false", () => {
    expect(html).not.toContain("(estimate)");
  });

  it("labels estimates exactly when estimated is true", () => {
    const out = render(
      <DayStatsView state={ready(open({ estimated: true }))} />,
    );
    expect(out).toContain("21 players trained today (estimate)");
    expect(out).toContain("network today (estimate).");
  });

  it("shows no percentile line and no bucket mark for a null percentile", () => {
    const out = render(
      <DayStatsView state={ready(open({ percentile: null }))} points={315} />,
    );
    expect(out).not.toContain("matched or beat");
    expect(out).not.toContain("hb-stats-big");
    expect(out).not.toContain("data-yours");
    expect(out).toContain("21 players trained today");
  });

  it("marks no bucket when the points are unknown", () => {
    const out = render(<DayStatsView state={ready(open())} />);
    expect(out).not.toContain("data-yours");
  });

  it("reduces to one line with zero players", () => {
    const out = render(
      <DayStatsView
        state={ready(open({ players: 0, distribution: [], percentile: null }))}
      />,
    );
    expect(out).toContain(NOBODY_LINE);
    expect(out).not.toContain("trained");
    expect(out).not.toContain("hb-stats-bars");
  });

  it("draws no bars for an all-zero distribution", () => {
    const out = render(
      <DayStatsView
        state={ready(
          open({ distribution: [{ minPoints: 0, maxPoints: 99, count: 0 }] }),
        )}
      />,
    );
    expect(out).not.toContain("hb-stats-bars");
  });
});

describe("DayStatsView, closed day", () => {
  const html = render(<DayStatsView state={ready(closed())} />);

  it("switches the copy to this day and adds the most common answers", () => {
    expect(html).toContain("21 players trained on this day");
    expect(html).toContain("Most common answers");
    expect(html).toContain("Prompt 1");
    expect(html).toContain("Python, about 31% of players (estimate)");
    expect(html).toContain("Rust, about 12% of players (estimate)");
  });

  it("shows nothing for a prompt with no entries", () => {
    expect(html).not.toContain("Prompt 2");
    expect(html).toContain("Prompt 3");
  });

  it("renders a hostile display as text, never as markup (failure path)", () => {
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("shows at most three rows per prompt", () => {
    const many = closed({
      mostCommon: {
        p1: [1, 2, 3, 4].map((n) => ({ display: `A${n}`, pct: n })),
      },
    });
    const out = render(<DayStatsView state={ready(many)} />);
    expect(out).toContain("A3");
    expect(out).not.toContain("A4");
  });

  it("omits the section when no prompt has entries", () => {
    const out = render(
      <DayStatsView state={ready(closed({ mostCommon: { p1: [] } }))} />,
    );
    expect(out).not.toContain("Most common answers");
  });
});

describe("DayStatsView, states", () => {
  it("shows nothing at first while loading", () => {
    const out = render(
      <DayStatsView state={{ kind: "loading", slow: false }} />,
    );
    expect(out).not.toContain(LOADING_LINE);
    expect(out).toContain('data-state="idle"');
  });

  it("shows the loading line once slow", () => {
    const out = render(
      <DayStatsView state={{ kind: "loading", slow: true }} />,
    );
    expect(out).toContain(LOADING_LINE);
  });

  it("shows one calm line on error, and only the status is live", () => {
    const out = render(<DayStatsView state={{ kind: "error" }} />);
    expect(out).toContain("Couldn&#x27;t load today&#x27;s stats.");
    expect(out).toContain('aria-live="polite"');
    expect(render(<DayStatsView state={{ kind: "error" }} closed />)).toContain(
      "this day&#x27;s stats.",
    );
  });

  it("keeps the data outside the live region", () => {
    const out = render(<DayStatsView state={ready(open())} />);
    expect(out.match(/aria-live/g)).toHaveLength(1);
    expect(out).toMatch(/aria-live="polite"><\/p>/);
  });
});

describe("startStatsLoad", () => {
  afterEach(() => vi.useRealTimers());

  const run = (load: StatsLoader, delayMs?: number) => {
    const seen: StatsState[] = [];
    const cancel = startStatsLoad({
      dayId: "2026-12-01",
      sessionId: undefined,
      load,
      onState: (s) => seen.push(s),
      ...(delayMs === undefined ? {} : { delayMs }),
    });
    return { seen, cancel };
  };

  it("reports ready without ever flashing the loading line on a fast load", async () => {
    vi.useFakeTimers();
    const { seen } = run(async () => open());
    await vi.advanceTimersByTimeAsync(1000);
    expect(seen.map((s) => s.kind)).toEqual(["loading", "ready"]);
    expect(seen.some((s) => s.kind === "loading" && s.slow)).toBe(false);
  });

  it("reports the slow loading state only after the delay", async () => {
    vi.useFakeTimers();
    let release: (v: StatsResponse) => void = () => {};
    const { seen } = run(
      () =>
        new Promise<StatsResponse>((r) => {
          release = r;
        }),
    );
    await vi.advanceTimersByTimeAsync(399);
    expect(seen).toEqual([{ kind: "loading", slow: false }]);
    await vi.advanceTimersByTimeAsync(2);
    expect(seen.at(-1)).toEqual({ kind: "loading", slow: true });
    release(open());
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.at(-1)?.kind).toBe("ready");
  });

  it("reports an error for a rejected load (failure path)", async () => {
    const { seen } = run(async () => {
      throw new ApiError("network");
    });
    await vi.waitFor(() => expect(seen.at(-1)).toEqual({ kind: "error" }));
  });

  it("reports an error for a loader that throws synchronously, and never throws (failure path)", async () => {
    const { seen } = run(() => {
      throw new Error("boom");
    });
    await vi.waitFor(() => expect(seen.at(-1)).toEqual({ kind: "error" }));
  });

  it("reports nothing after cancel", async () => {
    vi.useFakeTimers();
    const { seen, cancel } = run(async () => open());
    cancel();
    await vi.advanceTimersByTimeAsync(1000);
    expect(seen.map((s) => s.kind)).toEqual(["loading"]);
  });
});

describe("DayStats (the component)", () => {
  it("renders nothing visible and does not fetch in the served HTML", () => {
    const load = vi.fn();
    const out = render(<DayStats dayId="2026-12-01" load={load} />);
    expect(load).not.toHaveBeenCalled();
    expect(out).toContain('data-state="idle"');
    expect(out).not.toContain("players");
  });

  it("renders a seeded ready state", () => {
    const out = render(
      <DayStats dayId="2026-12-01" initial={ready(open())} points={315} />,
    );
    expect(out).toContain("21 players trained today");
  });

  it("renders a seeded error without throwing", () => {
    expect(() =>
      render(<DayStats dayId="2026-12-01" initial={{ kind: "error" }} />),
    ).not.toThrow();
  });
});

describe("ArchiveDayStats (the archive island)", () => {
  it("renders nothing in the served HTML and makes no request", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const storage = createMemoryStorage({ [PLAYER_STATE_KEY]: "{not json" });
    const setItem = vi.spyOn(storage, "setItem");
    expect(render(<ArchiveDayStats dayId="2026-12-01" />)).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("the most-common gate (played)", () => {
  const view = (played?: boolean) =>
    render(
      <DayStatsView
        state={ready(closed())}
        {...(played === undefined ? {} : { played })}
      />,
    );

  it("shows the most-common section when the day was played", () => {
    expect(view(true)).toContain("Most common answers");
    expect(view(true)).toContain("Python");
  });

  it("shows it by default, so the recap is unchanged", () => {
    expect(view()).toContain("Most common answers");
  });

  it("hides the section and every answer on an unplayed device, keeping players, bars and percentile (failure path)", () => {
    const out = view(false);
    expect(out).not.toContain("Most common answers");
    expect(out).not.toContain("Python");
    expect(out).not.toContain("Rust");
    expect(out).not.toContain("of players");
    expect(out).toContain("21 players trained on this day");
    expect(out).toContain('aria-label="Score distribution"');
    expect(out).toContain(
      "You matched or beat 62% of the network on this day.",
    );
  });

  it("DayStats passes the flag down", () => {
    const out = render(
      <DayStats
        dayId="2026-12-01"
        initial={ready(closed())}
        played={false}
        closed
      />,
    );
    expect(out).not.toContain("Most common answers");
  });

  it("ArchiveDayStats reads the played flag with the shared helper, not its own history search", () => {
    const src = readFileSync(
      new URL("./DayStats.tsx", import.meta.url),
      "utf8",
    );
    expect(src).toContain("findSavedDay(stored, dayId)");
    expect(src).not.toContain("history.find");
  });
});

describe("the archive day page", () => {
  const page = readFileSync(
    new URL("../pages/archive/[day].astro", import.meta.url),
    "utf8",
  );

  it("mounts the stats island with client:visible, after the saved run and before the prompts", () => {
    const saved = page.indexOf("<SavedAnswers");
    const stats = page.indexOf("<ArchiveDayStats client:visible");
    expect(stats).toBeGreaterThan(saved);
    expect(stats).toBeLessThan(page.indexOf("day.prompts.map"));
  });
});

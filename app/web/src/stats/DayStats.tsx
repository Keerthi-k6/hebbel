import {
  type StatsBucket,
  type StatsResponse,
  TIER_IDS,
  TIERS,
  type TierId,
} from "@hebbel/contracts";
import { useEffect, useRef, useState } from "react";
import { fetchDayStats } from "../game/api/stats";
import "../play/end.css";
import { findSavedDay } from "../archive/SavedAnswers";
import { browserStorage, readState } from "../play/saved";

/**
 * The day stats block (P2-67): how many players, the score distribution, the player's
 * percentile and, on a closed day only, the most common answers. One component for the recap
 * and the archive day page. It only fetches and draws: the server counts and scores.
 *
 * Rules it enforces (ADR-012, ADR-013):
 * - mostCommon is rendered only when the parsed response says dayClosed is true. It is never
 *   read off an open response (the fetch module's strict parse already fails one that has it).
 * - mostCommon also needs `played` (default true, the recap's case): the archive page passes
 *   whether this device finished the day, and an unplayed device never sees the answers (P2-68).
 * - The estimated flag is always honoured.
 * - Nothing from the response is stored, logged or sent anywhere. Every string from the
 *   response is rendered as text, never as HTML.
 */

export const NOBODY_LINE = "Nobody on the network yet.";
export const LOADING_LINE = "Loading the network…";
export const ESTIMATE_NOTE = "(estimate)";
export const SLOW_DELAY_MS = 400;
/** A day is seven rounds; the distribution is over the run total. */
const ROUNDS = 7;

export const STATS_TITLE_OPEN = "The network today";
export const STATS_TITLE_CLOSED = "The network on this day";
export const MOST_COMMON_HEADING = "Most common answers";
export const YOU_MARK = "You";

export const errorLine = (closed: boolean): string =>
  closed ? "Couldn't load this day's stats." : "Couldn't load today's stats.";

const plural = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

/** "{n} players trained today", or "on this day" once closed. */
export function playersLine(
  players: number,
  estimated: boolean,
  closed: boolean,
): string {
  const base = `${plural(players, "player", "players")} trained ${closed ? "on this day" : "today"}`;
  return estimated ? `${base} ${ESTIMATE_NOTE}` : base;
}

/** The percentile as a whole percent. The server counts players at or below the caller. */
export const percentText = (percentile: number): string =>
  `${Math.round(percentile)}%`;

/** One dry line. Null percentile gives no line at all: never a zero, never "unknown". */
export function percentileLine(
  percentile: number | null,
  estimated: boolean,
  closed: boolean,
): string | null {
  if (percentile === null) return null;
  const base = `You matched or beat ${percentText(percentile)} of the network ${closed ? "on this day" : "today"}`;
  return `${base}${estimated ? ` ${ESTIMATE_NOTE}` : ""}.`;
}

/** "about {pct}% of players (estimate)", the archive page's own answer wording. */
export const shareLine = (pct: number): string =>
  `about ${Math.round(pct)}% of players ${ESTIMATE_NOTE}`;

export function barLabel(b: StatsBucket, yours = false): string {
  return `${b.minPoints} to ${b.maxPoints} points: ${plural(b.count, "player", "players")}${yours ? ", your bucket" : ""}`;
}

/**
 * The tier colour for a bucket. A bucket is a range of run totals over seven rounds, so the
 * tiers are compared on the per-round average: the tier whose points fall inside the bucket's
 * average range. When several do, the highest tier wins. Null where none does (neutral).
 */
export function bucketTier(b: StatsBucket): TierId | null {
  const lo = b.minPoints / ROUNDS;
  const hi = b.maxPoints / ROUNDS;
  let found: TierId | null = null;
  for (const id of TIER_IDS) {
    const p = TIERS[id].points;
    if (p >= lo && p <= hi) found = id;
  }
  return found;
}

/** Bar heights as whole percents of the tallest bar. No bars when every count is zero. */
export function barHeights(distribution: readonly StatsBucket[]): number[] {
  const max = distribution.reduce((m, b) => Math.max(m, b.count), 0);
  if (max <= 0) return [];
  return distribution.map((b) => Math.round((b.count / max) * 100));
}

/** The index of the bucket that holds the player's points, or -1 when none does. */
export function ownBucketIndex(
  distribution: readonly StatsBucket[],
  points: number | null | undefined,
): number {
  if (points === null || points === undefined) return -1;
  return distribution.findIndex(
    (b) => points >= b.minPoints && points <= b.maxPoints,
  );
}

export type StatsState =
  | { kind: "loading"; slow: boolean }
  | { kind: "error" }
  | { kind: "ready"; data: StatsResponse };

export type StatsLoader = (
  dayId: string,
  sessionId: string | undefined,
) => Promise<StatsResponse>;

export const defaultLoader: StatsLoader = (dayId, sessionId) =>
  fetchDayStats(dayId, { sessionId });

/**
 * Runs one load and reports its states: loading (quiet), loading (slow) after the delay,
 * then ready or error. Never throws; a loader that throws or rejects is an error state.
 * Returns a cancel function that stops every later report.
 */
export function startStatsLoad(opts: {
  dayId: string;
  sessionId: string | undefined;
  load: StatsLoader;
  onState: (s: StatsState) => void;
  delayMs?: number;
}): () => void {
  let live = true;
  const report = (s: StatsState): void => {
    if (live) opts.onState(s);
  };
  report({ kind: "loading", slow: false });
  const timer = setTimeout(
    () => report({ kind: "loading", slow: true }),
    opts.delayMs ?? SLOW_DELAY_MS,
  );
  let pending: Promise<StatsResponse>;
  try {
    pending = opts.load(opts.dayId, opts.sessionId);
  } catch {
    pending = Promise.reject(new Error("load failed"));
  }
  pending.then(
    (data) => {
      clearTimeout(timer);
      report({ kind: "ready", data });
    },
    () => {
      clearTimeout(timer);
      report({ kind: "error" });
    },
  );
  return () => {
    live = false;
    clearTimeout(timer);
  };
}

function Distribution({
  distribution,
  points,
  percentile,
}: {
  distribution: readonly StatsBucket[];
  points: number | null | undefined;
  percentile: number | null;
}) {
  const heights = barHeights(distribution);
  if (heights.length === 0) return null;
  // The player's bucket is marked only when the day is finished (a percentile exists)
  // and the points are known.
  const mine = percentile === null ? -1 : ownBucketIndex(distribution, points);
  return (
    <ol className="hb-stats-bars" aria-label="Score distribution">
      {distribution.map((b, i) => {
        const tier = bucketTier(b);
        const yours = i === mine;
        return (
          <li
            key={`${b.minPoints}-${b.maxPoints}`}
            className="hb-stats-col"
            data-yours={yours ? "true" : undefined}
            aria-label={barLabel(b, yours)}
          >
            <span className="hb-stats-count" aria-hidden="true">
              {b.count}
            </span>
            <span className="hb-stats-track" aria-hidden="true">
              <span
                className="hb-stats-bar"
                data-tier={tier ?? "none"}
                style={{
                  height: `${heights[i] ?? 0}%`,
                  // A bucket with players never vanishes into a rounding error.
                  minHeight: b.count > 0 ? 2 : 0,
                  ...(tier ? { background: TIERS[tier].color } : {}),
                }}
              />
            </span>
            <span className="hb-stats-min" aria-hidden="true">
              {b.minPoints}
            </span>
            <span className="hb-stats-you" aria-hidden="true">
              {yours ? YOU_MARK : ""}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function MostCommon({
  mostCommon,
}: {
  mostCommon: Record<string, readonly { display: string; pct: number }[]>;
}) {
  const prompts = Object.entries(mostCommon).filter(
    ([, rows]) => rows.length > 0,
  );
  if (prompts.length === 0) return null;
  return (
    <div className="hb-stats-common">
      <h3>{MOST_COMMON_HEADING}</h3>
      {Object.entries(mostCommon).map(([promptId, rows], n) =>
        rows.length === 0 ? null : (
          <section key={promptId} aria-label={`Prompt ${n + 1}`}>
            <h4>Prompt {n + 1}</h4>
            <ol>
              {rows.slice(0, 3).map((r) => (
                <li key={`${r.display}-${r.pct}`}>
                  {r.display}, {shareLine(r.pct)}
                </li>
              ))}
            </ol>
          </section>
        ),
      )}
    </div>
  );
}

export interface DayStatsViewProps {
  state: StatsState;
  /** Copy hint for the title and the error line before any data says otherwise. */
  closed?: boolean | undefined;
  /** The player's run total, to mark their bucket. */
  points?: number | null | undefined;
  /** Whether this device played the day. Gates the most-common answers; defaults to true. */
  played?: boolean | undefined;
}

/** The block for a given state. Pure: no fetch, no storage. */
export function DayStatsView({
  state,
  closed,
  points,
  played = true,
}: DayStatsViewProps) {
  const isClosed = state.kind === "ready" ? state.data.dayClosed : !!closed;
  const status =
    state.kind === "error"
      ? errorLine(isClosed)
      : state.kind === "loading" && state.slow
        ? LOADING_LINE
        : "";
  const idle = state.kind === "loading" && !state.slow;
  return (
    <section
      className="hb-daystats"
      data-state={idle ? "idle" : state.kind}
      aria-label={isClosed ? STATS_TITLE_CLOSED : STATS_TITLE_OPEN}
    >
      {/* Live only for the state change (loading, error), never for the data. */}
      <p className="hb-stats-status" aria-live="polite">
        {status}
      </p>
      {state.kind === "ready" ? (
        <DataBlock data={state.data} points={points} played={played} />
      ) : null}
    </section>
  );
}

function DataBlock({
  data,
  points,
  played,
}: {
  data: StatsResponse;
  points: number | null | undefined;
  played: boolean;
}) {
  const closed = data.dayClosed === true;
  const title = closed ? STATS_TITLE_CLOSED : STATS_TITLE_OPEN;
  if (data.players === 0) {
    return (
      <>
        <h2 className="hb-stats-title">{title}</h2>
        <p className="hb-stats-line">{NOBODY_LINE}</p>
      </>
    );
  }
  const pct = percentileLine(data.percentile, data.estimated, closed);
  return (
    <>
      <h2 className="hb-stats-title">{title}</h2>
      <p className="hb-stats-line">
        {playersLine(data.players, data.estimated, closed)}
      </p>
      <Distribution
        distribution={data.distribution}
        points={points}
        percentile={data.percentile}
      />
      {data.percentile !== null && pct !== null ? (
        <>
          <p className="hb-stats-big" aria-hidden="true">
            {percentText(data.percentile)}
          </p>
          <p className="hb-stats-line">{pct}</p>
        </>
      ) : null}
      {data.dayClosed === true && played ? (
        <MostCommon mostCommon={data.mostCommon} />
      ) : null}
    </>
  );
}

export interface DayStatsProps {
  dayId: string;
  /** The device's session id. Goes only into the header of the one stats request. */
  sessionId?: string | undefined;
  /** The player's run total, when known, to mark their bucket. */
  points?: number | null | undefined;
  /** What the page expects, for copy before the data arrives. */
  closed?: boolean | undefined;
  /** Whether this device played the day. Gates the most-common answers; defaults to true. */
  played?: boolean | undefined;
  load?: StatsLoader | undefined;
  delayMs?: number | undefined;
  /** Seeds the state (tests, and anything that already has the data). */
  initial?: StatsState | undefined;
}

/** The island and recap block: fetches once per day and session, then draws. */
export default function DayStats({
  dayId,
  sessionId,
  points,
  closed,
  played,
  load,
  delayMs,
  initial,
}: DayStatsProps) {
  const [state, setState] = useState<StatsState>(
    initial ?? { kind: "loading", slow: false },
  );
  const loadRef = useRef<StatsLoader>(load ?? defaultLoader);
  loadRef.current = load ?? defaultLoader;
  // biome-ignore lint/correctness/useExhaustiveDependencies: initial and delayMs are seeds; a new loader identity must not refetch
  useEffect(() => {
    if (initial) return;
    return startStatsLoad({
      dayId,
      sessionId,
      load: (d, s) => loadRef.current(d, s),
      onState: setState,
      ...(delayMs === undefined ? {} : { delayMs }),
    });
  }, [dayId, sessionId]);
  return (
    <DayStatsView
      state={state}
      closed={closed}
      points={points}
      played={played}
    />
  );
}

/**
 * The archive day page's island (client:visible). It reads this device once after hydration
 * (the stored session id, and the saved run for the day: its points, and whether it exists at
 * all, which gates the most-common answers) and only then fetches, so
 * the served HTML carries no stats and no request is made before the device is read. Archive
 * pages exist only for closed days. Nothing is written to storage.
 */
export function ArchiveDayStats({ dayId }: { dayId: string }) {
  const [device, setDevice] = useState<{
    sessionId: string | undefined;
    points: number | null;
    played: boolean;
  } | null>(null);
  useEffect(() => {
    const stored = readState(browserStorage());
    const record = findSavedDay(stored, dayId);
    setDevice({
      sessionId: stored?.sessionId,
      points: record?.points ?? null,
      played: record !== null,
    });
  }, [dayId]);
  if (!device) return null;
  return (
    <DayStats
      dayId={dayId}
      sessionId={device.sessionId}
      points={device.points}
      played={device.played}
      closed
    />
  );
}

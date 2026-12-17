import {
  API_BASE_PATH,
  type Day,
  DayIdSchema,
  SESSION_HEADER,
  SessionIdSchema,
  STATS_PATH,
  StatsResponseSchema,
} from "@hebbel/contracts";
import type { Context } from "hono";
import {
  type ContentSet,
  type DayClock,
  dayIdAt,
  findDay,
} from "../content/days";
import { fail } from "../http";
import { logEvent, routePattern } from "../obs";
import { buildRarity } from "../rarity";
import type { FixedWindowLimiter } from "../ratelimit";
import { hashSession } from "../session";
import { getDayStats } from "../storage/stats";

/** The route inside the API app, which is already mounted at API_BASE_PATH. */
export const STATS_ROUTE = STATS_PATH.slice(API_BASE_PATH.length);

/** What the handler needs from the app. The app builds it per request from its runtime. */
export interface StatsDeps {
  db: D1Database;
  content: ContentSet;
  clock: DayClock;
  localPlay: boolean;
  pinFixture: boolean;
  seed: string;
  minSamples: number;
  /** The stats limiters, separate from the answer limiters. In memory only. */
  ipLimiter: FixedWindowLimiter;
  sessionLimiter: FixedWindowLimiter;
  ip: string;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/**
 * Open, closed, not yet open or unknown. A known day that findDay does not call open is
 * closed once its date is before today's, otherwise it has not started. The grace window is
 * inside findDay, so "closed" means what it means for /answer.
 */
function resolveDay(
  deps: StatsDeps,
  dayId: string,
):
  | { kind: "open"; day: Day }
  | { kind: "closed"; day: Day }
  | { kind: "not_open" }
  | { kind: "not_found" } {
  const found = findDay(
    deps.content,
    dayId,
    deps.clock,
    deps.localPlay,
    deps.pinFixture,
  );
  if (found.kind === "open") return found;
  if (found.kind === "not_found") return found;
  const day =
    deps.content.days.get(dayId) ??
    (deps.localPlay && deps.content.fixture?.dayId === dayId
      ? deps.content.fixture
      : undefined);
  const todayId = dayIdAt(deps.clock.now, deps.clock.resetUtcOffsetMinutes);
  if (!day || dayId >= todayId) return { kind: "not_open" };
  return { kind: "closed", day };
}

/**
 * GET /api/v1/stats/:dayId. No account and no session header needed. The percentile is the
 * only per-caller field, so the response is never cacheable. The payload goes through the
 * contract schema before it leaves, so a mostCommon on an open day fails loudly as a 500.
 */
export async function handleStats(
  c: Context,
  deps: StatsDeps,
): Promise<Response> {
  const started = performance.now();
  const ipHit = deps.ipLimiter.hit(deps.ip);
  if (!ipHit.ok) {
    return fail(c, 429, "rate_limited", "Slow down.", ipHit.retryAfterSec);
  }
  const header = c.req.header(SESSION_HEADER);
  const session =
    header === undefined ? null : SessionIdSchema.safeParse(header);
  if (session !== null && !session.success) {
    return fail(c, 400, "bad_request", "Invalid session header.");
  }
  const sessionId = session?.data ?? null;
  if (sessionId !== null) {
    const hit = deps.sessionLimiter.hit(sessionId);
    if (!hit.ok) {
      return fail(c, 429, "rate_limited", "Slow down.", hit.retryAfterSec);
    }
  }
  const id = DayIdSchema.safeParse(c.req.param("dayId"));
  if (!id.success) return fail(c, 400, "bad_request", "Invalid day id.");
  const dayId = id.data;

  const event = (status: number): void =>
    logEvent({
      event: "stats",
      route: routePattern(c.req.path),
      status,
      ms: Math.round(performance.now() - started),
      dayId,
    });

  const looked = resolveDay(deps, dayId);
  if (looked.kind === "not_found") {
    event(404);
    return fail(c, 404, "not_found", "No such day.");
  }
  if (looked.kind === "not_open") {
    event(404);
    return fail(c, 404, "day_not_open", "That day is not open.");
  }
  const { day } = looked;
  const dayClosed = looked.kind === "closed";

  const sessionHash =
    sessionId === null ? null : await hashSession(deps.seed, dayId, sessionId);
  const stats = await getDayStats(
    deps.db,
    day.prompts.map((p) => p.id),
    sessionHash,
  );

  const caller = stats.caller;
  const percentile =
    caller !== null && caller.prompts >= day.prompts.length && stats.players > 0
      ? round1((caller.atOrBelow / stats.players) * 100)
      : null;
  const common = {
    dayId,
    players: stats.players,
    // An empty day is an estimate whatever the floor says.
    estimated: stats.players === 0 || stats.players < deps.minSamples,
    distribution: stats.distribution,
    percentile,
  };

  let payload: unknown;
  if (dayClosed) {
    const mostCommon: Record<string, { display: string; pct: number }[]> = {};
    for (const prompt of day.prompts) {
      mostCommon[prompt.id] = (
        await buildRarity(deps.db, prompt, deps.minSamples, null)
      ).top;
    }
    payload = { ...common, dayClosed: true, mostCommon };
  } else {
    payload = { ...common, dayClosed: false };
  }

  const parsed = StatsResponseSchema.safeParse(payload);
  if (!parsed.success) {
    // The issue list can echo values, so only the fact is logged.
    console.error("stats payload failed the contract schema");
    event(500);
    return fail(c, 500, "internal", "Something went wrong.");
  }
  c.header("cache-control", "no-store");
  event(200);
  return c.json(parsed.data);
}

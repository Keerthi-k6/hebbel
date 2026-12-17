/**
 * P2-04: structured observability events. One JSON line per event on `console.log`, with an
 * allowlist of fields: anything else is dropped by `logEvent`, so a caller mistake cannot leak
 * a field. The lines never carry answer text, session ids, IP addresses, user agents or report
 * notes — names, ids and counts only (ADR-012, threat model T3/T10). Workers Logs stay off
 * until P2-10 decides; `wrangler tail` shows the lines either way.
 */

/** The closed set of event names. */
export const OBS_EVENTS = [
  "request",
  "answer",
  "stats",
  "no_day_open",
  "error",
] as const;
export type ObsEventName = (typeof OBS_EVENTS)[number];

/**
 * The stage that decided an answer. `alias` folds into `exact` (an alias match is an exact
 * match of a listed alias); a reply decided by lock state is `locked`.
 */
export const OBS_STAGES = [
  "exact",
  "fuzzy",
  "cache",
  "bank",
  "judge",
  "no_signal",
  "locked",
] as const;
export type ObsStage = (typeof OBS_STAGES)[number];

/** The allowlist. `logEvent` drops every other key. */
const FIELDS = [
  "event",
  "route",
  "status",
  "ms",
  "dayId",
  "promptId",
  "stage",
  "provider",
  "model",
  "judgeMs",
  "reason",
] as const;

interface BaseEvent {
  event: ObsEventName;
  /** The route pattern, never the raw URL. */
  route: string;
  status: number;
  ms: number;
}

export interface RequestEvent extends BaseEvent {
  event: "request" | "no_day_open";
}

export interface ErrorEvent extends BaseEvent {
  event: "error";
  /** The error class name only (for example `ZodError`); never a message. */
  reason: string;
}

export interface AnswerEvent extends BaseEvent {
  event: "answer";
  dayId: string;
  promptId: string;
  stage: ObsStage;
  provider?: string;
  model?: string;
  judgeMs?: number;
  /** The public no_signal reason; absent on scored and locked replies. */
  reason?: string;
}

/** P2-61: one line per stats outcome once the day id parsed. Numbers and the day id only. */
export interface StatsEvent extends BaseEvent {
  event: "stats";
  dayId: string;
}

export type ObsEvent = RequestEvent | ErrorEvent | AnswerEvent | StatsEvent;

/**
 * Writes one log line. Keys outside the allowlist are dropped and undefined fields are
 * omitted, so the line only ever holds the closed field set. Callers pass closed enums,
 * ids and counts; the runtime filter is the second line of defence.
 */
export function logEvent(event: ObsEvent): void {
  const source = event as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const field of FIELDS) {
    const value = source[field];
    if (value !== undefined) out[field] = value;
  }
  console.log(JSON.stringify(out));
}

const API = "/api/v1";

/**
 * Maps a request path to a route pattern. Unknown paths become `unmatched`: a raw path can
 * carry player input (a mistyped day id, query junk), so it is never echoed into the log.
 */
export function routePattern(path: string): string {
  if (path === "/og/strip.svg") return path;
  if (!path.startsWith(`${API}/`)) return "unmatched";
  const segments = path.slice(API.length + 1).split("/");
  const head = segments[0];
  const second = segments[1];
  switch (head) {
    case "answer":
    case "timeout":
    case "report":
    case "health":
      return segments.length === 1 ? `${API}/${head}` : "unmatched";
    case "day":
      if (segments.length !== 2) return "unmatched";
      return second === "today" ? `${API}/day/today` : `${API}/day/:dayId`;
    case "stats":
      return segments.length === 2 ? `${API}/stats/:dayId` : "unmatched";
    default:
      return "unmatched";
  }
}

/** Maps the scoring provenance to a log stage. */
export function stageOf(
  scoredBy: "exact" | "alias" | "fuzzy" | "cache" | "bank" | "judge",
): ObsStage {
  return scoredBy === "alias" ? "exact" : scoredBy;
}

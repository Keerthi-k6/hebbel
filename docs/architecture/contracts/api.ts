/**
 * Draft contract: HTTP API v1 (ADR-004). Base path /api/v1.
 * Every request carries the anonymous session id in the header x-hebbel-session (a UUID made in the browser).
 */
import type { DayId, PublicDay, TierId } from "./content";

export interface RarityReveal {
  estimated: boolean; // true until the prompt has RARITY_MIN_SAMPLES distinct sessions
  sharePct: number | null; // share of players who gave this answer; null for no match
  top: { display: string; pct: number }[]; // up to 3 most common answers
}

/** GET /api/v1/day/today and GET /api/v1/day/{dayId} (only today, or yesterday inside the grace window) */
export type GetDayResponse = PublicDay;

/** POST /api/v1/answer */
export interface AnswerRequest {
  dayId: DayId;
  promptId: string;
  answer: string; // 1..60 characters after trimming
  attempt: 1 | 2 | 3; // no_signal retries
}

export interface ScoredAnswer {
  kind: "scored";
  tier: TierId;
  points: number;
  weight: number;
  lossFactor: number;
  display: string | null; // matched answer's display form, or null
  explanation?: string;
  source?: { url: string; title?: string };
  rarity: RarityReveal;
  scoredBy: "exact" | "alias" | "fuzzy" | "cache" | "bank" | "judge";
  contentVersion: string;
}

export type AnswerResponse =
  | ScoredAnswer
  | {
      kind: "no_signal";
      attemptsLeft: number;
      reason:
        | "unrecognised"
        | "low_confidence"
        | "judge_unavailable"
        | "budget_exhausted";
      /**
       * The display form of the closest listed answer for this prompt, offered as a
       * spelling correction. Plain text with no markup; the UI renders it as text only.
       * Set only on a counted no_signal (unrecognised or low_confidence) with attemptsLeft
       * above 0, and only when exactly one listed answer is closest under the typo rules in
       * force on the path that produced the reply. Never judge text, never player text, never
       * an answer from another prompt. Optional: a reply without it is conformant.
       */
      suggestion?: string;
    }
  | { kind: "locked"; previous: ScoredAnswer }; // already scored for this session

/** POST /api/v1/timeout: the timer ran out with no scored answer. */
export interface TimeoutRequest {
  dayId: DayId;
  promptId: string;
}
export interface TimeoutResponse {
  kind: "signal_lost";
  rarity: RarityReveal; // top answers only
  explanation?: string;
}

/** POST /api/v1/report: a player thinks a score is wrong. Returns 202 with no body. */
export interface ReportRequest {
  dayId: DayId;
  promptId: string;
  answer: string;
  note?: string; // at most 280 characters
}

/** GET /api/v1/health */
export interface HealthResponse {
  ok: boolean;
  contentVersion: string;
  judge: { provider: string; healthy: boolean }[];
}

export type ErrorCode =
  | "bad_request"
  | "not_found"
  | "day_not_open"
  | "rate_limited"
  | "payload_too_large"
  | "internal";

/** Every non-2xx response. */
export interface ErrorResponse {
  error: { code: ErrorCode; message: string; retryAfterSec?: number };
}

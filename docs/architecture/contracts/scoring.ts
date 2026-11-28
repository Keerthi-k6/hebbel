/**
 * Draft contract: normaliser, scoring function, cache, bank and policy (ADR-006).
 */
import type { AcceptedAnswer, BankEntry, Prompt, TierId } from "./content";
import type { JudgeChain } from "./judge";

export type ScoredBy = "exact" | "alias" | "fuzzy" | "cache" | "bank" | "judge";

export interface Provenance {
  scoredBy: ScoredBy;
  provider?: string; // judge only
  model?: string; // judge only
  promptVersion?: string; // judge only
  at: string; // ISO time
}

export type NoSignalReason =
  | "empty"
  | "too_long"
  | "unrecognised"
  | "low_confidence"
  | "judge_unavailable"
  | "budget_exhausted";

export type ScoreOutcome =
  | {
      status: "scored";
      tier: TierId;
      matched: AcceptedAnswer | null; // null for a hallucination or an unlisted valid answer
      normalised: string;
      provenance: Provenance;
    }
  | {
      status: "no_signal";
      normalised: string;
      reason: NoSignalReason;
    };

export interface ScoreInput {
  prompt: Prompt;
  rawAnswer: string;
}

/** Normalise: NFKC, lower case, trim, collapse spaces, & -> and, strip end punctuation, keep + # . inside words. */
export type Normalise = (raw: string) => { ok: true; norm: string } | { ok: false; reason: "empty" | "too_long" };

export interface CachedScore {
  outcome: Extract<ScoreOutcome, { status: "scored" }>;
  createdAt: string;
}

export interface ScoreCache {
  get(promptId: string, norm: string): Promise<CachedScore | null>;
  put(promptId: string, norm: string, value: CachedScore): Promise<void>;
}

export interface AnswerBank {
  get(promptId: string, norm: string): Promise<BankEntry | null>;
}

export interface PolicyConfig {
  confidenceMin: number; // 0.6: below this, no_signal
  hallConfidenceMin: number; // 0.8: an invalid verdict scores as hallucination only at or above this
  unlistedMaxTier: TierId; // "emergent": cap for valid answers not in the list
  fuzzyMaxDistance: { short: number; medium: number; long: number }; // 0, 1, 2 for lengths <=3, 4..7, >=8
  maxAnswerLength: number; // 60
}

export interface JudgeBudget {
  /** Returns false when the daily judge budget is used up. */
  tryConsume(): Promise<boolean>;
}

export interface ScoringDeps {
  normalise: Normalise;
  cache: ScoreCache;
  bank: AnswerBank;
  judge: JudgeChain;
  budget: JudgeBudget;
  policy: PolicyConfig;
  now(): Date;
}

/** The scoring function. Pure apart from its deps. Never throws for bad input; returns no_signal instead. */
export type ScoreAnswer = (input: ScoreInput, deps: ScoringDeps) => Promise<ScoreOutcome>;

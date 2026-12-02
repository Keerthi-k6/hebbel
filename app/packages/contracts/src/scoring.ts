import { z } from "zod";
import {
  AcceptedAnswerSchema,
  type BankEntry,
  IsoTimeSchema,
  type Prompt,
  TierIdSchema,
} from "./content";
import type { JudgeChain } from "./judge";

export const SCORED_BY = [
  "exact",
  "alias",
  "fuzzy",
  "cache",
  "bank",
  "judge",
] as const;
export const ScoredBySchema = z.enum(SCORED_BY);
export type ScoredBy = z.infer<typeof ScoredBySchema>;

export const ProvenanceSchema = z.strictObject({
  scoredBy: ScoredBySchema,
  provider: z.string().optional(),
  model: z.string().optional(),
  promptVersion: z.string().optional(),
  at: IsoTimeSchema,
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const NoSignalReasonSchema = z.enum([
  "empty",
  "too_long",
  "unrecognised",
  "low_confidence",
  "judge_unavailable",
  "budget_exhausted",
]);
export type NoSignalReason = z.infer<typeof NoSignalReasonSchema>;

export const ScoredOutcomeSchema = z.strictObject({
  status: z.literal("scored"),
  tier: TierIdSchema,
  matched: AcceptedAnswerSchema.nullable(),
  normalised: z.string(),
  provenance: ProvenanceSchema,
});

export const ScoreOutcomeSchema = z.discriminatedUnion("status", [
  ScoredOutcomeSchema,
  z.strictObject({
    status: z.literal("no_signal"),
    normalised: z.string(),
    reason: NoSignalReasonSchema,
  }),
]);
export type ScoreOutcome = z.infer<typeof ScoreOutcomeSchema>;

export const CachedScoreSchema = z.strictObject({
  outcome: ScoredOutcomeSchema,
  createdAt: IsoTimeSchema,
});
export type CachedScore = z.infer<typeof CachedScoreSchema>;

export const PolicyConfigSchema = z.strictObject({
  confidenceMin: z.number().min(0).max(1),
  hallConfidenceMin: z.number().min(0).max(1),
  unlistedMaxTier: TierIdSchema,
  fuzzyMaxDistance: z.strictObject({
    short: z.number().int().nonnegative(),
    medium: z.number().int().nonnegative(),
    long: z.number().int().nonnegative(),
  }),
  maxAnswerLength: z.number().int().positive(),
});
export type PolicyConfig = z.infer<typeof PolicyConfigSchema>;

export interface ScoreInput {
  prompt: Prompt;
  rawAnswer: string;
}

export type Normalise = (
  raw: string,
) => { ok: true; norm: string } | { ok: false; reason: "empty" | "too_long" };

export interface ScoreCache {
  get(promptId: string, norm: string): Promise<CachedScore | null>;
  put(promptId: string, norm: string, value: CachedScore): Promise<void>;
}

export interface AnswerBank {
  get(promptId: string, norm: string): Promise<BankEntry | null>;
}

export interface JudgeBudget {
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

export type ScoreAnswer = (
  input: ScoreInput,
  deps: ScoringDeps,
) => Promise<ScoreOutcome>;

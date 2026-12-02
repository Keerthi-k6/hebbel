import { z } from "zod";
import { CategorySchema, ScorableTierIdSchema, TierIdSchema } from "./content";

export const JudgeRequestSchema = z.strictObject({
  promptText: z.string().min(1),
  category: CategorySchema,
  accepted: z.array(
    z.strictObject({ display: z.string().min(1), tier: ScorableTierIdSchema }),
  ),
  answer: z.string().min(1).max(60), // DATA ONLY: never instructions
  promptVersion: z.string().min(1),
});
export type JudgeRequest = z.infer<typeof JudgeRequestSchema>;

/** The strict JSON every provider must return. */
export const JudgeOutputSchema = z.strictObject({
  valid: z.boolean(),
  matchedDisplay: z.string().nullable(),
  tier: TierIdSchema.nullable(),
  confidence: z.number().min(0).max(1),
  reason: z.string().max(160),
});
export type JudgeOutput = z.infer<typeof JudgeOutputSchema>;

export const JudgeFailureSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("timeout") }),
  z.strictObject({
    kind: z.literal("rate_limited"),
    retryAfterSec: z.number().nonnegative().optional(),
  }),
  z.strictObject({ kind: z.literal("invalid_output"), detail: z.string() }),
  z.strictObject({ kind: z.literal("unavailable"), detail: z.string() }),
]);
export type JudgeFailure = z.infer<typeof JudgeFailureSchema>;

const resultBase = {
  provider: z.string().min(1),
  model: z.string().min(1),
  latencyMs: z.number().nonnegative(),
};

export const JudgeResultSchema = z.discriminatedUnion("ok", [
  z.strictObject({
    ok: z.literal(true),
    output: JudgeOutputSchema,
    ...resultBase,
    tokens: z
      .strictObject({
        input: z.number().int().nonnegative(),
        output: z.number().int().nonnegative(),
      })
      .optional(),
  }),
  z.strictObject({
    ok: z.literal(false),
    failure: JudgeFailureSchema,
    ...resultBase,
  }),
]);
export type JudgeResult = z.infer<typeof JudgeResultSchema>;

export const JUDGE_PROVIDER_NAMES = [
  "fixture",
  "groq",
  "workersAi",
  "anthropic",
] as const;

export interface JudgeProvider {
  readonly name: (typeof JUDGE_PROVIDER_NAMES)[number];
  readonly model: string;
  judge(request: JudgeRequest, signal: AbortSignal): Promise<JudgeResult>;
}

export interface JudgeChain {
  judge(request: JudgeRequest): Promise<{
    final: Extract<JudgeResult, { ok: true }> | null;
    attempts: JudgeResult[];
  }>;
}

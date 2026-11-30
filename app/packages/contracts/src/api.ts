import { z } from "zod";
import {
  DayIdSchema,
  HttpUrlSchema,
  MAX_ANSWER_LENGTH,
  PublicDaySchema,
  TierIdSchema,
} from "./content";
import { ScoredBySchema } from "./scoring";

export const SESSION_HEADER = "x-hebbel-session";
export const API_BASE_PATH = "/api/v1";
export const MAX_REPORT_NOTE_LENGTH = 280;

export const SessionIdSchema = z.uuid();

/**
 * top[].display is never raw player text. It is the bank's display form when the
 * answer matched, otherwise the normalised answer (trimmed, at most 60 characters).
 * Plain text with no markup: the UI renders it as text only, never as HTML.
 */
export const RarityRevealSchema = z.strictObject({
  estimated: z.boolean(),
  sharePct: z.number().min(0).max(100).nullable(),
  top: z
    .array(
      z.strictObject({
        display: z.string().max(MAX_ANSWER_LENGTH),
        pct: z.number().min(0).max(100),
      }),
    )
    .max(3),
});
export type RarityReveal = z.infer<typeof RarityRevealSchema>;

export const GetDayResponseSchema = PublicDaySchema;
export type GetDayResponse = z.infer<typeof GetDayResponseSchema>;

export const AnswerRequestSchema = z.strictObject({
  dayId: DayIdSchema,
  promptId: z.string().min(1),
  answer: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1).max(MAX_ANSWER_LENGTH)),
  attempt: z.union([z.literal(1), z.literal(2), z.literal(3)]),
});
export type AnswerRequest = z.infer<typeof AnswerRequestSchema>;

export const ScoredAnswerSchema = z.strictObject({
  kind: z.literal("scored"),
  tier: TierIdSchema,
  points: z.number().nonnegative(),
  weight: z.number().min(0).max(1),
  lossFactor: z.number().positive(),
  display: z.string().nullable(),
  explanation: z.string().optional(),
  source: z
    .strictObject({ url: HttpUrlSchema, title: z.string().optional() })
    .optional(),
  rarity: RarityRevealSchema,
  scoredBy: ScoredBySchema,
  contentVersion: z.string().min(1),
});
export type ScoredAnswer = z.infer<typeof ScoredAnswerSchema>;

export const AnswerResponseSchema = z.discriminatedUnion("kind", [
  ScoredAnswerSchema,
  z.strictObject({
    kind: z.literal("no_signal"),
    attemptsLeft: z.number().int().min(0).max(3),
    reason: z.enum([
      "unrecognised",
      "low_confidence",
      "judge_unavailable",
      "budget_exhausted",
    ]),
    /**
     * The display form of the closest listed answer for this prompt, offered as a
     * spelling correction. Plain text with no markup; the UI renders it as text only.
     * Set only on a counted no_signal (unrecognised or low_confidence) with attemptsLeft
     * above 0, and only when exactly one listed answer is closest under the typo rules in
     * force on the path that produced the reply. Never judge text, never player text, never
     * an answer from another prompt. Optional: a reply without it is conformant.
     */
    suggestion: z.string().min(1).max(MAX_ANSWER_LENGTH).optional(),
  }),
  z.strictObject({ kind: z.literal("locked"), previous: ScoredAnswerSchema }),
]);
export type AnswerResponse = z.infer<typeof AnswerResponseSchema>;

export const TimeoutRequestSchema = z.strictObject({
  dayId: DayIdSchema,
  promptId: z.string().min(1),
});
export type TimeoutRequest = z.infer<typeof TimeoutRequestSchema>;

export const TimeoutResponseSchema = z.strictObject({
  kind: z.literal("signal_lost"),
  rarity: RarityRevealSchema,
  explanation: z.string().optional(),
});
export type TimeoutResponse = z.infer<typeof TimeoutResponseSchema>;

export const ReportRequestSchema = z.strictObject({
  dayId: DayIdSchema,
  promptId: z.string().min(1),
  answer: z.string().min(1).max(MAX_ANSWER_LENGTH),
  note: z.string().max(MAX_REPORT_NOTE_LENGTH).optional(),
});
export type ReportRequest = z.infer<typeof ReportRequestSchema>;

export const HealthResponseSchema = z.strictObject({
  ok: z.boolean(),
  contentVersion: z.string(),
  judge: z.array(
    z.strictObject({ provider: z.string(), healthy: z.boolean() }),
  ),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ErrorCodeSchema = z.enum([
  "bad_request",
  "not_found",
  "day_not_open",
  "rate_limited",
  "payload_too_large",
  "internal",
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ErrorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: ErrorCodeSchema,
    message: z.string(),
    retryAfterSec: z.number().nonnegative().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

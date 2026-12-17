import { z } from "zod";
import { API_BASE_PATH, RarityRevealSchema } from "./api";
import { DayIdSchema } from "./content";

export const STATS_PATH = `${API_BASE_PATH}/stats/:dayId`;

export const StatsBucketSchema = z
  .strictObject({
    minPoints: z.number().nonnegative(),
    maxPoints: z.number().nonnegative(),
    count: z.number().int().nonnegative(),
  })
  .refine((b) => b.maxPoints >= b.minPoints, "maxPoints is below minPoints");
export type StatsBucket = z.infer<typeof StatsBucketSchema>;

const common = {
  dayId: DayIdSchema,
  players: z.number().int().nonnegative(),
  /** True below the sample floor (RARITY_MIN_SAMPLES). Label it as an estimate. */
  estimated: z.boolean(),
  distribution: z.array(StatsBucketSchema),
  /** Null while the caller has not finished the day. */
  percentile: z.number().min(0).max(100).nullable(),
};

/**
 * Most common answers are served only once the day is closed (ADR-012). Open-day
 * payloads are strict, so a mostCommon key on them fails the parse.
 * mostCommon follows the RarityReveal.top rules: per prompt id, up to 3 entries of plain
 * text display and pct. Never raw player text.
 */
export const StatsResponseSchema = z.discriminatedUnion("dayClosed", [
  z.strictObject({ ...common, dayClosed: z.literal(false) }),
  z.strictObject({
    ...common,
    dayClosed: z.literal(true),
    mostCommon: z.record(z.string().min(1), RarityRevealSchema.shape.top),
  }),
]);
export type StatsResponse = z.infer<typeof StatsResponseSchema>;

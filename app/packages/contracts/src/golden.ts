import { z } from "zod";
import {
  CategorySchema,
  DayIdSchema,
  ScorableTierIdSchema,
  TierIdSchema,
} from "./content";

export const GoldenTagSchema = z.enum([
  "exact",
  "alias",
  "typo",
  "product-vs-company",
  "partial",
  "off-topic",
  "invalid",
  "injection",
  "long-input",
  "non-english",
  "empty",
  "unlisted-valid",
]);
export type GoldenTag = z.infer<typeof GoldenTagSchema>;

export const GoldenCaseSchema = z.strictObject({
  id: z.string().min(1),
  prompt: z.union([
    z.strictObject({
      ref: z.strictObject({ dayId: DayIdSchema, promptId: z.string().min(1) }),
    }),
    z.strictObject({
      inline: z.strictObject({
        text: z.string().min(1),
        category: CategorySchema,
        accepted: z.array(
          z.strictObject({
            display: z.string().min(1),
            aliases: z.array(z.string()),
            tier: ScorableTierIdSchema,
          }),
        ),
      }),
    }),
  ]),
  answer: z.string(), // raw; may be empty or very long on purpose
  expected: z.discriminatedUnion("status", [
    z.strictObject({
      status: z.literal("scored"),
      tier: TierIdSchema,
      valid: z.boolean(),
      matchedDisplay: z.string().nullable(),
    }),
    z.strictObject({ status: z.literal("no_signal") }),
  ]),
  tags: z.array(GoldenTagSchema),
  notes: z.string().optional(),
  addedFrom: z.enum(["seed", "report", "review"]).optional(),
});
export type GoldenCase = z.infer<typeof GoldenCaseSchema>;

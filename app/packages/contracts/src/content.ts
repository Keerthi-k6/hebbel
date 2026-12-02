import { z } from "zod";

export const TIER_IDS = [
  "hall",
  "slop",
  "baseline",
  "fine",
  "emergent",
  "frontier",
] as const;
export const TierIdSchema = z.enum(TIER_IDS);
export type TierId = z.infer<typeof TierIdSchema>;

export const ScorableTierIdSchema = z.enum([
  "slop",
  "baseline",
  "fine",
  "emergent",
  "frontier",
]);

export interface TierInfo {
  id: TierId;
  index: 0 | 1 | 2 | 3 | 4 | 5;
  name: string;
  points: number;
  weight: number;
  lossFactor: number;
  glyph: string;
  color: string;
}

/** Working values from docs/10-locked-theme.md, to be tuned with real data. */
export const TIERS: Record<TierId, TierInfo> = {
  hall: {
    id: "hall",
    index: 0,
    name: "Hallucination",
    points: 0,
    weight: 0,
    lossFactor: 1.12,
    glyph: "×",
    color: "#e5484d",
  },
  slop: {
    id: "slop",
    index: 1,
    name: "Slop",
    points: 5,
    weight: 0.05,
    lossFactor: 0.98,
    glyph: "■",
    color: "#a9825b",
  },
  baseline: {
    id: "baseline",
    index: 2,
    name: "Baseline",
    points: 20,
    weight: 0.2,
    lossFactor: 0.92,
    glyph: "□",
    color: "#2fbf6a",
  },
  fine: {
    id: "fine",
    index: 3,
    name: "Fine-tuned",
    points: 45,
    weight: 0.45,
    lossFactor: 0.82,
    glyph: "▨",
    color: "#3b82f6",
  },
  emergent: {
    id: "emergent",
    index: 4,
    name: "Emergent",
    points: 70,
    weight: 0.7,
    lossFactor: 0.72,
    glyph: "◆",
    color: "#b57bff",
  },
  frontier: {
    id: "frontier",
    index: 5,
    name: "Frontier",
    points: 100,
    weight: 1,
    lossFactor: 0.6,
    glyph: "✚",
    color: "#f5c542",
  },
};

/** UTC date, YYYY-MM-DD, and a real calendar date. */
export const DayIdSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "not a real date");
export type DayId = z.infer<typeof DayIdSchema>;

/** ISO 8601 time in UTC. */
export const IsoTimeSchema = z.iso.datetime();

export const CategorySchema = z.enum([
  "ai",
  "software",
  "tools",
  "companies",
  "research",
  "history",
  "news",
]);
export type Category = z.infer<typeof CategorySchema>;

export const MAX_ANSWER_LENGTH = 60;

/** http or https only. Rejects javascript:, data:, ftp: and the like. */
export const HttpUrlSchema = z.url({ protocol: /^https?$/ });

export const SourceSchema = z.strictObject({
  url: HttpUrlSchema,
  title: z.string().min(1).optional(),
  checkedAt: IsoTimeSchema.optional(),
});
export type Source = z.infer<typeof SourceSchema>;

export const AcceptedAnswerSchema = z.strictObject({
  id: z.string().min(1),
  display: z.string().min(1).max(MAX_ANSWER_LENGTH),
  aliases: z.array(z.string().min(1)),
  tier: ScorableTierIdSchema,
  estShare: z.number().min(0).max(1),
  sources: z.array(SourceSchema).min(1),
  origin: z.enum(["curated", "bank", "judge-reviewed"]),
  notes: z.string().optional(),
});
export type AcceptedAnswer = z.infer<typeof AcceptedAnswerSchema>;

export const PositionSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
]);

export const MIN_ANSWERS_PER_PROMPT = 12;
export const MIN_ACCESSIBLE_PER_DAY = 2;

const aliasKey = (s: string) =>
  s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");

export const PromptSchema = z
  .strictObject({
    id: z.string().min(1),
    dayId: DayIdSchema,
    position: PositionSchema,
    text: z.string().min(1),
    category: CategorySchema,
    evergreen: z.boolean(),
    accessible: z.boolean(),
    answers: z.array(AcceptedAnswerSchema).min(MIN_ANSWERS_PER_PROMPT),
    explanation: z.string().optional(),
  })
  .superRefine((p, ctx) => {
    const seen = new Set<string>();
    const ids = new Set<string>();
    p.answers.forEach((a, i) => {
      if (ids.has(a.id))
        ctx.addIssue({
          code: "custom",
          path: ["answers", i, "id"],
          message: "duplicate answer id",
        });
      ids.add(a.id);
      for (const form of new Set([a.display, ...a.aliases].map(aliasKey))) {
        if (seen.has(form)) {
          ctx.addIssue({
            code: "custom",
            path: ["answers", i],
            message: `alias not unique in prompt: ${form}`,
          });
        }
        seen.add(form);
      }
    });
  });
export type Prompt = z.infer<typeof PromptSchema>;

export const DaySchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    dayId: DayIdSchema,
    number: z.number().int().positive(),
    status: z.enum(["draft", "published", "quarantined"]),
    contentVersion: z.string().min(1),
    prompts: z.array(PromptSchema).length(7),
    createdBy: z.strictObject({
      pipelineVersion: z.string().min(1),
      models: z.array(z.string().min(1)),
    }),
  })
  .superRefine((d, ctx) => {
    d.prompts.forEach((p, i) => {
      if (p.position !== i + 1)
        ctx.addIssue({
          code: "custom",
          path: ["prompts", i, "position"],
          message: "positions must be 1..7 in order",
        });
      if (p.dayId !== d.dayId)
        ctx.addIssue({
          code: "custom",
          path: ["prompts", i, "dayId"],
          message: "prompt dayId differs from day",
        });
    });
    if (new Set(d.prompts.map((p) => p.id)).size !== d.prompts.length) {
      ctx.addIssue({
        code: "custom",
        path: ["prompts"],
        message: "prompt ids must be unique",
      });
    }
    if (d.prompts.filter((p) => p.accessible).length < MIN_ACCESSIBLE_PER_DAY) {
      ctx.addIssue({
        code: "custom",
        path: ["prompts"],
        message: `at least ${MIN_ACCESSIBLE_PER_DAY} accessible prompts`,
      });
    }
  });
export type Day = z.infer<typeof DaySchema>;

export const BankEntrySchema = z.strictObject({
  promptId: z.string().min(1),
  norm: z.string().min(1),
  outcome: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("scored"),
      tier: TierIdSchema,
      matchedAnswerId: z.string().nullable(),
    }),
    z.strictObject({ kind: z.literal("no_signal") }),
  ]),
});
export type BankEntry = z.infer<typeof BankEntrySchema>;

/** What clients receive. Strict, so answers, aliases, tiers and shares cannot slip in. */
export const PublicPromptSchema = z.strictObject({
  id: z.string().min(1),
  position: PositionSchema,
  text: z.string().min(1),
  category: CategorySchema,
});
export type PublicPrompt = z.infer<typeof PublicPromptSchema>;

export const PublicDaySchema = z.strictObject({
  dayId: DayIdSchema,
  number: z.number().int().positive(),
  prompts: z.array(PublicPromptSchema).length(7),
  timerSeconds: z.number().int().positive(),
  contentVersion: z.string().min(1),
});
export type PublicDay = z.infer<typeof PublicDaySchema>;

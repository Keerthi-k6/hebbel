import { z } from "zod";
import { DayIdSchema, IsoTimeSchema, TierIdSchema } from "./content";

export const PLAYER_STATE_KEY = "hebbel.state";
export const HISTORY_DAYS = 365;

const seven = <T extends z.ZodType>(item: T) => z.array(item).length(7);

export const DayRecordSchema = z.strictObject({
  dayId: DayIdSchema,
  tiers: seven(TierIdSchema),
  timedOut: seven(z.boolean()),
  points: z.number().nonnegative(),
});
export type DayRecord = z.infer<typeof DayRecordSchema>;

const base64 = z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/, "expected base64");

export const NetworkCacheSchema = z.strictObject({
  rulesVersion: z.string().min(1),
  topology: z.array(z.number().int().positive()).min(2),
  edgeWeightsQ: base64,
  neuronLevelsQ: base64,
  loss: z.number().nonnegative(),
});
export type NetworkCache = z.infer<typeof NetworkCacheSchema>;

export const RoundInProgressSchema = z.strictObject({
  dayId: DayIdSchema,
  results: z
    .array(
      z.union([
        z.strictObject({
          tier: TierIdSchema,
          display: z.string().nullable(),
          points: z.number().nonnegative(),
        }),
        z.strictObject({ timedOut: z.literal(true) }),
        z.null(),
      ]),
    )
    .length(7),
  currentPosition: z.number().int().min(1).max(8),
});
export type RoundInProgress = z.infer<typeof RoundInProgressSchema>;

/** Reserved by ADR-013. userId is an opaque server id, never an email address. */
export const PlayerAccountSchema = z.strictObject({
  userId: z.string().min(1),
  syncedAt: IsoTimeSchema.nullable(),
});
export type PlayerAccount = z.infer<typeof PlayerAccountSchema>;

const StageSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);

export const PlayerStateV1Schema = z.strictObject({
  version: z.literal(1),
  sessionId: z.uuid(),
  createdAt: IsoTimeSchema,
  history: z.array(DayRecordSchema).max(HISTORY_DAYS),
  base: NetworkCacheSchema.optional(),
  cache: NetworkCacheSchema.optional(),
  totals: z.strictObject({
    pointsAllTime: z.number().nonnegative(),
    epochs: z.number().int().nonnegative(),
    stage: StageSchema,
  }),
  streak: z.strictObject({
    current: z.number().int().nonnegative(),
    best: z.number().int().nonnegative(),
    lastDayId: DayIdSchema.nullable(),
  }),
  today: RoundInProgressSchema.optional(),
  account: PlayerAccountSchema.optional(),
  settings: z.strictObject({
    renderer: z.preprocess(
      // Contract change 1: removed renderers read as "auto" so an old state is never corrupt.
      (v) => (v === "pixi" || v === "three" ? "auto" : v),
      z.enum(["auto", "canvas"]),
    ),
    fastMode: z.boolean(),
    reduceEffects: z.boolean(),
    waitForContinue: z.boolean(),
    sound: z.boolean(),
  }),
});
export type PlayerStateV1 = z.infer<typeof PlayerStateV1Schema>;

/** Link fragment: "#c=" + base64url(JSON.stringify(payload)). Never contains answers. */
export const ChallengePayloadSchema = z.strictObject({
  v: z.literal(1),
  d: DayIdSchema,
  t: seven(
    z.union([
      z.literal(0),
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(5),
    ]),
  ),
  s: z.number().nonnegative(),
});
export type ChallengePayload = z.infer<typeof ChallengePayloadSchema>;

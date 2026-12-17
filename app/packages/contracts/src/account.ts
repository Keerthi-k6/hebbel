import { z } from "zod";
import { API_BASE_PATH, ErrorCodeSchema, SessionIdSchema } from "./api";
import { DayIdSchema, IsoTimeSchema, TierIdSchema } from "./content";
import {
  LeagueIdSchema,
  LeagueNameSchema,
  LeagueRoleSchema,
  NicknameSchema,
} from "./leagues";
import {
  DayRecordSchema,
  HISTORY_DAYS,
  PlayerStateV1Schema,
} from "./player-state";

const AUTH_PATH = `${API_BASE_PATH}/auth`;
export const AUTH_ME_PATH = `${AUTH_PATH}/me`;
/** POST: link the anonymous session and device history on first sign-in. */
export const AUTH_LINK_PATH = `${AUTH_PATH}/link`;
/** GET: the server copy. PUT: save a new copy. */
export const AUTH_SYNC_PATH = `${AUTH_PATH}/sync`;
/** GET: everything tied to the signed-in user. */
export const AUTH_EXPORT_PATH = `${AUTH_PATH}/export`;
/** POST: delete the account and its records. */
export const AUTH_DELETE_PATH = `${AUTH_PATH}/delete`;

export const SignInMethodSchema = z.enum(["google", "github", "email"]);
export type SignInMethod = z.infer<typeof SignInMethodSchema>;

/**
 * No email address, no provider display name, no tokens: the browser only ever learns
 * the opaque user id, which methods are linked and when the account was made.
 */
export const MeResponseSchema = z.discriminatedUnion("signedIn", [
  z.strictObject({ signedIn: z.literal(false) }),
  z.strictObject({
    signedIn: z.literal(true),
    userId: z.string().min(1),
    methods: z.array(SignInMethodSchema).min(1),
    createdAt: IsoTimeSchema,
  }),
]);
export type MeResponse = z.infer<typeof MeResponseSchema>;

export const LinkRequestSchema = z.strictObject({
  sessionId: SessionIdSchema,
  history: z.array(DayRecordSchema).max(HISTORY_DAYS),
});
export type LinkRequest = z.infer<typeof LinkRequestSchema>;

export const LinkResponseSchema = z.strictObject({
  verifiedDays: z.number().int().nonnegative(),
  importedDays: z.number().int().nonnegative(),
  alreadyLinked: z.boolean(),
});
export type LinkResponse = z.infer<typeof LinkResponseSchema>;

export const SyncStateResponseSchema = z.strictObject({
  state: PlayerStateV1Schema.nullable(),
  updatedAt: IsoTimeSchema.nullable(),
});
export type SyncStateResponse = z.infer<typeof SyncStateResponseSchema>;

/** baseUpdatedAt is the updatedAt the client last saw, or null for a first save. */
export const SyncPutRequestSchema = z.strictObject({
  state: PlayerStateV1Schema,
  baseUpdatedAt: IsoTimeSchema.nullable(),
});
export type SyncPutRequest = z.infer<typeof SyncPutRequestSchema>;

export const SyncPutResponseSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("saved"), updatedAt: IsoTimeSchema }),
  z.strictObject({ status: z.literal("conflict"), updatedAt: IsoTimeSchema }),
]);
export type SyncPutResponse = z.infer<typeof SyncPutResponseSchema>;

/** A recorded result: tiers and points only, never answers. */
export const DailyResultSchema = z.strictObject({
  dayId: DayIdSchema,
  tiers: z.array(TierIdSchema).length(7),
  points: z.number().nonnegative(),
  verified: z.boolean(),
});
export type DailyResult = z.infer<typeof DailyResultSchema>;

/** The user's own records only. */
export const ExportResponseSchema = z.strictObject({
  account: z.strictObject({
    userId: z.string().min(1),
    createdAt: IsoTimeSchema,
  }),
  methods: z.array(SignInMethodSchema).min(1),
  state: PlayerStateV1Schema.nullable(),
  leagues: z.array(
    z.strictObject({
      leagueId: LeagueIdSchema,
      name: LeagueNameSchema,
      nickname: NicknameSchema,
      role: LeagueRoleSchema,
    }),
  ),
  dailyResults: z.array(DailyResultSchema),
});
export type ExportResponse = z.infer<typeof ExportResponseSchema>;

export const DeleteAccountRequestSchema = z.strictObject({
  confirm: z.literal("delete"),
});
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequestSchema>;
export const DeleteAccountResponseSchema = z.strictObject({
  deleted: z.literal(true),
});
export type DeleteAccountResponse = z.infer<typeof DeleteAccountResponseSchema>;

/** The existing codes plus three for signed-in routes. ErrorCodeSchema itself is unchanged. */
export const AccountErrorCodeSchema = z.enum([
  ...ErrorCodeSchema.options,
  "unauthorized",
  "forbidden",
  "conflict",
]);
export type AccountErrorCode = z.infer<typeof AccountErrorCodeSchema>;

export const AccountErrorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: AccountErrorCodeSchema,
    message: z.string(),
    retryAfterSec: z.number().nonnegative().optional(),
  }),
});
export type AccountErrorResponse = z.infer<typeof AccountErrorResponseSchema>;

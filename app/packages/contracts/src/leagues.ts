import { z } from "zod";
import { API_BASE_PATH } from "./api";
import { DayIdSchema, TierIdSchema } from "./content";

export const LEAGUES_PATH = `${API_BASE_PATH}/leagues`;
/** POST: join by invite code. */
export const LEAGUES_JOIN_PATH = `${LEAGUES_PATH}/join`;
/** POST: leave one league. */
export const LEAGUES_LEAVE_PATH = `${LEAGUES_PATH}/:leagueId/leave`;
/** GET: standings for one league. Period and day id travel as query parameters. */
export const LEAGUES_STANDINGS_PATH = `${LEAGUES_PATH}/:leagueId/standings`;

/** Crockford base32: no I, L, O or U, so a code read aloud or typed from print is not ambiguous. */
export const INVITE_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const INVITE_CODE_LENGTH = 10;
export const MAX_NICKNAME_LENGTH = 20;
export const MAX_LEAGUE_NAME_LENGTH = 40;

/**
 * Canonical form is upper case. Only ASCII a-z is folded up; anything else outside the
 * alphabet (including padding, hyphens and look-alike letters) is rejected.
 */
export const InviteCodeSchema = z
  .string()
  .transform((s) => s.replace(/[a-z]/g, (c) => c.toUpperCase()))
  .pipe(
    z
      .string()
      .regex(
        new RegExp(`^[${INVITE_CODE_ALPHABET}]{${INVITE_CODE_LENGTH}}$`),
        "expected an invite code",
      ),
  );
export type InviteCode = z.infer<typeof InviteCodeSchema>;

/** Control, format (zero-width, bidi, joiners), line and paragraph separator characters. */
const HIDDEN_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/** Plain text, trimmed, counted in characters (code points). Never markup: the UI renders it as text only. */
const plainName = (max: number) =>
  z
    .string()
    .trim()
    .refine((s) => Array.from(s).length >= 1, "expected at least 1 character")
    .refine(
      (s) => Array.from(s).length <= max,
      `expected at most ${max} characters`,
    )
    .refine(
      (s) => !HIDDEN_CHARS.test(s),
      "control, bidi and zero-width characters are not allowed",
    );

/** The only name a league ever shows. Never an email address or a provider display name. */
export const NicknameSchema = plainName(MAX_NICKNAME_LENGTH);
export type Nickname = z.infer<typeof NicknameSchema>;

export const LeagueNameSchema = plainName(MAX_LEAGUE_NAME_LENGTH);
export type LeagueName = z.infer<typeof LeagueNameSchema>;

/** Opaque server id, safe in a URL path. */
export const LeagueIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export type LeagueId = z.infer<typeof LeagueIdSchema>;

export const LeagueRoleSchema = z.enum(["owner", "member"]);
export type LeagueRole = z.infer<typeof LeagueRoleSchema>;

export const LeagueSummarySchema = z.strictObject({
  leagueId: LeagueIdSchema,
  name: LeagueNameSchema,
  inviteCode: InviteCodeSchema,
  memberCount: z.number().int().min(1),
  role: LeagueRoleSchema,
});
export type LeagueSummary = z.infer<typeof LeagueSummarySchema>;

export const CreateLeagueRequestSchema = z.strictObject({
  name: LeagueNameSchema,
  nickname: NicknameSchema,
});
export type CreateLeagueRequest = z.infer<typeof CreateLeagueRequestSchema>;
export const CreateLeagueResponseSchema = LeagueSummarySchema;
export type CreateLeagueResponse = z.infer<typeof CreateLeagueResponseSchema>;

export const JoinLeagueRequestSchema = z.strictObject({
  code: InviteCodeSchema,
  nickname: NicknameSchema,
});
export type JoinLeagueRequest = z.infer<typeof JoinLeagueRequestSchema>;
export const JoinLeagueResponseSchema = LeagueSummarySchema;
export type JoinLeagueResponse = z.infer<typeof JoinLeagueResponseSchema>;

/** The league comes from the path, so the body is empty. */
export const LeaveLeagueRequestSchema = z.strictObject({});
export type LeaveLeagueRequest = z.infer<typeof LeaveLeagueRequestSchema>;
export const LeaveLeagueResponseSchema = z.strictObject({
  left: z.literal(true),
});
export type LeaveLeagueResponse = z.infer<typeof LeaveLeagueResponseSchema>;

export const ListLeaguesResponseSchema = z.strictObject({
  leagues: z.array(LeagueSummarySchema),
});
export type ListLeaguesResponse = z.infer<typeof ListLeaguesResponseSchema>;

/** For "week", dayId anchors the week. Where a week starts is the server's rule (P2-60). */
export const StandingsRequestSchema = z.strictObject({
  period: z.enum(["day", "week"]),
  dayId: DayIdSchema,
});
export type StandingsRequest = z.infer<typeof StandingsRequestSchema>;

/**
 * Strict on purpose: a row has no answer, display or prompt field of any kind (ADR-012,
 * ADR-013). Points, streak and best tier come from results the server recorded.
 */
export const StandingsRowSchema = z.strictObject({
  nickname: NicknameSchema,
  points: z.number().nonnegative(),
  streak: z.number().int().nonnegative(),
  bestTier: TierIdSchema.nullable(),
  played: z.boolean(),
  isYou: z.boolean(),
});
export type StandingsRow = z.infer<typeof StandingsRowSchema>;

export const StandingsResponseSchema = z.strictObject({
  leagueId: LeagueIdSchema,
  period: z.enum(["day", "week"]),
  dayId: DayIdSchema,
  rows: z.array(StandingsRowSchema),
});
export type StandingsResponse = z.infer<typeof StandingsResponseSchema>;
